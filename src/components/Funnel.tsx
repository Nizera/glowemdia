"use client";

import { useEffect, useRef, useState } from "react";
import { GUARANTEE_DAYS, PLANS, type PlanId } from "@/lib/plans";
import { analyzeFace, SCORE_LABELS, type ScanAnalysis } from "@/lib/scan";

type Step = "landing" | "identify" | "scan" | "quiz" | "result" | "plans" | "checkout" | "pix";

const QUIZ: Array<{ q: string; options: string[] }> = [
  { q: "O que mais te incomoda na pele hoje?", options: ["Manchas", "Linhas finas", "Olheiras", "Tom irregular", "Pele sem viço"] },
  { q: "Há quanto tempo isso te incomoda?", options: ["Meses", "1 a 2 anos", "Mais de 2 anos"] },
  { q: "Como sua pele se comporta ao longo do dia?", options: ["Seca", "Normal", "Mista", "Oleosa"] },
  { q: "Sua pele costuma ficar sensível ou vermelha?", options: ["Quase nunca", "Às vezes", "Com frequência"] },
  { q: "Você usa protetor solar todos os dias?", options: ["Sim, sempre", "Às vezes", "Quase nunca"] },
  { q: "Quanto sol você pega na rotina?", options: ["Pouco", "Moderado", "Muito"] },
  { q: "Como é sua rotina atual de skincare?", options: ["Quase nada", "Básico: limpar e hidratar", "Vários passos, sem certeza da ordem"] },
  { q: "O que você já tem em casa?", options: ["Só hidratante", "Vitamina C ou sérum", "Ácidos ou retinol", "Um pouco de tudo"] },
  { q: "Já tentou tratar antes?", options: ["Nunca", "Produtos de farmácia", "Procedimento em clínica"] },
  { q: "Como está seu sono?", options: ["Durmo bem", "Irregular", "Durmo mal"] },
  { q: "E o nível de estresse?", options: ["Baixo", "Moderado", "Alto"] },
  { q: "Quanta água você bebe por dia?", options: ["Pouca", "Cerca de 1 litro", "2 litros ou mais"] },
  { q: "Quanto tempo você tem de manhã e à noite?", options: ["5 minutos", "10 minutos", "15 minutos ou mais"] },
  { q: "Qual orçamento mensal faz sentido pra você?", options: ["Até R$ 80", "R$ 80 a R$ 150", "Acima de R$ 150"] },
  { q: "Em qual cidade você mora? (clima e UV mudam o ritual)", options: ["Sul/Sudeste", "Centro-Oeste", "Nordeste", "Norte"] },
  { q: "Seu objetivo principal nos próximos 90 dias?", options: ["Uniformizar o tom", "Suavizar linhas", "Olhar mais descansado", "Viço e textura"] },
];

const MARKERS = [
  { label: "Testa", x: 50, y: 24 },
  { label: "Olheiras", x: 50, y: 47 },
  { label: "Bochechas", x: 32, y: 60 },
  { label: "Nariz", x: 50, y: 58 },
  { label: "Queixo", x: 50, y: 82 },
];

const money = (v: number) => `R$ ${v.toFixed(2).replace(".", ",")}`;

