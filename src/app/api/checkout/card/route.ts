import { NextResponse } from "next/server";
import { createAsaasClientFromEnv } from "@/lib/asaas/client";
import { getStore } from "@/lib/db/store";
import { jsonError, readJson } from "@/lib/http";
import { createCardCheckout, type CheckoutInput } from "@/lib/services/checkout";

export const runtime = "nodejs";

/** POST /api/checkout/card — cria checkout hospedado recorrente do Asaas. */
export async function POST(request: Request) {
  try {
    const input = await readJson<CheckoutInput>(request);
    const result = await createCardCheckout(
      {
        asaas: createAsaasClientFromEnv(),
        store: getStore(),
        appBaseUrl: process.env.APP_BASE_URL ?? "http://localhost:3000",
      },
      input,
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
