/**
 * Contrato de persistência do checkout. O schema relacional está em
 * db/schema.sql; esta interface é o que os serviços usam, para os testes
 * rodarem com a implementação em memória e produção plugar Postgres
 * (DATABASE_URL) sem mudar a regra de negócio.
 */

export type SubscriptionMethod = "PIX" | "CARD";
export type SubscriptionStatus =
  | "PENDING_PAYMENT"
  | "ACTIVE"
  | "PAST_DUE"
  | "CANCELLED"
  | "REFUNDED";

export interface User {
  id: string;
  name: string;
  email: string;
  cpfCnpj?: string;
  mobilePhone?: string;
  asaasCustomerId?: string;
}

export interface Subscription {
  id: string;
  userId: string;
  planId: string;
  method: SubscriptionMethod;
  status: SubscriptionStatus;
  externalReference: string;
  asaasCustomerId?: string;
  asaasSubscriptionId?: string;
  pixAuthorizationId?: string;
  pixAuthorizationStatus?: string;
  currentPeriodEnd?: string; // YYYY-MM-DD
  cancelledAt?: string;
}

export interface Charge {
  id: string;
  subscriptionId: string;
  cycleKey: string;
  asaasPaymentId?: string;
  amount: number;
  dueDate: string;
  status: string;
}

export interface ScanResult {
  id: string;
  userId: string;
  apparentAge: number;
  scores: Record<string, number>;
  priorities: string[];
  createdAt: string;
}

export interface RitualCheck {
  userId: string;
  date: string; // YYYY-MM-DD
  stepKey: string;
  done: boolean;
}

export interface MagicLinkToken {
  id: string;
  userId: string;
  email: string;
  tokenHash: string;
  expiresAt: string;
  usedAt?: string;
}

export interface WebhookEvent {
  id: string;
  type: string;
  payload: unknown;
  processedAt?: string;
}

export interface Store {
  upsertUser(input: Omit<User, "id"> & { id?: string }): Promise<User>;
  setUserAsaasCustomerId(userId: string, asaasCustomerId: string): Promise<void>;

  createSubscription(input: Subscription): Promise<Subscription>;
  updateSubscription(id: string, patch: Partial<Subscription>): Promise<Subscription>;
  getSubscription(id: string): Promise<Subscription | null>;
  findSubscriptionByExternalReference(ref: string): Promise<Subscription | null>;
  findSubscriptionByAsaasSubscriptionId(id: string): Promise<Subscription | null>;
  findSubscriptionByPixAuthorizationId(id: string): Promise<Subscription | null>;
  listSubscriptions(): Promise<Subscription[]>;

  /** Retorna null se já existir cobrança para o ciclo (idempotência). */
  createChargeIfAbsent(input: Charge): Promise<Charge | null>;
  findChargeByCycle(subscriptionId: string, cycleKey: string): Promise<Charge | null>;
  updateCharge(id: string, patch: Partial<Charge>): Promise<Charge | null>;
  updateChargeByAsaasPaymentId(
    asaasPaymentId: string,
    patch: Partial<Charge>,
  ): Promise<Charge | null>;

  getUserByEmail(email: string): Promise<User | null>;
  listSubscriptionsByUser(userId: string): Promise<Subscription[]>;
  saveScan(scan: ScanResult): Promise<ScanResult>;
  listScans(userId: string): Promise<ScanResult[]>;
  setRitualCheck(check: RitualCheck): Promise<RitualCheck>;
  listRitualChecks(userId: string, date: string): Promise<RitualCheck[]>;
  createMagicLinkToken(token: MagicLinkToken): Promise<void>;
  consumeMagicLinkToken(tokenHash: string, nowIso: string): Promise<MagicLinkToken | null>;

  /** Retorna false se o evento já foi gravado (reentrega de webhook). */
  recordWebhookEventIfAbsent(event: WebhookEvent): Promise<boolean>;
  markWebhookProcessed(id: string): Promise<void>;
}

