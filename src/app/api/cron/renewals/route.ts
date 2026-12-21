import { NextResponse } from "next/server";
import { createAsaasClientFromEnv } from "@/lib/asaas/client";
import { getStore } from "@/lib/db/store";
import { jsonError } from "@/lib/http";
import { runPixRenewals } from "@/lib/services/renewal";
import { verifyWebhookToken } from "@/lib/services/webhook";

export const runtime = "nodejs";

/**
 * POST /api/cron/renewals — rotina diária de renovação Pix.
 * Chamar uma vez por dia pelo agendador da hospedagem, com o header
 * x-cron-secret igual a CRON_SECRET. Idempotente por ciclo.
 */
export async function POST(request: Request) {
  const received = request.headers.get("x-cron-secret");
  if (!verifyWebhookToken(received, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }
  try {
    const result = await runPixRenewals({
      asaas: createAsaasClientFromEnv(),
      store: getStore(),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return jsonError(error);
  }
}
