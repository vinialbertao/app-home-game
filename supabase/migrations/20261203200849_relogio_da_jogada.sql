-- Torneio 5c-2: relógio da jogada (shot clock) de cada mesa, com time bank, em tempo real.

alter table public.game_players add column time_banks_used smallint not null default 0;

-- Um relógio por mesa. acting = quem está com a vez (null = parado). street: antes ou depois do flop.
create table public.shot_clocks (
  table_id uuid primary key references public.tables (id) on delete cascade,
  game_id uuid not null references public.games (id) on delete cascade,
  game_player_id uuid,
  street text not null default 'preflop' check (street in ('preflop', 'postflop')),
  started_at timestamptz,
  base_seconds smallint not null default 0,
  extra_seconds smallint not null default 0,
  updated_at timestamptz not null default now(),
  foreign key (game_player_id, game_id) references public.game_players (id, game_id) on delete set null (game_player_id)
);
create index shot_clocks_game_idx on public.shot_clocks (game_id);
create index shot_clocks_player_idx on public.shot_clocks (game_player_id, game_id);

alter table public.shot_clocks enable row level security;
-- Todo mundo do grupo vê; ninguém grava direto (só pelas funções abaixo).
create policy shot_clocks_select on public.shot_clocks
  for select to authenticated
  using ((select private.is_game_member(game_id)));

-- Tempo real: os celulares recebem as mudanças na hora.
alter publication supabase_realtime add table public.shot_clocks;

-- Quem chama é o host do jogo ou o dealer desta mesa?
create function private.controls_table(p_table_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tables t
    join public.games g on g.id = t.game_id
    left join public.game_players dgp on dgp.id = t.dealer_game_player_id
    left join public.players dp on dp.id = dgp.player_id
    where t.id = p_table_id
      and (g.host_id = (select auth.uid()) or dp.profile_id = (select auth.uid()))
  );
$$;
revoke execute on function private.controls_table(uuid) from public, anon;
grant execute on function private.controls_table(uuid) to authenticated;

-- Hora do servidor, para os celulares acertarem o relógio entre si.
create function public.server_time()
returns timestamptz
language sql
stable
set search_path = ''
as $$ select now(); $$;
revoke execute on function public.server_time() from public, anon;
grant execute on function public.server_time() to authenticated;

-- Dealer/host: liga o relógio para um jogador desta mesa (a vez dele). Se p_street vier, troca antes/depois do flop.
-- p_game_player_id null = para o relógio (Nova mão, Saiu o flop ou Parar).
create function public.shot_clock_set(p_table_id uuid, p_game_player_id uuid, p_street text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table public.tables;
  v_game public.games;
  v_street text;
begin
  select * into v_table from public.tables where id = p_table_id;
  if v_table.id is null or not private.controls_table(p_table_id) then
    raise exception 'Só o host ou o dealer da mesa' using errcode = 'insufficient_privilege';
  end if;
  select * into v_game from public.games where id = v_table.game_id;
  if v_game.status <> 'live' or not coalesce((v_game.settings->'shotClock'->>'enabled')::boolean, false) then
    raise exception 'Relógio da jogada desligado' using errcode = 'check_violation';
  end if;
  if p_street is not null and p_street not in ('preflop', 'postflop') then
    raise exception 'Rua inválida' using errcode = 'check_violation';
  end if;
  if p_game_player_id is not null and not exists (
    select 1 from public.seats where table_id = p_table_id and game_player_id = p_game_player_id
  ) then
    raise exception 'Esse jogador não está nesta mesa' using errcode = 'check_violation';
  end if;

  insert into public.shot_clocks (table_id, game_id) values (p_table_id, v_table.game_id)
  on conflict (table_id) do nothing;

  select coalesce(p_street, street) into v_street from public.shot_clocks where table_id = p_table_id;

  update public.shot_clocks set
    street = v_street,
    game_player_id = p_game_player_id,
    started_at = case when p_game_player_id is null then null else now() end,
    base_seconds = case when v_street = 'preflop'
      then coalesce((v_game.settings->'shotClock'->>'preflopSeconds')::smallint, 20)
      else coalesce((v_game.settings->'shotClock'->>'postflopSeconds')::smallint, 30) end,
    extra_seconds = 0,
    updated_at = now()
  where table_id = p_table_id;
end;
$$;
revoke execute on function public.shot_clock_set(uuid, uuid, text) from public, anon;
grant execute on function public.shot_clock_set(uuid, uuid, text) to authenticated;

-- Time bank: o próprio jogador (ou o host / dealer da mesa por ele), só com o relógio correndo para ele.
create function public.use_time_bank(p_game_player_id uuid)
returns smallint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clock public.shot_clocks;
  v_game public.games;
  v_used smallint;
  v_max smallint;
  v_seconds smallint;
begin
  select c.* into v_clock from public.shot_clocks c where c.game_player_id = p_game_player_id;
  if v_clock.table_id is null then
    raise exception 'Não é a sua vez' using errcode = 'check_violation';
  end if;
  if not (
    private.controls_table(v_clock.table_id)
    or exists (
      select 1 from public.game_players gp join public.players p on p.id = gp.player_id
      where gp.id = p_game_player_id and p.profile_id = (select auth.uid())
    )
  ) then
    raise exception 'Só o jogador, o dealer ou o host' using errcode = 'insufficient_privilege';
  end if;
  select * into v_game from public.games where id = v_clock.game_id;
  v_max := coalesce((v_game.settings->'shotClock'->>'timeBanks')::smallint, 6);
  v_seconds := coalesce((v_game.settings->'shotClock'->>'timeBankSeconds')::smallint, 30);
  select time_banks_used into v_used from public.game_players where id = p_game_player_id;
  if v_used >= v_max then
    raise exception 'Acabaram os time banks' using errcode = 'check_violation';
  end if;
  if now() > v_clock.started_at + make_interval(secs => v_clock.base_seconds + v_clock.extra_seconds) then
    raise exception 'O tempo já acabou' using errcode = 'check_violation';
  end if;

  update public.game_players set time_banks_used = time_banks_used + 1 where id = p_game_player_id;
  update public.shot_clocks set extra_seconds = extra_seconds + v_seconds, updated_at = now()
  where table_id = v_clock.table_id;
  return v_max - v_used - 1;
end;
$$;
revoke execute on function public.use_time_bank(uuid) from public, anon;
grant execute on function public.use_time_bank(uuid) to authenticated;
