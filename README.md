# Glow em Dia — app e checkout

Scaffold de implementação do checkout aprovado em
`~/workspace/proactivity/glow-checkout-20261220/CHECKOUT-ASAAS.md`, com a
definição do produto em `~/workspace/phemeres-research/PRODUTO.md`.
Next.js (App Router) + TypeScript. Nenhuma chave real existe neste código.

Produto em uma frase: consultora de pele digital por assinatura — scan
gratuito pelo celular, idade aparente e prioridades por região, e ritual
curto personalizado com acompanhamento no WhatsApp. Este scaffold entrega o
backend do checkout e da assinatura, o funil completo (landing,
identificação, scan no aparelho, quiz, resultado, planos, checkout) e a
área da assinante. Fase 2 feita sem API real: nenhuma chave, deploy,
repositório ou cobrança foi criada.

## Planos (aprovados)

| Plano | Primeiro período | Renovação |
|---|---|---|
| Mensal | R$ 27,90 | R$ 47,90/mês |
| Trimestral | R$ 57,90 | R$ 97,90 a cada 3 meses |
| Anual | R$ 97,90 | R$ 167,90/ano |

Garantia de 30 dias, cancelamento fácil, sem fidelidade.

## Como o dinheiro anda

- **Pix:** cliente no Asaas + autorização de Pix Automático em modo
  `MANUAL` com `immediateQrCode` no valor promocional. O primeiro QR cobra
  o período inicial e registra o consentimento no banco da pagadora. As
  renovações pelo valor cheio são criadas pela rotina diária
  (`src/lib/services/renewal.ts`) entre 2 e 10 dias úteis antes do
  vencimento, idempotente por ciclo. Sem desconto em assinatura, porque
  desconto derruba a oferta de Pix Automático.
- **Cartão:** checkout hospedado recorrente do Asaas
  (`chargeTypes: RECURRENT`). Dados do cartão nunca passam pelo nosso
  servidor.
- **Acesso:** só webhook confirmado libera. Cada evento é gravado pelo ID
  único antes de processar, então reentrega não duplica acesso nem
  cobrança. Correlação por `externalReference` (usuária no cliente,
  assinatura em autorização/checkout/cobrança).
- **Cancelamento:** botão na área da assinante. Pix cancela a autorização;
  cartão remove a assinatura. Acesso até o fim do período já pago.
  Reembolso na garantia encerra o acesso.

## Rotas

- `POST /api/checkout/pix` — cria checkout Pix, devolve QR Code.
- `POST /api/checkout/card` — cria checkout de cartão hospedado, devolve URL.
- `POST /api/webhooks/asaas` — webhooks com verificação de token e
  idempotência por ID de evento.
- `POST /api/subscription/cancel` — cancelamento pela assinante.
- `POST /api/cron/renewals` — rotina diária de renovação Pix, protegida por
  `CRON_SECRET` no header `x-cron-secret`.

Modelo de dados em `db/schema.sql` (usuária, assinatura, cobranças com
unicidade por ciclo, eventos de webhook, scans, checklist do ritual e
tokens de link mágico só com hash). Os serviços falam com a interface
`Store`: `PostgresStore` real (driver `pg`) quando `DATABASE_URL` existe,
memória caso contrário. Testes de integração Postgres são pulados com
aviso claro sem `DATABASE_URL`.

Páginas: `/` funil completo com foto só no navegador (heurísticas em
`src/lib/scan.ts`, 7 leituras, mapa por região, 3 prioridades, quiz de 16
perguntas, planos e checkout Pix/cartão chamando as rotas acima, com erro
claro quando `ASAAS_API_KEY` não está configurada); `/assinante` ritual
manhã/noite marcável, fase dos 90 dias, próximo re-scan, evolução das
notas e cancelamento; `/entrar` link mágico desenhado (hash, expiração de
15 min, uso único) sem envio real de e-mail; callbacks do checkout em
`/assinatura/sucesso|cancelado|expirado`.

## Variáveis de ambiente (só nomes)

Copie `.env.example` para `.env.local` e preencha no servidor. Nunca
commite valores, nunca mande chave por chat ou print.

- `ASAAS_ENV` — `sandbox` ou `production`.
- `ASAAS_API_KEY` — chave do mesmo ambiente; colada pelo Daniel direto no
  painel de hospedagem, na hora de configurar o servidor.
- `ASAAS_WEBHOOK_TOKEN` — segredo próprio do webhook, gerado por nós e
  configurado no painel do Asaas. Nunca é a chave de API.
