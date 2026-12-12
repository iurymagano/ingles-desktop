-- Limite de tentativas erradas no login (código de 6 dígitos em /entrar e renovação de sessão em /renovar).
-- A chave é um HMAC do e-mail ou do IP (nunca o valor puro), com prefixo do tipo de limite.
-- Janela fixa: a primeira falha abre a janela; ao chegar ao máximo dentro dela, a chave fica bloqueada por um tempo.
-- A linha some quando a pessoa acerta, ou é limpa na próxima falha depois de passada a janela.

create table public.falhas_login (
  chave text primary key,
  falhas integer not null,
  janela_desde timestamptz not null,
  bloqueado_ate timestamptz
);
create index falhas_login_desde_idx on public.falhas_login (janela_desde);

alter table public.falhas_login enable row level security;
revoke all on public.falhas_login from anon, authenticated;

-- Segundos que faltam para a chave sair do bloqueio; 0 = livre.
create function public.espera_login(p_chave text, p_agora timestamptz)
returns integer
language sql
stable
as $$
  select coalesce(
    (select greatest(0, ceil(extract(epoch from (bloqueado_ate - p_agora)))::integer)
       from public.falhas_login where chave = p_chave),
    0
  );
$$;

-- Conta uma falha. Ao chegar a p_max dentro da janela de p_janela_s segundos, bloqueia por p_bloqueio_s.
-- Devolve os segundos de bloqueio (0 = ainda livre). Já bloqueada: não conta e devolve o que falta.
create function public.registrar_falha_login(
  p_chave text,
  p_agora timestamptz,
  p_max integer,
  p_janela_s integer,
  p_bloqueio_s integer
)
returns integer
language plpgsql
as $$
declare
  v_linha public.falhas_login;
  v_falhas integer;
  v_desde timestamptz;
begin
  delete from public.falhas_login
   where janela_desde < p_agora - interval '1 hour'
     and (bloqueado_ate is null or bloqueado_ate < p_agora);

  perform pg_advisory_xact_lock(hashtextextended(p_chave, 0));
  select * into v_linha from public.falhas_login where chave = p_chave;

  if found and v_linha.bloqueado_ate is not null and v_linha.bloqueado_ate > p_agora then
    return greatest(1, ceil(extract(epoch from (v_linha.bloqueado_ate - p_agora)))::integer);
  end if;

  if not found
     or v_linha.bloqueado_ate is not null
     or v_linha.janela_desde <= p_agora - make_interval(secs => p_janela_s) then
    v_falhas := 1;
    v_desde := p_agora;
  else
    v_falhas := v_linha.falhas + 1;
    v_desde := v_linha.janela_desde;
  end if;

  if v_falhas >= p_max then
    insert into public.falhas_login (chave, falhas, janela_desde, bloqueado_ate)
    values (p_chave, v_falhas, v_desde, p_agora + make_interval(secs => p_bloqueio_s))
    on conflict (chave) do update
      set falhas = excluded.falhas, janela_desde = excluded.janela_desde, bloqueado_ate = excluded.bloqueado_ate;
    return p_bloqueio_s;
  end if;

  insert into public.falhas_login (chave, falhas, janela_desde, bloqueado_ate)
  values (p_chave, v_falhas, v_desde, null)
  on conflict (chave) do update
    set falhas = excluded.falhas, janela_desde = excluded.janela_desde, bloqueado_ate = null;
  return 0;
end;
$$;

-- A pessoa acertou: esquece as falhas.
create function public.limpar_falhas_login(p_chave text)
returns void
language sql
as $$
  delete from public.falhas_login where chave = p_chave;
$$;

-- Só o servidor (service_role) chama estas funções.
revoke execute on function
  public.espera_login(text, timestamptz),
  public.registrar_falha_login(text, timestamptz, integer, integer, integer),
  public.limpar_falhas_login(text)
  from public, anon, authenticated;
grant execute on function
  public.espera_login(text, timestamptz),
  public.registrar_falha_login(text, timestamptz, integer, integer, integer),
  public.limpar_falhas_login(text)
  to service_role;
