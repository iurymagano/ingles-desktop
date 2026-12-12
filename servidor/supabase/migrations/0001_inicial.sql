-- Inglês Desktop: banco do servidor.
--
-- O que fica guardado (e só isto): e-mail, plano/assinatura e contadores de uso.
-- O texto que a pessoa manda ao tutor NÃO é guardado em lugar nenhum.
--
-- Todas as tabelas têm RLS ligado e nenhuma política: o app nunca fala com o banco, só o servidor,
-- com a chave service_role (que ignora RLS). A chave anon não enxerga nada.

-- ---------- Contas ----------

create table public.contas (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  stripe_customer_id text unique,
  criada_em timestamptz not null default now()
);

-- ---------- Assinaturas (uma linha por assinatura da Stripe) ----------

create table public.assinaturas (
  id text primary key, -- id da assinatura na Stripe (sub_...)
  conta_id uuid not null references public.contas (id) on delete cascade,
  plano text not null check (plano in ('pro', 'fluente')),
  ciclo text not null check (ciclo in ('mensal', 'anual')),
  status text not null check (status in ('ativa', 'pendente', 'cancelada', 'atrasada')),
  ate_em timestamptz,
  -- Primeira falha de pagamento da fase de atraso; a carência de 7 dias conta daqui. Null se não está atrasada.
  atrasada_desde timestamptz,
  atualizada_em timestamptz not null default now()
);
create index assinaturas_conta_idx on public.assinaturas (conta_id);

-- ---------- Uso (um contador por conta e dia; o do mês é a soma dos dias) ----------

create table public.uso_diario (
  conta_id uuid not null references public.contas (id) on delete cascade,
  dia date not null, -- dia civil em America/Sao_Paulo, calculado pelo servidor
  pedidos integer not null default 0 check (pedidos >= 0),
  primary key (conta_id, dia)
);

-- ---------- Limite de pedidos de código de login ----------
-- A chave é um HMAC do e-mail ou do IP (nunca o valor puro). As linhas vivem no máximo 1 hora.

create table public.tentativas_codigo (
  id bigint generated always as identity primary key,
  chave text not null,
  criada_em timestamptz not null
);
create index tentativas_codigo_chave_idx on public.tentativas_codigo (chave, criada_em desc);
create index tentativas_codigo_criada_idx on public.tentativas_codigo (criada_em);

-- ---------- Eventos de pagamento já recebidos (idempotência do webhook) ----------

create table public.eventos_pagamento (
  id text primary key, -- evt_... da Stripe
  recebido_em timestamptz not null default now()
);

-- ---------- Segurança ----------

alter table public.contas enable row level security;
alter table public.assinaturas enable row level security;
alter table public.uso_diario enable row level security;
alter table public.tentativas_codigo enable row level security;
alter table public.eventos_pagamento enable row level security;

revoke all on public.contas, public.assinaturas, public.uso_diario, public.tentativas_codigo, public.eventos_pagamento
  from anon, authenticated;

-- ---------- Funções atômicas (chamadas pelo servidor via RPC) ----------

-- Conta um pedido, respeitando os limites, sem brecha entre dois pedidos simultâneos:
-- a linha da conta fica travada durante a conferência e a soma.
create function public.registrar_pedido(
  p_conta uuid,
  p_dia date,
  p_limite_dia integer,
  p_limite_mes integer
)
returns table (permitido boolean, bloqueio text, hoje integer, mes integer)
language plpgsql
as $$
declare
  v_hoje integer;
  v_mes integer;
begin
  perform 1 from public.contas where id = p_conta for update;
  if not found then
    raise exception 'conta_inexistente' using errcode = 'P0002';
  end if;

  select
    coalesce(sum(pedidos) filter (where dia = p_dia), 0)::integer,
    coalesce(sum(pedidos), 0)::integer
  into v_hoje, v_mes
  from public.uso_diario
  where conta_id = p_conta
    and dia >= date_trunc('month', p_dia)::date
    and dia < (date_trunc('month', p_dia) + interval '1 month')::date;

  if p_limite_dia is not null and v_hoje >= p_limite_dia then
    return query select false, 'dia'::text, v_hoje, v_mes;
    return;
  end if;
  if p_limite_mes is not null and v_mes >= p_limite_mes then
    return query select false, 'mes'::text, v_hoje, v_mes;
    return;
  end if;

  insert into public.uso_diario (conta_id, dia, pedidos)
  values (p_conta, p_dia, 1)
  on conflict (conta_id, dia) do update set pedidos = public.uso_diario.pedidos + 1;

  return query select true, null::text, v_hoje + 1, v_mes + 1;