export default function Funnel() {
  const [step, setStep] = useState<Step>("landing");
  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [consent, setConsent] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ScanAnalysis | null>(null);
  const [scanError, setScanError] = useState("");
  const [answers, setAnswers] = useState<string[]>([]);
  const [quizIndex, setQuizIndex] = useState(0);
  const [planId, setPlanId] = useState<PlanId>("trimestral");
  const [email, setEmail] = useState("");
  const [cpf, setCpf] = useState("");
  const [method, setMethod] = useState<"PIX" | "CARD">("PIX");
  const [busy, setBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [pixPayload, setPixPayload] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);

  async function startCamera() {
    setScanError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" }, audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      setScanError("Não consegui abrir a câmera. Você pode enviar uma selfie da galeria, sem problema.");
    }
  }

  function analyzeCanvas(canvas: HTMLCanvasElement, url: string) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const result = analyzeFace(
      { data: img.data, width: canvas.width, height: canvas.height },
      Number(age) || 40,
    );
    if (!result.faceFound) {
      setScanError("Não encontrei um rosto nítido nessa foto. Tente de frente, com luz natural e sem óculos escuros.");
      return;
    }
    setPhotoUrl(url);
    setAnalysis(result);
    localStorage.setItem("glow-scan", JSON.stringify({
      apparentAge: result.apparentAge, scores: result.scores,
      priorities: result.priorities, createdAt: new Date().toISOString(),
    }));
    setStep("quiz");
  }

  function captureFromCamera() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = 480; canvas.height = 640;
    const ctx = canvas.getContext("2d");
    ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    analyzeCanvas(canvas, canvas.toDataURL("image/jpeg", 0.85));
  }

  function onUpload(file: File | undefined) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 480; canvas.height = 640;
      const ctx = canvas.getContext("2d");
      ctx?.drawImage(image, 0, 0, canvas.width, canvas.height);
      analyzeCanvas(canvas, url);
    };
    image.src = url;
  }

  async function submitCheckout() {
    setBusy(true);
    setCheckoutError("");
    try {
      const userId = localStorage.getItem("glow-user-id") ?? crypto.randomUUID();
      localStorage.setItem("glow-user-id", userId);
      const response = await fetch(`/api/checkout/${method === "PIX" ? "pix" : "card"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId, name, email, cpfCnpj: cpf.replace(/\D/g, "") || undefined, planId,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          String(data.error ?? "").includes("ASAAS_API_KEY")
            ? "O pagamento ainda não está ativado neste ambiente. Seu resultado ficou salvo aqui no aparelho."
            : data.error ?? "Não consegui iniciar o pagamento. Tente de novo.",
        );
      }
      if (data.subscriptionId) localStorage.setItem("glow-subscription-id", data.subscriptionId);
      if (method === "CARD" && data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }
      setPixPayload(data.qrCodePayload ?? "");
      setStep("pix");
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : "Erro inesperado.");
    } finally {
      setBusy(false);
    }
  }

  if (step === "landing") return (
    <section className="hero">
      <p className="eyebrow">Scan gratuito pelo celular</p>
      <h1>Descubra quantos anos a sua pele aparenta</h1>
      <p>Sete leituras região por região, suas três prioridades e um ritual curto
        feito para o seu mapa — usando primeiro o que você já tem em casa.</p>
      <div className="card">
        <p><strong>Como funciona:</strong> foto analisada no seu aparelho, perguntas
          rápidas sobre sua rotina e resultado completo na hora. A imagem não sai do celular.</p>
        <button className="btn" onClick={() => setStep("identify")}>Fazer meu scan gratuito</button>
        <p className="small muted">Estimativa cosmética. Não diagnostica, não trata doença e não substitui dermatologista.</p>
      </div>
    </section>
  );

  if (step === "identify") return (
    <section>
      <h2>Antes do scan, rapidinho</h2>
      <label htmlFor="name">Seu primeiro nome</label>
      <input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" />
      <label htmlFor="age">Sua idade</label>
      <input id="age" inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value)} />
      <label className="check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>Autorizo a análise da minha foto neste aparelho para gerar meu mapa da pele. A imagem não é enviada nem guardada.</span>
      </label>
      <button className="btn" disabled={!name.trim() || !age || !consent}
        onClick={() => setStep("scan")}>Continuar para o scan</button>
    </section>
  );

  if (step === "scan") return (
    <section>
      <h2>{name}, posicione o rosto na moldura</h2>
      <p className="muted">Luz natural, de frente, sem óculos escuros. A foto fica no seu aparelho.</p>
      <div className="facebox scanbox">
        <span className="oval" aria-hidden="true" />
        <video ref={videoRef} playsInline muted aria-label="Câmera para o scan" />
      </div>
      {scanError && <div className="error" role="alert">{scanError}</div>}
      <div className="choices">
        <button className="btn secondary" onClick={startCamera}>Abrir câmera</button>
        <button className="btn" onClick={captureFromCamera}>Tirar foto e analisar</button>
        <label className="btn secondary" style={{ margin: 0 }}>
          Enviar selfie da galeria
          <input type="file" accept="image/*" hidden onChange={(e) => onUpload(e.target.files?.[0])} />
        </label>
      </div>
    </section>
  );

  if (step === "quiz") {
    const current = QUIZ[quizIndex];
    return (
      <section>
        <p className="eyebrow">Pergunta {quizIndex + 1} de {QUIZ.length}</p>
        <div className="progress"><i style={{ width: `${((quizIndex + 1) / QUIZ.length) * 100}%` }} /></div>
        <h2>{current.q}</h2>
        <div className="choices">
          {current.options.map((option) => (
            <button key={option} className="choice" onClick={() => {
              const next = [...answers]; next[quizIndex] = option; setAnswers(next);
              if (quizIndex + 1 < QUIZ.length) setQuizIndex(quizIndex + 1);
              else setStep("result");
            }}>{option}</button>
          ))}
        </div>
      </section>
    );
  }

  if (step === "result" && analysis) return (
    <section>
      <p className="eyebrow">Seu mapa da pele</p>
      <h2>{name}, sua pele aparenta {analysis.apparentAge} anos</h2>
      <p className="muted">Você informou {age}. Leitura cosmética estimada no aparelho, para priorizar o ritual.</p>
      {photoUrl && (
        <div className="facebox">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photoUrl} alt="Sua foto com o mapa por região" />
          {MARKERS.map((m) => (
            <button key={m.label} className="marker" style={{ left: `${m.x}%`, top: `${m.y}%` }}
              aria-label={`Região ${m.label}`}>{m.label}</button>
          ))}
        </div>
      )}
      <div className="card">
        <h3>Suas 3 prioridades</h3>
        <ol>{analysis.priorities.map((p) => <li key={p}>{p}</li>)}</ol>
        {(Object.entries(analysis.scores) as Array<[keyof typeof SCORE_LABELS, number]>).map(([key, value]) => (
          <div className="score" key={key}>
            <span>{SCORE_LABELS[key]}</span><strong>{value}/100</strong>
            <span className="bar"><i style={{ width: `${value}%` }} /></span>
          </div>
        ))}
      </div>
      <div className="card">
        <h3>Prévia do seu ritual</h3>
        <p>Manhã: limpeza suave, antioxidante, hidratante e protetor. Noite: limpeza,
          ativo de foco nas suas prioridades em noites alternadas e hidratação.
          O plano completo de 90 dias usa primeiro os produtos que você já tem.</p>
        <button className="btn" onClick={() => setStep("plans")}>Ver planos do meu ritual</button>
      </div>
    </section>
  );

  if (step === "plans") return (
    <section>
      <h2>Seu ritual de 90 dias, com acompanhamento</h2>
      <p className="muted">Ritual manhã e noite, lista do que faltar por orçamento,
        lembrete de protetor, check-in semanal no WhatsApp e re-scan mensal.
        Garantia de {GUARANTEE_DAYS} dias e cancelamento fácil, sem fidelidade.</p>
      {Object.values(PLANS).map((plan) => (
        <div key={plan.id} className={`plan ${plan.id === "trimestral" ? "featured" : ""}`}>
          <strong>{plan.name}</strong>
          {plan.id === "trimestral" && <span className="eyebrow"> · mais escolhido</span>}
          <div className="price">{money(plan.firstPrice)}</div>
          <p className="muted">no primeiro período, depois {money(plan.renewalPrice)} por ciclo. Cancele quando quiser.</p>
          <button className="btn" onClick={() => { setPlanId(plan.id); setStep("checkout"); }}>
            Começar com o {plan.name.toLowerCase()}
          </button>
        </div>
      ))}
    </section>
  );

  if (step === "pix") return (
    <section>
      <h2>Pague com Pix para ativar</h2>
      <div className="card">
        <p>Ao pagar este QR Code, você também autoriza as renovações automáticas
          no seu banco. O acesso libera assim que o pagamento confirmar.</p>
        <label htmlFor="pix">Pix copia e cola</label>
        <input id="pix" readOnly value={pixPayload} onFocus={(e) => e.target.select()} />
        <button className="btn" onClick={() => navigator.clipboard?.writeText(pixPayload)}>
          Copiar código Pix
        </button>
        <p className="small muted">Depois de pagar, entre na área da assinante com seu e-mail.</p>
      </div>
    </section>
  );

  return (
    <section>
      <h2>Quase lá, {name}</h2>
      <p className="muted">Plano {PLANS[planId].name}: {money(PLANS[planId].firstPrice)} hoje,
        renovação de {money(PLANS[planId].renewalPrice)} por ciclo, garantia de {GUARANTEE_DAYS} dias.</p>
      <label htmlFor="email">E-mail para acessar sua área</label>
      <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      <label htmlFor="cpf">CPF (para a cobrança)</label>
      <input id="cpf" inputMode="numeric" value={cpf} onChange={(e) => setCpf(e.target.value)} />
      <div className="choices" role="group" aria-label="Forma de pagamento">
        <button className="choice" aria-pressed={method === "PIX"} onClick={() => setMethod("PIX")}>
          Pix Automático — autoriza uma vez, renova sozinho
        </button>
        <button className="choice" aria-pressed={method === "CARD"} onClick={() => setMethod("CARD")}>
          Cartão de crédito — página segura do Asaas
        </button>
      </div>
      {checkoutError && <div className="error" role="alert">{checkoutError}</div>}
      <button className="btn" disabled={busy || !email.includes("@")} onClick={submitCheckout}>
        {busy ? "Preparando pagamento…" : `Pagar ${money(PLANS[planId].firstPrice)} e começar`}
      </button>
      <p className="small muted">Cancelamento dentro da área da assinante, sem precisar falar com ninguém.</p>
    </section>
  );
}
