/**
 * Planos do Glow em Dia, exatamente como aprovados no desenho de checkout
 * (CHECKOUT-ASAAS.md) e na definição do produto (PRODUTO.md).
 *
 * O primeiro período é promocional e a renovação é pelo valor cheio.
 * No Pix isso é feito com autorização manual (sem desconto em assinatura,
 * que derrubaria a oferta de Pix Automático). No cartão, ver TODO no README.
 */

export type PlanId = "mensal" | "trimestral" | "anual";

export interface Plan {
  id: PlanId;
  name: string;
  /** Ciclo de assinatura/checkout no vocabulário do Asaas. */
  asaasCycle: "MONTHLY" | "QUARTERLY" | "YEARLY";
  /**
   * Frequência da autorização Pix Automático. MONTHLY é o exemplo da doc;
   * TODO(sandbox): confirmar QUARTERLY e o valor anual (ANNUALLY/YEARLY).
   * https://docs.asaas.com/reference/criar-uma-autorizacao-pix-automatico
   */
  pixFrequency: "MONTHLY" | "QUARTERLY" | "ANNUALLY";
  periodMonths: number;
  /** Valor do primeiro período, em reais. */
  firstPrice: number;
  /** Valor de cada renovação, em reais. */
  renewalPrice: number;
}

export const GUARANTEE_DAYS = 30;

export const PLANS: Record<PlanId, Plan> = {
  mensal: {
    id: "mensal",
    name: "Mensal",
    asaasCycle: "MONTHLY",
    pixFrequency: "MONTHLY",
    periodMonths: 1,
    firstPrice: 27.9,
    renewalPrice: 47.9,
  },
  trimestral: {
    id: "trimestral",
    name: "Trimestral",
    asaasCycle: "QUARTERLY",
    pixFrequency: "QUARTERLY",
    periodMonths: 3,
    firstPrice: 57.9,
    renewalPrice: 97.9,
  },
  anual: {
    id: "anual",
    name: "Anual",
    asaasCycle: "YEARLY",
    pixFrequency: "ANNUALLY",
    periodMonths: 12,
    firstPrice: 97.9,
    renewalPrice: 167.9,
  },
};

export function getPlan(planId: string): Plan {
  const plan = PLANS[planId as PlanId];
  if (!plan) throw new Error(`Plano desconhecido: ${planId}`);
  return plan;
}