end;
$$;

-- Desfaz a contagem de um pedido que falhou por erro da IA.
create function public.devolver_pedido(p_conta uuid, p_dia date)
returns void
language sql
as $$
  update public.uso_diario
     set pedidos = pedidos - 1
   where conta_id = p_conta and dia = p_dia and pedidos > 0;
$$;

create function public.ler_uso(p_conta uuid, p_dia date)
returns table (hoje integer, mes integer)
language sql
stable
as $$
  select
    coalesce(sum(pedidos) filter (where dia = p_dia), 0)::integer,
    coalesce(sum(pedidos), 0)::integer
  from public.uso_diario
  where conta_id = p_conta
    and dia >= date_trunc('month', p_dia)::date
    and dia < (date_trunc('month', p_dia) + interval '1 month')::date;
$$;

-- Conta um pedido de código contra todas as chaves (e-mail e IP) de uma vez. Se qualquer uma passou
-- do limite (por minuto ou por hora), nada é contado e a resposta diz quanto esperar.
create function public.registrar_codigo(
  p_chaves text[],
  p_agora timestamptz,
  p_por_minuto integer,
  p_por_hora integer
)
returns table (permitido boolean, motivo text, espera integer)
language plpgsql
as $$
declare
  v_chave text;
  v_n integer;
  v_ref timestamptz;
begin
  delete from public.tentativas_codigo where criada_em < p_agora - interval '1 hour';

  -- Trava por chave, em ordem fixa, para dois pedidos simultâneos não passarem juntos.
  for v_chave in select distinct c from unnest(p_chaves) as c order by c loop
    perform pg_advisory_xact_lock(hashtextextended(v_chave, 0));
  end loop;

  for v_chave in select distinct c from unnest(p_chaves) as c order by c loop
    select count(*) into v_n from public.tentativas_codigo
     where chave = v_chave and criada_em > p_agora - interval '1 minute';
    if v_n >= p_por_minuto then
      -- A tentativa cuja saída da janela libera uma vaga é a de posição p_por_minuto, da mais nova para a mais antiga.
      select criada_em into v_ref from public.tentativas_codigo
       where chave = v_chave and criada_em > p_agora - interval '1 minute'
       order by criada_em desc offset p_por_minuto - 1 limit 1;
      return query select false, 'minuto'::text,
        greatest(1, ceil(extract(epoch from (v_ref + interval '1 minute' - p_agora)))::integer);
      return;
    end if;

    select count(*) into v_n from public.tentativas_codigo
     where chave = v_chave and criada_em > p_agora - interval '1 hour';
    if v_n >= p_por_hora then
      select criada_em into v_ref from public.tentativas_codigo
       where chave = v_chave and criada_em > p_agora - interval '1 hour'
       order by criada_em desc offset p_por_hora - 1 limit 1;
      return query select false, 'hora'::text,
        greatest(1, ceil(extract(epoch from (v_ref + interval '1 hour' - p_agora)))::integer);
      return;
    end if;
  end loop;

  insert into public.tentativas_codigo (chave, criada_em)
  select distinct c, p_agora from unnest(p_chaves) as c;

  return query select true, null::text, 0;
end;
$$;

-- true se o evento é novo; false se já foi recebido. Apaga os com mais de 30 dias (a Stripe só reenvia por alguns dias).
create function public.registrar_evento(p_id text)
returns boolean
language plpgsql
as $$
declare
  v_linhas integer;
begin
  delete from public.eventos_pagamento where recebido_em < now() - interval '30 days';
  insert into public.eventos_pagamento (id) values (p_id) on conflict (id) do nothing;
  get diagnostics v_linhas = row_count;
  return v_linhas = 1;
end;
$$;

-- Só o servidor (service_role) chama estas funções.
revoke execute on function
  public.registrar_pedido(uuid, date, integer, integer),
  public.devolver_pedido(uuid, date),
  public.ler_uso(uuid, date),
  public.registrar_codigo(text[], timestamptz, integer, integer),
  public.registrar_evento(text)
  from public, anon, authenticated;
grant execute on function
  public.registrar_pedido(uuid, date, integer, integer),
  public.devolver_pedido(uuid, date),
  public.ler_uso(uuid, date),
  public.registrar_codigo(text[], timestamptz, integer, integer),
  public.registrar_evento(text)
  to service_role;
