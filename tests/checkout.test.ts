import { describe, expect, it } from "vitest";
import { createCardCheckout, createPixCheckout } from "@/lib/services/checkout";
import { ana, fakeDeps } from "./helpers";

describe("checkout Pix", () => {
  it("cria cliente e autorização manual com QR no valor promocional", async () => {
    const deps = fakeDeps();
    const result = await createPixCheckout(deps, ana);

    expect(result.amount).toBe(57.9);
    expect(result.qrCodePayload).toBe("pix-copia-e-cola-fake");
    expect(result.guaranteeDays).toBe(30);

    const authCall = deps.calls.find(
      (c) => c.method === "createPixAutomaticAuthorization",
    );
    expect(authCall?.input).toMatchObject({
      firstValue: 57.9,
      frequency: "QUARTERLY",
      contractId: result.subscriptionId.replaceAll("-", ""),
    });

    const subscription = await deps.store.getSubscription(result.subscriptionId);
    expect(subscription?.status).toBe("PENDING_PAYMENT");
    expect(subscription?.method).toBe("PIX");
    expect(subscription?.pixAuthorizationId).toBe(result.authorizationId);
    expect(subscription?.externalReference).toBe(result.subscriptionId);

    const initialCharge = await deps.store.findChargeByCycle(
      result.subscriptionId,
      "initial",
    );
    expect(initialCharge?.amount).toBe(57.9);
  });

  it("reaproveita o cliente Asaas já criado para a usuária", async () => {
    const deps = fakeDeps();
    await createPixCheckout(deps, ana);
    await createPixCheckout(deps, { ...ana, planId: "mensal" });
    const customerCalls = deps.calls.filter((c) => c.method === "createCustomer");
    expect(customerCalls).toHaveLength(1);
  });
});

describe("checkout cartão hospedado", () => {
  it("cria checkout recorrente e devolve a URL do Asaas", async () => {
    const deps = fakeDeps();
    const result = await createCardCheckout(
      { ...deps, appBaseUrl: "https://glow.example.com" },
      { ...ana, planId: "anual" },
    );

    expect(result.amount).toBe(97.9);
    expect(result.checkoutUrl).toContain("asaas.com/checkout");

    const call = deps.calls.find((c) => c.method === "createCardCheckout");
    expect(call?.input).toMatchObject({
      firstValue: 97.9,
      renewalValue: 167.9,
      asaasCycle: "YEARLY",
    });

    const subscription = await deps.store.getSubscription(result.subscriptionId);
    expect(subscription?.method).toBe("CARD");
    expect(subscription?.status).toBe("PENDING_PAYMENT");
  });
});
