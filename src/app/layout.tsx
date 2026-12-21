import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Glow em Dia",
  description:
    "Descubra quantos anos a sua pele aparenta e receba um ritual curto e personalizado.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        <div className="wrap">
          <header className="brand">
            <strong>Glow em Dia</strong>
            <nav>
              <a href="/assinante">Área da assinante</a>
            </nav>
          </header>
          <main>{children}</main>
          <footer className="small muted">
            <p>Estimativa cosmética feita no seu aparelho. Não diagnostica, não
              trata doença e não substitui avaliação dermatológica.</p>
          </footer>
        </div>
      </body>
    </html>
  );
}
