import { timingSafeEqual } from "node:crypto";
import type { Store, Subscription } from "../db/store";
import { getPlan } from "../plans";
import { addMonths, toDateOnly } from "./dates";

/**
 * Webhook do Asaas: é ele quem manda no acesso, nunca a página de sucesso.
 *
 * - O authToken configurado chega no header `asaas-access-token` e é
 *   conferido contra ASAAS_WEBHOOK_TOKEN.
 *   https://docs.asaas.com/docs/eventos-para-checkout
 * - Cada evento é gravado pelo ID único antes de processar. Reentrega
 *   (entrega é "pelo menos uma vez") não libera acesso duas vezes.
 * - A ordem entre eventos não é garantida; por isso cada handler só avança
 *   o estado, nunca regride uma assinatura já ativa para pendente.
 */

export function verifyWebhookToken(
  received: string | null,
  expected: string | undefined,
): boolean {
  if (!received || !expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface AsaasWebhookEvent {
  id: string;
  event: string;
  payment?: {
    id: string;
    status?: string;
    value?: number;
    dueDate?: string;
    customer?: string;
    subscription?: string;
    externalReference?: string;
  };
  subscription?: {
    id: string;
    status?: string;
    externalReference?: string;
  };
  checkout?: {
    id: string;
    externalReference?: string;
  };
  // Eventos PIX_AUTOMATIC_RECURRING_AUTHORIZATION_* trazem o objeto
  // `authorization` com id, status e contractId.
  // https://docs.asaas.com/docs/eventos-para-pix-autom%C3%A1tico
  authorization?: {
    id: string;
    status?: string;
    contractId?: string;
    customerId?: string;
    cancellationDate?: string;
    cancellationReason?: string;
  };
  paymentInstruction?: { id: string; status?: string };
}

export interface WebhookResult {
  duplicate: boolean;
  handled: boolean;
  subscriptionId?: string;
}

async function findSubscription(
  store: Store,
  event: AsaasWebhookEvent,
): Promise<Subscription | null> {
  const refs = [
    event.payment?.externalReference,
    event.subscription?.externalReference,
    event.checkout?.externalReference,
  ].filter(Boolean) as string[];
  for (const ref of refs) {
    const found = await store.findSubscriptionByExternalReference(ref);
    if (found) return found;
  }
  if (event.payment?.subscription) {
    const found = await store.findSubscriptionByAsaasSubscriptionId(
      event.payment.subscription,
    );
    if (found) return found;
  }
  if (event.subscription?.id) {
    const found = await store.findSubscriptionByAsaasSubscriptionId(
      event.subscription.id,
    );
    if (found) return found;
  }
  if (event.authorization?.id) {
    return store.findSubscriptionByPixAuthorizationId(event.authorization.id);
  }
  return null;
}

export async function handleAsaasWebhook(
  deps: { store: Store; now?: () => Date },
  event: AsaasWebhookEvent,
): Promise<WebhookResult> {
  const recorded = await deps.store.recordWebhookEventIfAbsent({
    id: event.id,
    type: event.event,
    payload: event,
  });
  if (!recorded) return { duplicate: true, handled: false };

  const subscription = await findSubscription(deps.store, event);
  let handled = false;

  if (subscription) {
    const today = toDateOnly((deps.now ?? (() => new Date()))());
    const plan = getPlan(subscription.planId);

    switch (event.event) {
      case "PAYMENT_CONFIRMED":
      case "PAYMENT_RECEIVED":
      case "CHECKOUT_PAID": {
        if (event.payment?.id) {
          await deps.store.updateChargeByAsaasPaymentId(event.payment.id, {
            status: "PAID",
          });
        }
        if (event.subscription?.id && !subscription.asaasSubscriptionId) {
          await deps.store.updateSubscription(subscription.id, {
            asaasSubscriptionId: event.subscription.id,
          });
        }
        // Ativa/renova a partir do fim do período atual se ele ainda está
        // no futuro; senão a partir de hoje. Nunca encurta acesso já pago.
        const base =
          subscription.currentPeriodEnd && subscription.currentPeriodEnd > today
            ? subscription.currentPeriodEnd
            : today;
        await deps.store.updateSubscription(subscription.id, {
          status: "ACTIVE",
          currentPeriodEnd: addMonths(base, plan.periodMonths),
        });
        handled = true;
        break;
      }
      case "PAYMENT_OVERDUE": {
        if (subscription.status === "ACTIVE") {
          await deps.store.updateSubscription(subscription.id, {
            status: "PAST_DUE",
          });
        }
        handled = true;
        break;
      }
      case "PAYMENT_REFUNDED":
      case "PAYMENT_CHARGEBACK_REQUESTED": {
        // Reembolso da garantia de 30 dias encerra o acesso.
        await deps.store.updateSubscription(subscription.id, {
          status: "REFUNDED",
          currentPeriodEnd: today,
        });
        handled = true;
        break;
      }
      case "SUBSCRIPTION_CREATED":
      case "SUBSCRIPTION_UPDATED": {
        if (event.subscription?.id) {
          await deps.store.updateSubscription(subscription.id, {
            asaasSubscriptionId: event.subscription.id,
          });
        }
        handled = true;
        break;
      }
      case "SUBSCRIPTION_INACTIVATED":
      case "SUBSCRIPTION_DELETED": {
        if (subscription.status !== "REFUNDED") {
          await deps.store.updateSubscription(subscription.id, {
            status: "CANCELLED",
            cancelledAt: new Date().toISOString(),
          });
        }
        handled = true;
        break;
      }
      case "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED":
      case "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED":
      case "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_REFUSED":
      case "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED":
      case "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_EXPIRED": {
        const statusByEvent: Record<string, string> = {
          PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED: "CREATED",
          PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED: "ACTIVE",
          PIX_AUTOMATIC_RECURRING_AUTHORIZATION_REFUSED: "REFUSED",
          PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED: "CANCELLED",
          PIX_AUTOMATIC_RECURRING_AUTHORIZATION_EXPIRED: "EXPIRED",
        };
        await deps.store.updateSubscription(subscription.id, {
          pixAuthorizationId:
            subscription.pixAuthorizationId ?? event.authorization?.id,
          pixAuthorizationStatus:
            event.authorization?.status ?? statusByEvent[event.event],
        });
        // Recusa/cancelamento da autorização não cancela período já pago.
        handled = true;
        break;
      }
      case "PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_CREATED":
      case "PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_SCHEDULED":
      case "PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED":
      case "PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_CANCELLED": {
        handled = true;
        break;
      }
      default:
        break;
    }
  }

  await deps.store.markWebhookProcessed(event.id);
  return { duplicate: false, handled, subscriptionId: subscription?.id };
}
