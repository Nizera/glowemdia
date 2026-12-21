export default function Page() {
  return (
    <section>
      <h2>Checkout expirado</h2>
      <p className="muted">O link de pagamento venceu. Volte aos planos para gerar outro.</p>
      <a className="btn" href="/assinante">Ir para a área da assinante</a>
    </section>
  );
}
