import { NextResponse } from "next/server";
import { AsaasError } from "./asaas/client";

export function jsonError(error: unknown): NextResponse {
  if (error instanceof AsaasError) {
    // Não vaza corpo bruto do Asaas nem qualquer segredo para o cliente.
    return NextResponse.json(
      { error: "Falha ao falar com o meio de pagamento. Tente de novo." },
      { status: 502 },
    );
  }
  const message = error instanceof Error ? error.message : "Erro inesperado";
  return NextResponse.json({ error: message }, { status: 400 });
}

export async function readJson<T>(request: Request): Promise<T> {
  return (await request.json()) as T;
}