- `CRON_SECRET` — segredo da rotina diária de renovação.
- `DATABASE_URL` — Postgres de produção.
- `APP_BASE_URL` — URL pública do app, para callbacks do checkout.

## Ordem de ativação

1. Daniel cria o repositório GitHub e o projeto de hospedagem (etapa que só
   ele faz) e sobe este código.
2. **Sandbox primeiro:** conta sandbox do Asaas, `ASAAS_ENV=sandbox`, chave
   de sandbox na variável de ambiente, webhook apontando para
   `/api/webhooks/asaas` com o token configurado.
3. Testar no sandbox, nesta ordem: primeiro pagamento Pix com autorização,
   renovação criada pela rotina diária, recusa de autorização, cartão
   aprovado e recusado, cancelamento nos dois meios, reembolso dentro da
   garantia e reentrega de webhook sem duplicar nada. Resolver todos os
   TODOs abaixo com o que o sandbox mostrar.
4. Plugar Postgres de produção (`DATABASE_URL` + aplicar `db/schema.sql`);
   o `PostgresStore` já está implementado e testado por integração pulável.
5. Plugar provedor de e-mail do link mágico e sessão autenticada.
6. Antes de produção: desabilitar na conta do MEI as chaves excedentes e
   qualquer chave já exposta em print ou conversa; gerar a chave definitiva
   só na configuração do servidor, colada direto na variável de ambiente.
7. Produção: `ASAAS_ENV=production`, chave de produção, cobrança real de
   teste feita pelo próprio Daniel e estornada em seguida.
8. Campanha só depois, montada pausada, com orçamento aprovado pelo Daniel,
   após checkout, pixel e entrega testados no caminho real da compradora.

## TODOs resolvidos pela documentação pública (2026-12-21)

- Autorização Pix exige `frequency`, `contractId` (≤35), `startDate`,
  `customerId`, `immediateQrCode` e `description` (≤35); o valor do
  primeiro pagamento vai em `immediateQrCode.originalValue`, sem `value`
  fixo na autorização manual. QR copia-e-cola e imagem vêm em `payload` e
  `encodedImage` na raiz da resposta.
  https://docs.asaas.com/reference/criar-uma-autorizacao-pix-automatico
- Cancelamento da autorização é `DELETE /v3/pix/automatic/authorizations/{id}`.
  https://docs.asaas.com/reference/cancelar-uma-autorizacao-pix-automatico
- Eventos `PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED|ACTIVATED|REFUSED|
  CANCELLED|EXPIRED` e `..._PAYMENT_INSTRUCTION_*`, com objeto
  `authorization` no payload.
  https://docs.asaas.com/docs/eventos-para-pix-autom%C3%A1tico
- Token do webhook chega no header `asaas-access-token`.
  https://docs.asaas.com/docs/eventos-para-checkout
- Checkout hospedado: `chargeTypes`/`billingTypes` são arrays,
  `subscription` com `cycle` e `nextDueDate`, `callback` com
  success/cancel/expired, cliente existente em `customer`, criação retorna
  `link` (fallback: montar `checkoutSession/show?id=`).
  https://docs.asaas.com/docs/checkout-com-assinatura-recorrente

## TODOs que só o sandbox prova

- Valores de `frequency` para trimestral/anual (`QUARTERLY`, `ANNUALLY` ou
  `YEARLY`) e `expirationSeconds` do QR inicial.
- Se o checkout hospedado aceita primeiro ciclo promocional com renovação
  maior via `items` + `subscription.value`; se não, caminho de reserva do
  desenho (assinatura via API + `PUT /subscriptions/{id}` + tokenização
  client-side).
- `billingType` da cobrança de renovação manual e propagação de
  `externalReference` nos webhooks de pagamento.
- Feriados nacionais/bancários na janela de dias úteis.
- Provedor de e-mail transacional do link mágico + cookie de sessão, e
  autenticação conferindo a dona da assinatura no cancelamento/área.
- Calibração das heurísticas do scan em fotos reais variadas.

## O que resta dependendo de fora do código

1. Daniel criar repositório GitHub e projeto Vercel e subir este código.
2. Conta sandbox do Asaas + chave de sandbox na variável de ambiente para
   fechar os TODOs acima com testes reais de sandbox.
3. Postgres de produção (`DATABASE_URL` + aplicar `db/schema.sql`).
4. Antes de produção: desabilitar chaves excedentes/expostas no MEI e
   gerar a chave definitiva só na variável de ambiente do servidor.
5. Campanha só depois, pausada e com orçamento aprovado.

## Desenvolvimento

```bash
npm install
npm test        # testes unitários com mocks do Asaas, sem rede
npm run typecheck
npm run dev
```
