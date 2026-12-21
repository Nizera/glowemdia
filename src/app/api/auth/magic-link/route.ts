import { NextResponse } from "next/server";
import { getStore } from "@/lib/db/store";
import { jsonError, readJson } from "@/lib/http";
import { consumeMagicLink, requestMagicLink } from "@/lib/services/auth";

export const runtime = "nodejs";

/** POST /api/auth/magic-link — pede link mágico (envio é TODO de produção). */
export async function POST(request: Request) {
  try {
    const { email } = await readJson<{ email: string }>(request);
    if (!email?.includes("@")) {
      return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });
    }
    const result = await requestMagicLink({ store: getStore() }, email);
    return NextResponse.json(result, { status: result.sent ? 200 : 501 });
  } catch (error) {
    return jsonError(error);
  }
}

/** GET /api/auth/magic-link?token=... — consome o token uma única vez. */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const session = token
    ? await consumeMagicLink({ store: getStore() }, token)
    : null;
  if (!session) {
    return NextResponse.json({ error: "Link inválido ou expirado." }, { status: 401 });
  }
  // TODO(produção): criar cookie de sessão httpOnly aqui.
  return NextResponse.json({ ok: true, email: session.email });
}
