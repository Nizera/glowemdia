import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresStore } from "@/lib/db/postgres-store";

/**
 * Integração Postgres: só roda com DATABASE_URL de um banco de teste.
 * Sem banco, a suíte é pulada com aviso claro (nunca falha por ausência).
 */
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.warn(
    "[postgres.integration] DATABASE_URL não definida: testes de integração Postgres pulados.",
  );
}

describe.skipIf(!databaseUrl)("PostgresStore (integração)", () => {
  const store = new PostgresStore(databaseUrl as string);
  const email = `teste-${randomUUID()}@example.com`;

  beforeAll(async () => {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: databaseUrl });
    await pool.query(readFileSync("db/schema.sql", "utf8"));
    await pool.end();
  });
  afterAll(async () => {
    await store.close();
  });

  it("usuária, assinatura, cobrança idempotente e webhook idempotente", async () => {
    const user = await store.upsertUser({ name: "Ana Teste", email });
    const subId = randomUUID();
    await store.createSubscription({
      id: subId, userId: user.id, planId: "trimestral", method: "PIX",
      status: "PENDING_PAYMENT", externalReference: subId,
    });
    const charge = {
      id: randomUUID(), subscriptionId: subId, cycleKey: "initial",
      amount: 57.9, dueDate: "2026-12-22", status: "PENDING",
    };
    expect(await store.createChargeIfAbsent(charge)).not.toBeNull();
    expect(await store.createChargeIfAbsent(charge)).toBeNull();
    const event = { id: `evt_${randomUUID()}`, type: "PAYMENT_CONFIRMED", payload: {} };
    expect(await store.recordWebhookEventIfAbsent(event)).toBe(true);
    expect(await store.recordWebhookEventIfAbsent(event)).toBe(false);
    const updated = await store.updateSubscription(subId, { status: "ACTIVE" });
    expect(updated.status).toBe("ACTIVE");
  });
});
