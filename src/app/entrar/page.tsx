"use client";

import { useState } from "react";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  async function submit() {
    const response = await fetch("/api/auth/magic-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await response.json().catch(() => ({}));
    setMessage(
      response.ok
        ? "Se este e-mail tiver assinatura, o link de acesso foi enviado."
        : data.reason ?? data.error ?? "Não consegui enviar agora.",
    );
  }
  return (
    <section>
      <h2>Entrar na sua área</h2>
      <p className="muted">Sem senha: enviamos um link de acesso para o seu e-mail.</p>
      <label htmlFor="email">E-mail da assinatura</label>
      <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      {message && <div className="ok" role="status">{message}</div>}
      <button className="btn" disabled={!email.includes("@")} onClick={submit}>
        Receber link de acesso
      </button>
    </section>
  );
}
