"use client";

import { useEffect, useMemo, useState } from "react";
import { SCORE_LABELS, type ScanScores } from "@/lib/scan";

const MORNING = [
  { key: "manha-limpeza", label: "Limpeza suave ou só água, conforme sua pele acordou" },
  { key: "manha-antioxidante", label: "Antioxidante (vitamina C ou o que você já tem)" },
  { key: "manha-hidratante", label: "Hidratante" },
  { key: "manha-protetor", label: "Protetor solar — reaplicar se sair no sol" },
];
const NIGHT = [
  { key: "noite-limpeza", label: "Limpeza para tirar protetor e maquiagem" },
  { key: "noite-ativo", label: "Ativo de foco nas suas prioridades (noites alternadas no início)" },
  { key: "noite-hidratante", label: "Hidratante para fechar" },
];

interface SavedScan {
  apparentAge: number;
  scores: Record<string, number>;
  priorities: string[];
  createdAt: string;
}

export default function MemberArea() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [scan, setScan] = useState<SavedScan | null>(null);
  const [startedAt, setStartedAt] = useState<string>(today);
  const [cancelMsg, setCancelMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const savedScan = localStorage.getItem("glow-scan");
      if (savedScan) setScan(JSON.parse(savedScan) as SavedScan);
      const start = localStorage.getItem("glow-started-at") ?? today;
      localStorage.setItem("glow-started-at", start);
      setStartedAt(start);
      const savedChecks = localStorage.getItem(`glow-checks-${today}`);
      if (savedChecks) setChecks(JSON.parse(savedChecks) as Record<string, boolean>);
    } catch { /* estado local opcional */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const day = useMemo(() => {
    const diff = Math.floor(
      (new Date(today).getTime() - new Date(startedAt).getTime()) / 86_400_000,
    );
    return Math.min(90, Math.max(1, diff + 1));
  }, [startedAt, today]);
  const phase = day <= 14 ? "Adaptação" : day <= 60 ? "Foco nas prioridades" : "Manutenção";
  const nextRescan = useMemo(() => {
    const base = scan ? new Date(scan.createdAt) : new Date(startedAt);
    base.setDate(base.getDate() + 30);
    return base.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  }, [scan, startedAt]);
  const doneCount = [...MORNING, ...NIGHT].filter((s) => checks[s.key]).length;

  function toggle(key: string, done: boolean) {
    const next = { ...checks, [key]: done };
    setChecks(next);
    localStorage.setItem(`glow-checks-${today}`, JSON.stringify(next));
    const userId = localStorage.getItem("glow-user-id");
    if (userId) {
      void fetch("/api/member", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "ritual", userId, date: today, stepKey: key, done }),
      }).catch(() => undefined);
    }
  }

  async function cancel() {
    const subscriptionId = localStorage.getItem("glow-subscription-id");
    if (!subscriptionId) {
      setCancelMsg("Nenhuma assinatura ativa encontrada neste aparelho. Entre pelo link do seu e-mail para cancelar.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/subscription/cancel", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscriptionId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Não consegui cancelar agora.");
      setCancelMsg(`Assinatura cancelada. Seu acesso continua até ${data.accessUntil ?? "o fim do período pago"}.`);
    } catch (error) {
      setCancelMsg(error instanceof Error ? error.message : "Erro inesperado.");
    } finally { setBusy(false); }
  }

  const renderSteps = (title: string, steps: typeof MORNING) => (
    <div className="card">
      <h3>{title}</h3>
      {steps.map((step) => (
        <label className="check" key={step.key}>
          <input type="checkbox" checked={Boolean(checks[step.key])}
            onChange={(e) => toggle(step.key, e.target.checked)} />
          <span>{step.label}</span>
        </label>
      ))}
    </div>
  );

  return (
    <section>
      <p className="eyebrow">Área da assinante</p>
      <h2>Seu ritual de hoje</h2>
      <p className="muted">Dia {day} de 90 · fase de {phase.toLowerCase()} · {doneCount} de 7 passos feitos.
        Próximo re-scan em {nextRescan}.</p>
      <div className="progress"><i style={{ width: `${(day / 90) * 100}%` }} /></div>
      {renderSteps("Manhã", MORNING)}
      {renderSteps("Noite", NIGHT)}
      <div className="card">
        <h3>Evolução das suas notas</h3>
        {scan ? (
          <>
            <p>Último scan: idade aparente de {scan.apparentAge} anos.
              Prioridades: {scan.priorities.join(", ")}.</p>
            {Object.entries(scan.scores).map(([key, value]) => (
              <div className="score" key={key}>
                <span>{SCORE_LABELS[key as keyof ScanScores] ?? key}</span><strong>{value}/100</strong>
                <span className="bar"><i style={{ width: `${value}%` }} /></span>
              </div>
            ))}
            <p className="small muted">No re-scan mensal, as novas notas aparecem ao lado destas.</p>
          </>
        ) : (
          <p className="muted">Faça seu primeiro scan na página inicial para ver a evolução aqui.</p>
        )}
        <a className="btn secondary" href="/">Fazer re-scan</a>
      </div>
      <div className="card">
        <h3>Assinatura</h3>
        <p className="muted">Cancele quando quiser, sem falar com ninguém. O acesso
          continua até o fim do período já pago, e a garantia é de 30 dias.</p>
        {cancelMsg && <div className="ok" role="status">{cancelMsg}</div>}
        <button className="btn secondary" disabled={busy} onClick={cancel}>
          {busy ? "Cancelando…" : "Cancelar minha assinatura"}
        </button>
      </div>
    </section>
  );
}
