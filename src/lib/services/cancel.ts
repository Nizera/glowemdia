import type { AsaasClient } from "../asaas/types";
import type { Store } from "../db/store";

/**
 * Cancelamento pela própria assinante, sem falar com ninguém.
 * Pix: cancela a autorização e a rotina para de criar cobranças.
 * Cartão: remove a assinatura no Asaas.
 * Nos dois casos o acesso continua até o fim do período já pago.
 */
export async function cancelSubscription(
  deps: { asaas: AsaasClient; store: Store },
  subscriptionId: string,
) {
  const subscription = await deps.store.getSubscription(subscriptionId);
  if (!subscription) throw new Error(`Assinatura não encontrada: ${subscriptionId}`);
  if (subscription.status === "CANCELLED" || subscription.status === "REFUNDED") {
    return subscription;
  }

  if (subscription.method === "PIX" && subscription.pixAuthorizationId) {
    await deps.asaas.cancelPixAutomaticAuthorization(
      subscription.pixAuthorizationId,
    );
  }
  if (subscription.method === "CARD" && subscription.asaasSubscriptionId) {
    await deps.asaas.deleteSubscription(subscription.asaasSubscriptionId);
  }

  return deps.store.updateSubscription(subscriptionId, {
    status: "CANCELLED",
    cancelledAt: new Date().toISOString(),
    pixAuthorizationStatus:
      subscription.method === "PIX"
        ? "CANCELLED"
        : subscription.pixAuthorizationStatus,
    // currentPeriodEnd é mantido: acesso até o fim do período pago.
  });
}
