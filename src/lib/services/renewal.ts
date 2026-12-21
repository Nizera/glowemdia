import { randomUUID } from "node:crypto";
import type { AsaasClient } from "../asaas/types";
import type { Store } from "../db/store";
import { getPlan } from "../plans";
import { businessDaysBetween, toDateOnly } from "./dates";

/**
 * Rotina diária de renovação Pix (modo manual).
 *
 * Para cada assinatura Pix ativa com autorização ACTIVE e vencimento entre
 * 2 e 10 dias úteis, cria a cobrança do ciclo pelo valor cheio de
 * renovação. Idempotente por ciclo: a chave do ciclo é a data de
 * vencimento, gravada ANTES de chamar o Asaas com unicidade no banco
 * (charges unique subscription+cycle). Rodar a rotina duas vezes no mesmo
 * dia, ou em dias seguidos dentro da janela, nunca duplica o débito.
 *
 * Se a chamada ao Asaas falhar depois de gravar a cobrança local, ela fica
 * como PENDING sem asaasPaymentId e a próxima execução tenta de novo
 * reaproveitando o mesmo registro.
 */
export interface RenewalResult {
  created: string[];
  skipped: string[];
  failed: string[];
}

export async function runPixRenewals(
  deps: { asaas: AsaasClient; store: Store; now?: () => Date },
): Promise<RenewalResult> {
  const today = toDateOnly((deps.now ?? (() => new Date()))());
  const result: RenewalResult = { created: [], skipped: [], failed: [] };

  const subscriptions = await deps.store.listSubscriptions();
  for (const subscription of subscriptions) {
    if (subscription.method !== "PIX") continue;
    if (subscription.status !== "ACTIVE" && subscription.status !== "PAST_DUE") {
      continue;
    }
    if (!subscription.pixAuthorizationId || !subscription.currentPeriodEnd) {
      continue;
    }
    if (subscription.pixAuthorizationStatus !== "ACTIVE") {
      // Autorização recusada/expirada: não debita. A cliente recebe link
      // para pagar e autorizar de novo (fluxo de comunicação, fora daqui).
      result.skipped.push(subscription.id);
      continue;
    }

    const dueDate = subscription.currentPeriodEnd;
    const businessDays = businessDaysBetween(today, dueDate);
    if (businessDays < 2 || businessDays > 10) continue;

    const plan = getPlan(subscription.planId);
    const cycleKey = `renewal:${dueDate}`;

    const existing = await deps.store.findChargeByCycle(subscription.id, cycleKey);
    if (existing?.asaasPaymentId) {
      result.skipped.push(subscription.id);
      continue;
    }

    const charge =
      existing ??
      (await deps.store.createChargeIfAbsent({
        id: randomUUID(),
        subscriptionId: subscription.id,
        cycleKey,
        amount: plan.renewalPrice,
        dueDate,
        status: "PENDING",
      }));
    if (!charge) {
      // Outra execução criou o ciclo ao mesmo tempo.
      result.skipped.push(subscription.id);
      continue;
    }

    try {
      const payment = await deps.asaas.createRenewalPayment({
        customerId: subscription.asaasCustomerId ?? "",
        pixAutomaticAuthorizationId: subscription.pixAuthorizationId,
        value: plan.renewalPrice,
        dueDate,
        externalReference: subscription.externalReference,
        description: `Glow em Dia ${plan.name} - renovação`,
      });
      await deps.store.updateCharge(charge.id, {
        asaasPaymentId: payment.id,
        status: "PENDING",
      });
      result.created.push(subscription.id);
    } catch {
      result.failed.push(subscription.id);
    }
  }

  return result;
}
