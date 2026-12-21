import type { AsaasClient } from "@/lib/asaas/types";
import { InMemoryStore } from "@/lib/db/store";

/** Mock do Asaas: registra chamadas, nunca chama a API real. */
export function fakeAsaas() {
  const calls: Array<{ method: string; input?: unknown }> = [];
  let seq = 0;
  const next = (prefix: string) => `${prefix}_${++seq}`;

  const client: AsaasClient = {
    async createCustomer(input) {
      calls.push({ method: "createCustomer", input });
      return { id: next("cus"), externalReference: input.externalReference };
    },
    async createPixAutomaticAuthorization(input) {
      calls.push({ method: "createPixAutomaticAuthorization", input });
      return {
        id: next("auth"),
        status: "CREATED",
        contractId: input.contractId,
        payload: "pix-copia-e-cola-fake",
        encodedImage: "base64-fake",
        immediateQrCode: { conciliationIdentifier: "fake", expirationDate: "2026-12-21 13:00:00" },
      };
    },
    async createCardCheckout(input) {
      calls.push({ method: "createCardCheckout", input });
      return { id: next("chk"), link: "https://sandbox.asaas.com/checkout/fake" };
    },
    async createRenewalPayment(input) {
      calls.push({ method: "createRenewalPayment", input });
      return { id: next("pay"), status: "PENDING", value: input.value };
    },
    async cancelPixAutomaticAuthorization(authorizationId) {
      calls.push({ method: "cancelPixAutomaticAuthorization", input: authorizationId });
    },
    async deleteSubscription(asaasSubscriptionId) {
      calls.push({ method: "deleteSubscription", input: asaasSubscriptionId });
    },
  };

  return { client, calls };
}

export function fakeDeps(now = new Date("2026-12-21T12:00:00.000Z")) {
  const { client, calls } = fakeAsaas();
  const store = new InMemoryStore();
  return { asaas: client, store, calls, now: () => now };
}

export const ana = {
  userId: "user_ana",
  name: "Ana Teste",
  email: "ana.teste@example.com",
  planId: "trimestral",
};
