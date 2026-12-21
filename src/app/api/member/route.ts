import { NextResponse } from "next/server";
import { getStore } from "@/lib/db/store";
import { jsonError, readJson } from "@/lib/http";

export const runtime = "nodejs";

/**
 * Área da assinante (dados). TODO(produção): exigir sessão do link mágico
 * e derivar o userId dela, nunca do corpo da requisição.
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const userId = url.searchParams.get("userId") ?? "";
    const date = url.searchParams.get("date") ?? new Date().toISOString().slice(0, 10);
    const store = getStore();
    const [subscriptions, scans, checks] = await Promise.all([
      store.listSubscriptionsByUser(userId),
      store.listScans(userId),
      store.listRitualChecks(userId, date),
    ]);
    return NextResponse.json({ subscriptions, scans, checks });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await readJson<{
      kind: "scan" | "ritual";
      userId: string;
      apparentAge?: number;
      scores?: Record<string, number>;
      priorities?: string[];
      date?: string;
      stepKey?: string;
      done?: boolean;
    }>(request);
    const store = getStore();
    if (body.kind === "scan") {
      const scan = await store.saveScan({
        id: crypto.randomUUID(),
        userId: body.userId,
        apparentAge: body.apparentAge ?? 0,
        scores: body.scores ?? {},
        priorities: body.priorities ?? [],
        createdAt: new Date().toISOString(),
      });
      return NextResponse.json({ scan }, { status: 201 });
    }
    const check = await store.setRitualCheck({
      userId: body.userId,
      date: body.date ?? new Date().toISOString().slice(0, 10),
      stepKey: body.stepKey ?? "",
      done: Boolean(body.done),
    });
    return NextResponse.json({ check });
  } catch (error) {
    return jsonError(error);
  }
}
