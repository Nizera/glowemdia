-- Glow em Dia: modelo de dados mínimo do checkout/assinatura (Postgres).
-- externalReference amarra os IDs do Asaas aos IDs internos:
--   cliente Asaas.externalReference      = users.id
--   autorização/checkout/cobrança        = subscriptions.id (external_reference)
-- Aplique com a ferramenta de migração escolhida na hospedagem.

create table users (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  email         text not null unique,
  cpf_cnpj      text,
  mobile_phone  text,
  asaas_customer_id text unique,
  created_at    timestamptz not null default now()
);

create type subscription_method as enum ('PIX', 'CARD');
create type subscription_status as enum (
  'PENDING_PAYMENT', -- aguardando o primeiro pagamento
  'ACTIVE',          -- ativa até current_period_end
  'PAST_DUE',        -- em atraso, dentro da tolerância da régua
  'CANCELLED',       -- cancelada, acesso até o fim do período pago
  'REFUNDED'         -- reembolsada na garantia de 30 dias, acesso encerrado
);

create table subscriptions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references users (id),
  plan_id         text not null check (plan_id in ('mensal', 'trimestral', 'anual')),
  method          subscription_method not null,
  status          subscription_status not null default 'PENDING_PAYMENT',
  -- Valor que vai para o Asaas como externalReference desta assinatura.
  external_reference text not null unique,
  asaas_customer_id text,
  asaas_subscription_id text unique,      -- cartão (checkout hospedado)
  pix_authorization_id text unique,       -- Pix Automático manual
  pix_authorization_status text,          -- ex.: ACTIVE, REFUSED, CANCELLED
  current_period_end date,                -- acesso válido até esta data
  cancelled_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table charges (
  id              uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references subscriptions (id),
  -- Chave do ciclo: 'initial' ou a data de vencimento da renovação.
  -- A unicidade abaixo é a trava de idempotência da rotina de renovação.
  cycle_key       text not null,
  asaas_payment_id text unique,
  amount          numeric(10, 2) not null,
  due_date        date not null,
  status          text not null default 'PENDING',
  created_at      timestamptz not null default now(),
  unique (subscription_id, cycle_key)
);

-- Todo webhook é gravado pelo ID único do evento ANTES de processar.
-- Reentrega do Asaas bate na primary key e não duplica acesso nem cobrança.
create table webhook_events (
  id            text primary key, -- ID do evento no Asaas
  type          text not null,
  payload       jsonb not null,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz
);

create index subscriptions_renewal_idx
  on subscriptions (method, status, current_period_end);

create table scan_results (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users (id),
  apparent_age  int not null,
  scores        jsonb not null,
  priorities    text[] not null default '{}',
  created_at    timestamptz not null default now()
);

create table ritual_checks (
  user_id   uuid not null references users (id),
  date      date not null,
  step_key  text not null,
  done      boolean not null default false,
  primary key (user_id, date, step_key)
);

-- Link mágico: só o hash do token é guardado, nunca o token em claro.
create table magic_link_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users (id),
  email       text not null,
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
