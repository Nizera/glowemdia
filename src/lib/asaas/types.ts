/**
 * Tipos mínimos da API do Asaas usados pelo checkout.
 * Campos conferidos na documentação pública em 2026-12-21; o que só o
 * sandbox prova continua marcado como TODO(sandbox).
 */

export interface AsaasCustomer {
  id: string;
  name?: string;
  email?: string;
  externalReference?: string;
}

export interface CreateCustomerInput {
  name: string;
  email: string;
  cpfCnpj?: string;
  mobilePhone?: string;
  externalReference: string;
}

export interface PixAutomaticAuthorization {
  id: string;
  status?: string; // CREATED, ACTIVE, CANCELLED, REFUSED, EXPIRED
  customerId?: string;
  contractId?: string;
  /** Payload copia-e-cola do QR Code inicial (nível raiz da resposta). */
  payload?: string;
  /** Imagem do QR Code inicial em base64 (nível raiz da resposta). */
  encodedImage?: string;
  immediateQrCode?: {
    conciliationIdentifier?: string;
    expirationDate?: string;
    payload?: string;
    encodedImage?: string;
  };
}

export interface CreatePixAuthorizationInput {
  customerId: string;
  frequency: string;
  /** Identificador do contrato, máximo de 35 caracteres. */
  contractId: string;
  /** Início da vigência, YYYY-MM-DD. */
  startDate: string;
  /** Descrição, máximo de 35 caracteres. */
  description: string;
  /** Valor promocional do primeiro período (immediateQrCode.originalValue). */
  firstValue: number;
  /** Validade do QR Code inicial em segundos. */
  expirationSeconds?: number;
}

export interface AsaasCheckout {
  id: string;
  /** Link do checkout hospedado retornado na criação. */
  link?: string;
  externalReference?: string;
}

export interface CreateCardCheckoutInput {
  customerId: string;
  planName: string;
  asaasCycle: string;
  firstValue: number;
  renewalValue: number;
  externalReference: string;
  /** Data da primeira cobrança da recorrência, YYYY-MM-DD. */
  nextDueDate: string;
  successUrl: string;
  cancelUrl: string;
  expiredUrl: string;
}

export interface AsaasPayment {
  id: string;
  status?: string;
  value?: number;
  dueDate?: string;
  customer?: string;
  subscription?: string;
  externalReference?: string;
  pixAutomaticAuthorizationId?: string;
}

export interface CreateRenewalPaymentInput {
  customerId: string;
  pixAutomaticAuthorizationId: string;
  value: number;
  dueDate: string;
  externalReference: string;
  description: string;
}

export interface AsaasClient {
  createCustomer(input: CreateCustomerInput): Promise<AsaasCustomer>;
  createPixAutomaticAuthorization(
    input: CreatePixAuthorizationInput,
  ): Promise<PixAutomaticAuthorization>;
  createCardCheckout(input: CreateCardCheckoutInput): Promise<AsaasCheckout>;
  createRenewalPayment(input: CreateRenewalPaymentInput): Promise<AsaasPayment>;
  cancelPixAutomaticAuthorization(authorizationId: string): Promise<void>;
  deleteSubscription(asaasSubscriptionId: string): Promise<void>;
}
