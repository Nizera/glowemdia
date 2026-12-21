import { randomUUID } from "node:crypto";
import type { AsaasClient } from "../asaas/types";
import type { Store, Subscription } from "../db/store";
import { getPlan } from "../plans";
import { addDays, addMonths, toDateOnly } from "./dates";

export interface CheckoutInput {
  userId: string;
  name: string;
  email: string;
  cpfCnpj?: string;
  mobilePhone?: string;
  planId: string;
}

export interface Deps {
  asaas: AsaasClient;
  store: Store;
  now?: () => Date;
}

async function ensureCustomer(deps: Deps, input: CheckoutInput): Promise<string> {
  const user = await deps.store.upsertUser({
    id: input.userId,
    name: input.name,
    email: input.email,
    cpfCnpj: input.cpfCnpj,
    mobilePhone: input.mobilePhone,
  });
  if (user.asaasCustomerId) return user.asaasCustomerId;

  const customer = await deps.asaas.createCustomer({
    name: input.name,
    email: input.email,
    cpfCnpj: input.cpfCnpj,
    mobilePhone: input.mobilePhone,
    externalReference: input.userId,
  });
  await deps.store.setUserAsaasCustomerId(input.userId, customer.id);
  return customer.id;
}

/**
 * Checkout Pix: cliente + autorização de Pix Automático MANUAL com
 * immediateQrCode no valor promocional do primeiro período.
 * O acesso só é liberado depois, pelo webhook de pagamento confirmado.
 */
export async function createPixCheckout(deps: Deps, input: CheckoutInput) {
  const plan = getPlan(input.planId);
  const today = toDateOnly((deps.now ?? (() => new Date()))());
  const customerId = await ensureCustomer(deps, input);

  const subscriptionId = randomUUID();
  const subscription: Subscription = {
    id: subscriptionId,
    userId: input.userId,
    planId: plan.id,
    method: "PIX",
    status: "PENDING_PAYMENT",
    externalReference: subscriptionId,
    asaasCustomerId: customerId,
  };
  await deps.store.createSubscription(subscription);

  const dueDate = addDays(today, 1);
  const authorization = await deps.asaas.createPixAutomaticAuthorization({
    customerId,
    frequency: plan.pixFrequency,
    // contractId aceita até 35 caracteres: UUID sem hífens tem 32.
    contractId: subscriptionId.replaceAll("-", ""),
    startDate: today,
    description: `Glow em Dia ${plan.name}`.slice(0, 35),
    firstValue: plan.firstPrice,
    expirationSeconds: 3600,
  });

  await deps.store.updateSubscription(subscriptionId, {
    pixAuthorizationId: authorization.id,
    pixAuthorizationStatus: authorization.status ?? "PENDING",
  });
  await deps.store.createChargeIfAbsent({
    id: randomUUID(),
    subscriptionId,
    cycleKey: "initial",
    amount: plan.firstPrice,
    dueDate,
    status: "PENDING",
  });

  return {
    subscriptionId,
    authorizationId: authorization.id,
    qrCodePayload:
      authorization.payload ?? authorization.immediateQrCode?.payload ?? null,
    qrCodeImage:
      authorization.encodedImage ??
      authorization.immediateQrCode?.encodedImage ??
      null,
    qrCodeExpiresAt: authorization.immediateQrCode?.expirationDate ?? null,
    amount: plan.firstPrice,
    guaranteeDays: 30,
  };
}

/**
 * Checkout de cartão hospedado recorrente no Asaas.
 * Os dados do cartão nunca passam pelo nosso servidor.
 */
export async function createCardCheckout(
  deps: Deps & { appBaseUrl: string },
  input: CheckoutInput,
) {
  const plan = getPlan(input.planId);
  const customerId = await ensureCustomer(deps, input);

  const subscriptionId = randomUUID();
  await deps.store.createSubscription({
    id: subscriptionId,
    userId: input.userId,
    planId: plan.id,
    method: "CARD",
    status: "PENDING_PAYMENT",
    externalReference: subscriptionId,
    asaasCustomerId: customerId,
  });

  const checkout = await deps.asaas.createCardCheckout({
    customerId,
    planName: plan.name,
    asaasCycle: plan.asaasCycle,
    firstValue: plan.firstPrice,
    renewalValue: plan.renewalPrice,
    externalReference: subscriptionId,
    nextDueDate: addMonths(toDateOnly((deps.now ?? (() => new Date()))()), plan.periodMonths),
    successUrl: `${deps.appBaseUrl}/assinatura/sucesso`,
    cancelUrl: `${deps.appBaseUrl}/assinatura/cancelado`,
    expiredUrl: `${deps.appBaseUrl}/assinatura/expirado`,
  });

  return {
    subscriptionId,
    checkoutId: checkout.id,
    // A criação retorna `link`; sem ele, monta a URL pelo id.
    // https://docs.asaas.com/docs/link-do-checkout-e-redirecionamento-do-cliente
    checkoutUrl:
      checkout.link ??
      `https://asaas.com/checkoutSession/show?id=${checkout.id}`,
    amount: plan.firstPrice,
    guaranteeDays: 30,
  };
}
