import { NextResponse } from "next/server";
import { getStore } from "@/lib/db/store";
import {
  handleAsaasWebhook,
  verifyWebhookToken,
  type AsaasWebhookEvent,
} from "@/lib/services/webhook";

export const runtime = "nodejs";

/**
 * POST /api/webhooks/asaas — notificações do Asaas.
 * Confere o token do webhook, grava o evento pelo ID (idempotência) e só
 * então libera/encerra acesso. Responde 200 também em duplicado, para o
 * Asaas parar de reentregar.
 */
export async function POST(request: Request) {
  const receivedToken = request.headers.get("asaas-access-token");
  if (!verifyWebhookToken(receivedToken, process.env.ASAAS_WEBHOOK_TOKEN)) {
    return NextResponse.json({ error: "Token inválido" }, { status: 401 });
  }

  const event = (await request.json()) as AsaasWebhookEvent;
  if (!event?.id || !event?.event) {
    return NextResponse.json({ error: "Evento malformado" }, { status: 400 });
  }

  const result = await handleAsaasWebhook({ store: getStore() }, event);
  return NextResponse.json({ ok: true, ...result });
}
