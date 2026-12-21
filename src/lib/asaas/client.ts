import type {
  AsaasCheckout,
  AsaasClient,
  AsaasCustomer,
  AsaasPayment,
  CreateCardCheckoutInput,
  CreateCustomerInput,
  CreatePixAuthorizationInput,
  CreateRenewalPaymentInput,
  PixAutomaticAuthorization,
} from "./types";

/**
 * Cliente Asaas server-side.
 *
 * A chave vem SOMENTE da variável de ambiente ASAAS_API_KEY, colada pelo
 * Daniel direto no painel de hospedagem. Nenhuma chave real existe neste
 * código, em arquivo do projeto ou em log. ASAAS_ENV escolhe o ambiente:
 * "sandbox" (api-sandbox.asaas.com) ou "production" (api.asaas.com).
 * A chave precisa ser do mesmo ambiente da URL.
 */

const BASE_URLS = {
  sandbox: "https://api-sandbox.asaas.com/v3",
  production: "https://api.asaas.com/v3",
} as const;

export type AsaasEnv = keyof typeof BASE_URLS;

export class AsaasError extends Error {
  constructor(
    public status: number,
    public body: unknown,
  ) {
    super(`Asaas respondeu ${status}`);
    this.name = "AsaasError";
  }
}

export function createAsaasClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): AsaasClient {
  const apiKey = env.ASAAS_API_KEY;
  if (!apiKey) {
    throw new Error(
      "ASAAS_API_KEY não configurada. Defina a variável de ambiente no servidor (sandbox primeiro).",
    );
  }
  const asaasEnv = (env.ASAAS_ENV ?? "sandbox") as AsaasEnv;
  if (!(asaasEnv in BASE_URLS)) {
    throw new Error(`ASAAS_ENV inválido: ${env.ASAAS_ENV}. Use sandbox ou production.`);
  }
  return createAsaasClient({ apiKey, baseUrl: BASE_URLS[asaasEnv] });
}

export function createAsaasClient(opts: {
  apiKey: string;
  baseUrl: string;
  fetchFn?: typeof fetch;
}): AsaasClient {
  const fetchFn = opts.fetchFn ?? fetch;

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetchFn(`${opts.baseUrl}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        // O Asaas lê a chave neste header, sem Bearer. O "$" inicial da
        // chave faz parte dela e não pode ser removido.
        access_token: opts.apiKey,
        "User-Agent": "glow-em-dia",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    const parsed: unknown = text ? safeJson(text) : null;
    if (!response.ok) throw new AsaasError(response.status, parsed);
    return parsed as T;
  }

  return {
    createCustomer(input: CreateCustomerInput) {
      return request<AsaasCustomer>("POST", "/customers", {
        name: input.name,
        email: input.email,
        cpfCnpj: input.cpfCnpj,
        mobilePhone: input.mobilePhone,
        externalReference: input.externalReference,
      });
    },

    createPixAutomaticAuthorization(input: CreatePixAuthorizationInput) {
      // Autorização MANUAL com immediateQrCode no valor promocional.
      // Campos obrigatórios frequency, contractId (<=35), startDate,
      // customerId e immediateQrCode; description <=35; o valor do primeiro
      // pagamento vai em immediateQrCode.originalValue. Sem campo `value`
      // na autorização: valor fixo travaria a renovação no preço promo.
      // https://docs.asaas.com/reference/criar-uma-autorizacao-pix-automatico
      // https://docs.asaas.com/docs/faq-2
      return request<PixAutomaticAuthorization>(
        "POST",
        "/pix/automatic/authorizations",
        {
          customerId: input.customerId,
          frequency: input.frequency,
          contractId: input.contractId.slice(0, 35),
          startDate: input.startDate,
          description: input.description.slice(0, 35),
          paymentCreationMode: "MANUAL",
          retryPolicy: "ALLOW_THREE_IN_SEVEN_DAYS",
          immediateQrCode: {
            originalValue: input.firstValue,
            expirationSeconds: input.expirationSeconds ?? 3600,
          },
        },
      );
    },

    createCardCheckout(input: CreateCardCheckoutInput) {
      // Checkout hospedado recorrente: chargeTypes/billingTypes são arrays,
      // subscription exige cycle e nextDueDate, callback exige successUrl,
      // cancelUrl e expiredUrl, e cliente existente vai em `customer`
      // (nunca junto de customerData). A criação retorna `link`.
      // https://docs.asaas.com/docs/checkout-com-assinatura-recorrente
      // https://docs.asaas.com/reference/criar-novo-checkout
      // TODO(sandbox): confirmar se items no valor promocional com
      // subscription no valor de renovação produz primeiro ciclo promo e
      // renovações cheias; se não, usar o caminho de reserva do desenho.
      return request<AsaasCheckout>("POST", "/checkouts", {
        billingTypes: ["CREDIT_CARD"],
        chargeTypes: ["RECURRENT"],
        minutesToExpire: 60,
        externalReference: input.externalReference,
        customer: input.customerId,
        items: [
          {
            name: `Glow em Dia ${input.planName}`,
            description: "Assinatura Glow em Dia",
            value: input.firstValue,
            quantity: 1,
          },
        ],
        subscription: {
          cycle: input.asaasCycle,
          nextDueDate: input.nextDueDate,
          value: input.renewalValue,
        },
        callback: {
          successUrl: input.successUrl,
          cancelUrl: input.cancelUrl,
          expiredUrl: input.expiredUrl,
        },
      });
    },

    createRenewalPayment(input: CreateRenewalPaymentInput) {
      // Renovação Pix no modo manual: a nossa aplicação cria a cobrança do
      // ciclo informando a autorização. Precisa ser criada entre 2 e 10 dias
      // úteis antes do vencimento (rotina em services/renewal.ts).
      // Cobrança manual vinculada por pixAutomaticAuthorizationId, criada
      // entre 2 e 10 dias úteis antes do vencimento.
      // https://docs.asaas.com/docs/pix-automatico-implementacao
      // TODO(sandbox): confirmar billingType e propagação de
      // externalReference nos webhooks de pagamento.
      return request<AsaasPayment>("POST", "/payments", {
        customer: input.customerId,
        billingType: "PIX",
        value: input.value,
        dueDate: input.dueDate,
        description: input.description,
        externalReference: input.externalReference,
        pixAutomaticAuthorizationId: input.pixAutomaticAuthorizationId,
      });
    },

    async cancelPixAutomaticAuthorization(authorizationId: string) {
      // DELETE confirmado na referência oficial.
      // https://docs.asaas.com/reference/cancelar-uma-autorizacao-pix-automatico
      await request("DELETE", `/pix/automatic/authorizations/${authorizationId}`);
    },

    async deleteSubscription(asaasSubscriptionId: string) {
      await request("DELETE", `/subscriptions/${asaasSubscriptionId}`);
    },
  };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
