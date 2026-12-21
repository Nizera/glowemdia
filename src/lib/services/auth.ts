import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Store } from "../db/store";

/**
 * Link mágico por e-mail, desenhado sem provedor externo.
 * O token em claro só existe no link enviado; no banco fica o hash.
 * TODO(produção): plugar provedor de e-mail transacional para enviar o
 * link e criar a sessão (cookie httpOnly) após o consumo do token.
 * Nada aqui envia e-mail de verdade.
 */

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function requestMagicLink(
  deps: { store: Store; now?: () => Date },
  email: string,
): Promise<{ sent: false; reason: string }> {
  const user = await deps.store.getUserByEmail(email.trim().toLowerCase());
  if (user) {
    const token = randomBytes(32).toString("base64url");
    const now = (deps.now ?? (() => new Date()))();
    await deps.store.createMagicLinkToken({
      id: randomUUID(),
      userId: user.id,
      email: user.email,
      tokenHash: hashToken(token),
      expiresAt: new Date(now.getTime() + 15 * 60_000).toISOString(),
    });
    // TODO(produção): enviar `${APP_BASE_URL}/entrar?token=${token}` pelo
    // provedor de e-mail. Sem provedor, o token não sai do servidor.
  }
  // Resposta igual exista ou não a conta, para não vazar cadastro.
  return {
    sent: false,
    reason:
      "Envio de e-mail ainda não configurado neste ambiente. O link mágico está desenhado e testado, falta o provedor transacional.",
  };
}

export async function consumeMagicLink(
  deps: { store: Store; now?: () => Date },
  token: string,
): Promise<{ userId: string; email: string } | null> {
  const now = (deps.now ?? (() => new Date()))();
  const record = await deps.store.consumeMagicLinkToken(
    hashToken(token),
    now.toISOString(),
  );
  return record ? { userId: record.userId, email: record.email } : null;
}
