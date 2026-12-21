import { describe, expect, it } from "vitest";
import { createPixCheckout } from "@/lib/services/checkout";
import { handleAsaasWebhook, verifyWebhookToken } from "@/lib/services/webhook";
import { ana, fakeDeps } from "./helpers";

describe("webhook do Asaas", () => {
  it("confere o token do webhook", () => {
    expect(verifyWebhookToken("segredo", "segredo")).toBe(true);
    expect(verifyWebhookToken("errado", "segredo")).toBe(false);
    expect(verifyWebhookToken(null, "segredo")).toBe(false);
    expect(verifyWebhookToken("segredo", undefined)).toBe(false);
  });

  it("pagamento confirmado ativa o acesso até o fim do período", async () => {
    const deps = fakeDeps(new Date("2026-12-21T12:00:00.000Z"));
    const checkout = await createPixCheckout(deps, ana);

    const result = await handleAsaasWebhook(deps, {
      id: "evt_1",
      event: "PAYMENT_CONFIRMED",
      payment: {
        id: "pay_1",
        externalReference: checkout.subscriptionId,
        value: 57.9,
      },
    });

    expect(result).toMatchObject({ duplicate: false, handled: true });
    const subscription = await deps.store.getSubscription(checkout.subscriptionId);
    expect(subscription?.status).toBe("ACTIVE");
    // Trimestral: 21/12/2026 + 3 meses.
    expect(subscription?.currentPeriodEnd).toBe("2027-03-21");
  });

  it("webhook duplicado não duplica acesso nem estende o período", async () => {
    const deps = fakeDeps(new Date("2026-12-21T12:00:00.000Z"));
    const checkout = await createPixCheckout(deps, ana);
    const event = {
      id: "evt_dup",
      event: "PAYMENT_CONFIRMED",
      payment: { id: "pay_1", externalReference: checkout.subscriptionId },
    };

    const first = await handleAsaasWebhook(deps, event);
    const second = await handleAsaasWebhook(deps, event);
    const third = await handleAsaasWebhook(deps, event);

    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(third.duplicate).toBe(true);

    const subscription = await deps.store.getSubscription(checkout.subscriptionId);
    expect(subscription?.status).toBe("ACTIVE");
    expect(subscription?.currentPeriodEnd).toBe("2027-03-21");
    expect(deps.store.webhookEvents.size).toBe(1);
  });

  it("reembolso encerra o acesso", async () => {
    const deps = fakeDeps(new Date("2026-12-21T12:00:00.000Z"));
    const checkout = await createPixCheckout(deps, ana);
    await handleAsaasWebhook(deps, {
      id: "evt_ok",
      event: "PAYMENT_CONFIRMED",
      payment: { id: "pay_1", externalReference: checkout.subscriptionId },
    });
    await handleAsaasWebhook(deps, {
      id: "evt_refund",
      event: "PAYMENT_REFUNDED",
      payment: { id: "pay_1", externalReference: checkout.subscriptionId },
    });

    const subscription = await deps.store.getSubscription(checkout.subscriptionId);
    expect(subscription?.status).toBe("REFUNDED");
    expect(subscription?.currentPeriodEnd).toBe("2026-12-21");
  });
});
