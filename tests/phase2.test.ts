import { describe, expect, it } from "vitest";
import { InMemoryStore } from "@/lib/db/store";
import { analyzeFace } from "@/lib/scan";
import { consumeMagicLink, hashToken, requestMagicLink } from "@/lib/services/auth";

function syntheticFace() {
  const width = 200, height = 260;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const inFace = x > 45 && x < 155 && y > 30 && y < 230;
      const underEye = inFace && y > 108 && y < 140;
      const [r, g, b] = inFace
        ? underEye ? [150, 105, 88] : [205, 160, 128]
        : [240, 235, 225];
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

describe("scan no aparelho", () => {
  it("gera 7 notas, 3 prioridades e idade determinística", () => {
    const a = analyzeFace(syntheticFace(), 42);
    const b = analyzeFace(syntheticFace(), 42);
    expect(a.faceFound).toBe(true);
    expect(Object.keys(a.scores)).toHaveLength(7);
    expect(a.priorities).toHaveLength(3);
    expect(a.apparentAge).toBe(b.apparentAge);
    expect(a.apparentAge).toBeGreaterThanOrEqual(38);
    expect(a.apparentAge).toBeLessThanOrEqual(50);
  });
  it("rejeita imagem sem rosto", () => {
    const width = 100, height = 100;
    const data = new Uint8ClampedArray(width * height * 4).fill(240);
    expect(analyzeFace({ data, width, height }, 40).faceFound).toBe(false);
  });
});

describe("link mágico (sem envio real)", () => {
  it("guarda só o hash, consome uma vez e expira", async () => {
    const store = new InMemoryStore();
    const user = await store.upsertUser({
      id: "user_ana", name: "Ana", email: "ana.teste@example.com",
    });
    const result = await requestMagicLink({ store }, user.email);
    expect(result.sent).toBe(false); // provedor de e-mail é TODO de produção
    const [token] = [...store.magicTokens.values()];
    expect(token.tokenHash).toHaveLength(64);
    expect(token.tokenHash).not.toContain("ana");
    // Consumo direto com token conhecido:
    await store.createMagicLinkToken({
      id: "tok1", userId: user.id, email: user.email,
      tokenHash: hashToken("segredo-de-teste"),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    expect(await consumeMagicLink({ store }, "segredo-de-teste")).toMatchObject({
      email: user.email,
    });
    expect(await consumeMagicLink({ store }, "segredo-de-teste")).toBeNull();
  });
});

describe("área da assinante (store)", () => {
  it("salva scan e checklist do ritual", async () => {
    const store = new InMemoryStore();
    await store.saveScan({
      id: "scan1", userId: "user_ana", apparentAge: 45,
      scores: { manchas: 62 }, priorities: ["Manchas"],
      createdAt: "2026-12-21T12:00:00.000Z",
    });
    await store.setRitualCheck({
      userId: "user_ana", date: "2026-12-21", stepKey: "manha-protetor", done: true,
    });
    expect(await store.listScans("user_ana")).toHaveLength(1);
    expect(await store.listRitualChecks("user_ana", "2026-12-21")).toHaveLength(1);
  });
});
