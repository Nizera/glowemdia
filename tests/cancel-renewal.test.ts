import { describe, expect, it } from "vitest";
import { cancelSubscription } from "@/lib/services/cancel";
import { createCardCheckout, createPixCheckout } from "@/lib/services/checkout";
import { runPixRenewals } from "@/lib/services/renewal";
import { handleAsaasWebhook } from "@/lib/services/webhook";
import { ana, fakeDeps } from "./helpers";

async function activePixSubscription() {
  // 2026-12-21 é segunda-feira. Trimestral ativo até 2027-03-21.
  const deps = fakeDeps(new Date("2026-12-21T12:00:00.000Z"));
  const checkout = await createPixCheckout(deps, ana);
  await handleAsaasWebhook(deps, {
    id: "evt_pay",
    event: "PAYMENT_CONFIRMED",
    payment: { id: "pay_1", externalReference: checkout.subscriptionId },
  });
  await deps.store.updateSubscription(checkout.subscriptionId, {
    pixAuthorizationStatus: "ACTIVE",
  });
  return { deps, checkout };
}

describe("cancelamento", () => {
  it("Pix cancela a autorização e mantém acesso até o fim do período pago", async () => {
    const { deps, checkout } = await activePixSubscription();
    const cancelled = await cancelSubscription(deps, checkout.subscriptionId);

    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.currentPeriodEnd).toBe("2027-03-21");
    expect(
      deps.calls.some((c) => c.method === "cancelPixAutomaticAuthorization"),
    ).toBe(true);

    // Cancelar de novo é idempotente e não chama o Asaas outra vez.
    const before = deps.calls.length;
    await cancelSubscription(deps, checkout.subscriptionId);
    expect(deps.calls.length).toBe(before);
  });

  it("cartão remove a assinatura no Asaas", async () => {
    const deps = fakeDeps();
    const checkout = await createCardCheckout(
      { ...deps, appBaseUrl: "https://glow.example.com" },
      ana,
    );
    await deps.store.updateSubscription(checkout.subscriptionId, {
      status: "ACTIVE",
      asaasSubscriptionId: "sub_asaas_1",
      currentPeriodEnd: "2027-03-21",
    });

    const cancelled = await cancelSubscription(deps, checkout.subscriptionId);
    expect(cancelled.status).toBe("CANCELLED");
    expect(deps.calls).toContainEqual({
      method: "deleteSubscription",
      input: "sub_asaas_1",
    });
  });
});

describe("renovação Pix", () => {
  it("cria a cobrança do ciclo na janela de 2–10 dias úteis, uma única vez", async () => {
    const { deps, checkout } = await activePixSubscription();
    // Vencimento 2027-03-21 (domingo). Em 2027-03-15 (segunda) faltam
    // 4 dias úteis: dentro da janela.
    const renewalDeps = { ...deps, now: () => new Date("2027-03-15T12:00:00.000Z") };

    const first = await runPixRenewals(renewalDeps);
    const second = await runPixRenewals(renewalDeps);
    const third = await runPixRenewals({
      ...deps,
      now: () => new Date("2027-03-16T12:00:00.000Z"),
    });

    expect(first.created).toEqual([checkout.subscriptionId]);
    expect(second.created).toEqual([]);
    expect(third.created).toEqual([]);

    const renewalCalls = deps.calls.filter(
      (c) => c.method === "createRenewalPayment",
    );
    expect(renewalCalls).toHaveLength(1);
    expect(renewalCalls[0].input).toMatchObject({
      value: 97.9,
      dueDate: "2027-03-21",
      pixAutomaticAuthorizationId: checkout.authorizationId,
    });

    const charge = await deps.store.findChargeByCycle(
      checkout.subscriptionId,
      "renewal:2027-03-21",
    );
    expect(charge?.amount).toBe(97.9);
    expect(charge?.asaasPaymentId).toBeTruthy();
  });

  it("fora da janela não cria cobrança", async () => {
    const { deps } = await activePixSubscription();
    const result = await runPixRenewals({
      ...deps,
      now: () => new Date("2027-02-01T12:00:00.000Z"),
    });
    expect(result.created).toEqual([]);
    expect(
      deps.calls.filter((c) => c.method === "createRenewalPayment"),
    ).toHaveLength(0);
  });

  it("autorização não ativa não debita", async () => {
    const { deps, checkout } = await activePixSubscription();
    await deps.store.updateSubscription(checkout.subscriptionId, {
      pixAuthorizationStatus: "REFUSED",
    });
    const result = await runPixRenewals({
      ...deps,
      now: () => new Date("2027-03-15T12:00:00.000Z"),
    });
    expect(result.created).toEqual([]);
    expect(result.skipped).toContain(checkout.subscriptionId);
  });
});
