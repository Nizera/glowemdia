import { NextResponse } from "next/server";
import { createAsaasClientFromEnv } from "@/lib/asaas/client";
import { getStore } from "@/lib/db/store";
import { jsonError, readJson } from "@/lib/http";
import { cancelSubscription } from "@/lib/services/cancel";

export const runtime = "nodejs";

/**
 * POST /api/subscription/cancel — cancelamento pela área da assinante.
 * TODO(produção): exigir sessão autenticada e conferir que a assinatura
 * pertence à usuária logada antes de cancelar.
 */
export async function POST(request: Request) {
  try {
    const { subscriptionId } = await readJson<{ subscriptionId: string }>(request);
    const subscription = await cancelSubscription(
      { asaas: createAsaasClientFromEnv(), store: getStore() },
      subscriptionId,
    );
    return NextResponse.json({
      subscriptionId: subscription.id,
      status: subscription.status,
      accessUntil: subscription.currentPeriodEnd ?? null,
    });
  } catch (error) {
    return jsonError(error);
  }
}