/** Implementação em memória para testes e desenvolvimento local sem banco. */
export class InMemoryStore implements Store {
  users = new Map<string, User>();
  subscriptions = new Map<string, Subscription>();
  charges = new Map<string, Charge>();
  webhookEvents = new Map<string, WebhookEvent>();
  scans: ScanResult[] = [];
  ritualChecks = new Map<string, RitualCheck>();
  magicTokens = new Map<string, MagicLinkToken>();
  private seq = 0;

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}_${this.seq}`;
  }

  async upsertUser(input: Omit<User, "id"> & { id?: string }): Promise<User> {
    const id = input.id ?? this.nextId("user");
    const existing = this.users.get(id);
    const user: User = { ...existing, ...input, id };
    this.users.set(id, user);
    return user;
  }

  async setUserAsaasCustomerId(userId: string, asaasCustomerId: string): Promise<void> {
    const user = this.users.get(userId);
    if (user) user.asaasCustomerId = asaasCustomerId;
  }

  async createSubscription(input: Subscription): Promise<Subscription> {
    this.subscriptions.set(input.id, { ...input });
    return input;
  }

  async updateSubscription(
    id: string,
    patch: Partial<Subscription>,
  ): Promise<Subscription> {
    const current = this.subscriptions.get(id);
    if (!current) throw new Error(`Assinatura não encontrada: ${id}`);
    const updated = { ...current, ...patch, id };
    this.subscriptions.set(id, updated);
    return updated;
  }

  async getSubscription(id: string): Promise<Subscription | null> {
    return this.subscriptions.get(id) ?? null;
  }

  async findSubscriptionByExternalReference(
    ref: string,
  ): Promise<Subscription | null> {
    return (
      [...this.subscriptions.values()].find((s) => s.externalReference === ref) ??
      null
    );
  }

  async findSubscriptionByAsaasSubscriptionId(
    id: string,
  ): Promise<Subscription | null> {
    return (
      [...this.subscriptions.values()].find((s) => s.asaasSubscriptionId === id) ??
      null
    );
  }

  async findSubscriptionByPixAuthorizationId(
    id: string,
  ): Promise<Subscription | null> {
    return (
      [...this.subscriptions.values()].find((s) => s.pixAuthorizationId === id) ??
      null
    );
  }

  async listSubscriptions(): Promise<Subscription[]> {
    return [...this.subscriptions.values()];
  }

  async createChargeIfAbsent(input: Charge): Promise<Charge | null> {
    const existing = await this.findChargeByCycle(input.subscriptionId, input.cycleKey);
    if (existing) return null;
    this.charges.set(input.id, { ...input });
    return input;
  }

  async findChargeByCycle(
    subscriptionId: string,
    cycleKey: string,
  ): Promise<Charge | null> {
    return (
      [...this.charges.values()].find(
        (c) => c.subscriptionId === subscriptionId && c.cycleKey === cycleKey,
      ) ?? null
    );
  }

  async updateCharge(id: string, patch: Partial<Charge>): Promise<Charge | null> {
    const charge = this.charges.get(id);
    if (!charge) return null;
    Object.assign(charge, patch);
    return charge;
  }

  async updateChargeByAsaasPaymentId(
    asaasPaymentId: string,
    patch: Partial<Charge>,
  ): Promise<Charge | null> {
    const charge = [...this.charges.values()].find(
      (c) => c.asaasPaymentId === asaasPaymentId,
    );
    if (!charge) return null;
    Object.assign(charge, patch);
    return charge;
  }

  async getUserByEmail(email: string): Promise<User | null> {
    return [...this.users.values()].find((u) => u.email === email) ?? null;
  }
  async listSubscriptionsByUser(userId: string): Promise<Subscription[]> {
    return [...this.subscriptions.values()].filter((s) => s.userId === userId);
  }
  async saveScan(scan: ScanResult): Promise<ScanResult> {
    this.scans.push({ ...scan });
    return scan;
  }
  async listScans(userId: string): Promise<ScanResult[]> {
    return this.scans.filter((s) => s.userId === userId);
  }
  async setRitualCheck(check: RitualCheck): Promise<RitualCheck> {
    this.ritualChecks.set(`${check.userId}|${check.date}|${check.stepKey}`, { ...check });
    return check;
  }
  async listRitualChecks(userId: string, date: string): Promise<RitualCheck[]> {
    return [...this.ritualChecks.values()].filter(
      (c) => c.userId === userId && c.date === date,
    );
  }
  async createMagicLinkToken(token: MagicLinkToken): Promise<void> {
    this.magicTokens.set(token.tokenHash, { ...token });
  }
  async consumeMagicLinkToken(
    tokenHash: string,
    nowIso: string,
  ): Promise<MagicLinkToken | null> {
    const token = this.magicTokens.get(tokenHash);
    if (!token || token.usedAt || token.expiresAt <= nowIso) return null;
    token.usedAt = nowIso;
    return token;
  }

  async recordWebhookEventIfAbsent(event: WebhookEvent): Promise<boolean> {
    if (this.webhookEvents.has(event.id)) return false;
    this.webhookEvents.set(event.id, { ...event });
    return true;
  }

  async markWebhookProcessed(id: string): Promise<void> {
    const event = this.webhookEvents.get(id);
    if (event) event.processedAt = new Date().toISOString();
  }
}

let sharedStore: Store | null = null;

/**
 * Store usado pelas rotas: Postgres quando DATABASE_URL existe, memória
 * caso contrário (dev/testes sem banco). A implementação Postgres fica em
 * src/lib/db/postgres-store.ts e mantém as unicidades de idempotência.
 */
export function getStore(): Store {
  if (!sharedStore) {
    if (process.env.DATABASE_URL) {
      // Import tardio: pg só carrega quando há banco configurado.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { PostgresStore } = require("./postgres-store") as typeof import("./postgres-store");
      sharedStore = new PostgresStore(process.env.DATABASE_URL);
    } else {
      sharedStore = new InMemoryStore();
    }
  }
  return sharedStore;
}
