import { Pool, type PoolClient } from "pg";
import type {
  Charge,
  MagicLinkToken,
  RitualCheck,
  ScanResult,
  Store,
  Subscription,
  User,
  WebhookEvent,
} from "./store";

/**
 * Store Postgres real, a partir de db/schema.sql.
 * Idempotência vem das unicidades do banco: webhook_events.id,
 * charges(subscription_id, cycle_key) e magic_link_tokens.token_hash.
 * IDs internos são UUID no banco; ids não-UUID (ex.: user_ana de teste)
 * são aceitos gerando um UUID e mantendo correlação por e-mail.
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function dateOnly(value: unknown): string | undefined {
  if (!value) return undefined;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}
function iso(value: unknown): string | undefined {
  if (!value) return undefined;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

type Row = Record<string, unknown>;
const mapUser = (r: Row): User => ({
  id: String(r.id),
  name: String(r.name),
  email: String(r.email),
  cpfCnpj: (r.cpf_cnpj as string) ?? undefined,
  mobilePhone: (r.mobile_phone as string) ?? undefined,
  asaasCustomerId: (r.asaas_customer_id as string) ?? undefined,
});
const mapSubscription = (r: Row): Subscription => ({
  id: String(r.id),
  userId: String(r.user_id),
  planId: String(r.plan_id),
  method: r.method as Subscription["method"],
  status: r.status as Subscription["status"],
  externalReference: String(r.external_reference),
  asaasCustomerId: (r.asaas_customer_id as string) ?? undefined,
  asaasSubscriptionId: (r.asaas_subscription_id as string) ?? undefined,
  pixAuthorizationId: (r.pix_authorization_id as string) ?? undefined,
  pixAuthorizationStatus: (r.pix_authorization_status as string) ?? undefined,
  currentPeriodEnd: dateOnly(r.current_period_end),
  cancelledAt: iso(r.cancelled_at),
});
const mapCharge = (r: Row): Charge => ({
  id: String(r.id),
  subscriptionId: String(r.subscription_id),
  cycleKey: String(r.cycle_key),
  asaasPaymentId: (r.asaas_payment_id as string) ?? undefined,
  amount: Number(r.amount),
  dueDate: dateOnly(r.due_date) ?? "",
  status: String(r.status),
});

export class PostgresStore implements Store {
  private pool: Pool;
  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }
  async close(): Promise<void> {
    await this.pool.end();
  }
  private async q<T extends Row = Row>(
    text: string,
    params: unknown[] = [],
    client?: PoolClient,
  ): Promise<T[]> {
    const runner = client ?? this.pool;
    const result = await runner.query(text, params as never[]);
    return result.rows as T[];
  }

  async upsertUser(input: Omit<User, "id"> & { id?: string }): Promise<User> {
    const id = input.id && UUID_RE.test(input.id) ? input.id : undefined;
    const rows = await this.q(
      `insert into users (id, name, email, cpf_cnpj, mobile_phone, asaas_customer_id)
       values (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6)
       on conflict (email) do update set
         name = excluded.name,
         cpf_cnpj = coalesce(excluded.cpf_cnpj, users.cpf_cnpj),
         mobile_phone = coalesce(excluded.mobile_phone, users.mobile_phone),
         asaas_customer_id = coalesce(excluded.asaas_customer_id, users.asaas_customer_id)
       returning *`,
      [id ?? null, input.name, input.email, input.cpfCnpj ?? null,
       input.mobilePhone ?? null, input.asaasCustomerId ?? null],
    );
    return mapUser(rows[0]);
  }
  async setUserAsaasCustomerId(userId: string, asaasCustomerId: string) {
    if (!UUID_RE.test(userId)) return;
    await this.q(`update users set asaas_customer_id = $2 where id = $1`, [
      userId, asaasCustomerId,
    ]);
  }
  async getUserByEmail(email: string): Promise<User | null> {
    const rows = await this.q(`select * from users where email = $1`, [email]);
    return rows[0] ? mapUser(rows[0]) : null;
  }

  async createSubscription(input: Subscription): Promise<Subscription> {
    const rows = await this.q(
      `insert into subscriptions (id, user_id, plan_id, method, status,
         external_reference, asaas_customer_id, asaas_subscription_id,
         pix_authorization_id, pix_authorization_status, current_period_end, cancelled_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *`,
      [input.id, input.userId, input.planId, input.method, input.status,
       input.externalReference, input.asaasCustomerId ?? null,
       input.asaasSubscriptionId ?? null, input.pixAuthorizationId ?? null,
       input.pixAuthorizationStatus ?? null, input.currentPeriodEnd ?? null,
       input.cancelledAt ?? null],
    );
    return mapSubscription(rows[0]);
  }
  async updateSubscription(id: string, patch: Partial<Subscription>) {
    const cols: Record<string, unknown> = {
      plan_id: patch.planId, method: patch.method, status: patch.status,
      asaas_customer_id: patch.asaasCustomerId,
      asaas_subscription_id: patch.asaasSubscriptionId,
      pix_authorization_id: patch.pixAuthorizationId,
      pix_authorization_status: patch.pixAuthorizationStatus,
      current_period_end: patch.currentPeriodEnd,
      cancelled_at: patch.cancelledAt,
    };
    const entries = Object.entries(cols).filter(([, v]) => v !== undefined);
    if (entries.length === 0) {
      const current = await this.getSubscription(id);
      if (!current) throw new Error(`Assinatura não encontrada: ${id}`);
      return current;
    }
    const sets = entries.map(([col], i) => `${col} = $${i + 2}`).join(", ");
    const rows = await this.q(
      `update subscriptions set ${sets}, updated_at = now() where id = $1 returning *`,
      [id, ...entries.map(([, v]) => v)],
    );
    if (!rows[0]) throw new Error(`Assinatura não encontrada: ${id}`);
    return mapSubscription(rows[0]);
  }
  async getSubscription(id: string) {
    if (!UUID_RE.test(id)) return null;
    const rows = await this.q(`select * from subscriptions where id = $1`, [id]);
    return rows[0] ? mapSubscription(rows[0]) : null;
  }
  private async findSub(where: string, value: string) {
    const rows = await this.q(
      `select * from subscriptions where ${where} = $1 limit 1`, [value],
    );
    return rows[0] ? mapSubscription(rows[0]) : null;
  }
  findSubscriptionByExternalReference(ref: string) {
    return this.findSub("external_reference", ref);
  }
  findSubscriptionByAsaasSubscriptionId(id: string) {
    return this.findSub("asaas_subscription_id", id);
  }
  findSubscriptionByPixAuthorizationId(id: string) {
    return this.findSub("pix_authorization_id", id);
  }
  async listSubscriptions(): Promise<Subscription[]> {
    return (await this.q(`select * from subscriptions order by created_at`)).map(mapSubscription);
  }
  async listSubscriptionsByUser(userId: string): Promise<Subscription[]> {
    if (!UUID_RE.test(userId)) return [];
    return (await this.q(
      `select * from subscriptions where user_id = $1 order by created_at desc`, [userId],
    )).map(mapSubscription);
  }

  async createChargeIfAbsent(input: Charge): Promise<Charge | null> {
    const rows = await this.q(
      `insert into charges (id, subscription_id, cycle_key, asaas_payment_id, amount, due_date, status)
       values (coalesce($1::uuid, gen_random_uuid()),$2,$3,$4,$5,$6,$7)
       on conflict (subscription_id, cycle_key) do nothing returning *`,
      [UUID_RE.test(input.id) ? input.id : null, input.subscriptionId,
       input.cycleKey, input.asaasPaymentId ?? null, input.amount,
       input.dueDate, input.status],
    );
    return rows[0] ? mapCharge(rows[0]) : null;
  }
  async findChargeByCycle(subscriptionId: string, cycleKey: string) {
    const rows = await this.q(
      `select * from charges where subscription_id = $1 and cycle_key = $2`,
      [subscriptionId, cycleKey],
    );
    return rows[0] ? mapCharge(rows[0]) : null;
  }
  private async patchCharge(where: string, value: string, patch: Partial<Charge>) {
    const cols: Record<string, unknown> = {
      asaas_payment_id: patch.asaasPaymentId, amount: patch.amount,
      due_date: patch.dueDate, status: patch.status,
    };
    const entries = Object.entries(cols).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return null;
    const sets = entries.map(([col], i) => `${col} = $${i + 2}`).join(", ");
    const rows = await this.q(
      `update charges set ${sets} where ${where} = $1 returning *`,
      [value, ...entries.map(([, v]) => v)],
    );
    return rows[0] ? mapCharge(rows[0]) : null;
  }
  updateCharge(id: string, patch: Partial<Charge>) {
    return this.patchCharge("id", id, patch);
  }
  updateChargeByAsaasPaymentId(asaasPaymentId: string, patch: Partial<Charge>) {
    return this.patchCharge("asaas_payment_id", asaasPaymentId, patch);
  }

  async saveScan(scan: ScanResult): Promise<ScanResult> {
    const rows = await this.q(
      `insert into scan_results (user_id, apparent_age, scores, priorities)
       values ($1,$2,$3::jsonb,$4) returning *`,
      [scan.userId, scan.apparentAge, JSON.stringify(scan.scores), scan.priorities],
    );
    const r = rows[0];
    return {
      id: String(r.id), userId: String(r.user_id),
      apparentAge: Number(r.apparent_age),
      scores: r.scores as Record<string, number>,
      priorities: (r.priorities as string[]) ?? [],
      createdAt: iso(r.created_at) ?? scan.createdAt,
    };
  }
  async listScans(userId: string): Promise<ScanResult[]> {
    if (!UUID_RE.test(userId)) return [];
    const rows = await this.q(
      `select * from scan_results where user_id = $1 order by created_at`, [userId],
    );
    return rows.map((r) => ({
      id: String(r.id), userId: String(r.user_id),
      apparentAge: Number(r.apparent_age),
      scores: r.scores as Record<string, number>,
      priorities: (r.priorities as string[]) ?? [],
      createdAt: iso(r.created_at) ?? "",
    }));
  }
  async setRitualCheck(check: RitualCheck): Promise<RitualCheck> {
    await this.q(
      `insert into ritual_checks (user_id, date, step_key, done) values ($1,$2,$3,$4)
       on conflict (user_id, date, step_key) do update set done = excluded.done`,
      [check.userId, check.date, check.stepKey, check.done],
    );
    return check;
  }
  async listRitualChecks(userId: string, date: string): Promise<RitualCheck[]> {
    if (!UUID_RE.test(userId)) return [];
    const rows = await this.q(
      `select * from ritual_checks where user_id = $1 and date = $2`, [userId, date],
    );
    return rows.map((r) => ({
      userId: String(r.user_id), date: dateOnly(r.date) ?? date,
      stepKey: String(r.step_key), done: Boolean(r.done),
    }));
  }
  async createMagicLinkToken(token: MagicLinkToken): Promise<void> {
    await this.q(
      `insert into magic_link_tokens (user_id, email, token_hash, expires_at)
       values ($1,$2,$3,$4)`,
      [token.userId, token.email, token.tokenHash, token.expiresAt],
    );
  }
  async consumeMagicLinkToken(
    tokenHash: string, nowIso: string,
  ): Promise<MagicLinkToken | null> {
    const rows = await this.q(
      `update magic_link_tokens set used_at = $2
       where token_hash = $1 and used_at is null and expires_at > $2
       returning *`,
      [tokenHash, nowIso],
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      id: String(r.id), userId: String(r.user_id), email: String(r.email),
      tokenHash: String(r.token_hash), expiresAt: iso(r.expires_at) ?? "",
      usedAt: iso(r.used_at),
    };
  }

  async recordWebhookEventIfAbsent(event: WebhookEvent): Promise<boolean> {
    const rows = await this.q(
      `insert into webhook_events (id, type, payload) values ($1,$2,$3::jsonb)
       on conflict (id) do nothing returning id`,
      [event.id, event.type, JSON.stringify(event.payload)],
    );
    return rows.length > 0;
  }
  async markWebhookProcessed(id: string): Promise<void> {
    await this.q(`update webhook_events set processed_at = now() where id = $1`, [id]);
  }
}
