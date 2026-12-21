import { NextResponse } from "next/server";
import { createAsaasClientFromEnv } from "@/lib/asaas/client";
import { getStore } from "@/lib/db/store";
import { jsonError, readJson } from "@/lib/http";
import { createPixCheckout, type CheckoutInput } from "@/lib/services/checkout";

export const runtime = "nodejs";

/** POST /api/checkout/pix — cria cliente + autorização Pix Automático manual. */
export async function POST(request: Request) {
  try {
    const input = await readJson<CheckoutInput>(request);
    const result = await createPixCheckout(
      { asaas: createAsaasClientFromEnv(), store: getStore() },
      input,
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
