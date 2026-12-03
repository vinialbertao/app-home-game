-- Torneio 5c+: contagem de fichas e ranking. Cada jogador conta as próprias fichas de tempos em tempos
-- (a cada X níveis, settings.chipCount); o host e o dealer da mesa dele podem lançar por ele.

-- Rodada de contagem aberta agora (0 = nenhuma) e quando começou. O celular do host grava, como a troca de nível.
alter table public.games
  add column chip_round smallint not null default 0,
  add column chip_round_started_at timestamptz;

-- Última contagem de cada jogador.
create table public.chip_stacks (
  game_player_id uuid primary key,
  game_id uuid not null references public.games (id) on delete cascade,
  chips integer not null check (chips >= 0 and chips <= 100000000),
  -- Contagem por cor (opcional): [{"color": "Branca", "value": 25, "count": 8}, ...]
  by_color jsonb,
  counted_at timestamptz not null default now(),
  counted_by uuid references public.profiles (id) on delete set null,
  foreign key (game_player_id, game_id) references public.game_players (id, game_id) on delete cascade
);
create index chip_stacks_game_idx on public.chip_stacks (game_id);
create index chip_stacks_player_idx on public.chip_stacks (game_player_id, game_id);
create index chip_stacks_counted_by_idx on public.chip_stacks (counted_by);

alter table public.chip_stacks enable row level security;
-- Todo mundo do grupo vê; ninguém grava direto (só por report_chips).
create policy chip_stacks_select on public.chip_stacks
  for select to authenticated
  using ((select private.is_game_member(game_id)));

-- Lança a contagem de um jogador: ele mesmo, o dealer da mesa dele ou o host. Só com o torneio em andamento,
-- a contagem ligada e o jogador ainda no torneio.
create function public.report_chips(p_game_player_id uuid, p_chips integer, p_by_color jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games;
  v_profile uuid;
begin
  select g.* into v_game
  from public.games g join public.game_players gp on gp.game_id = g.id
  where gp.id = p_game_player_id;
  if v_game.id is null then
    raise exception 'Jogador não encontrado' using errcode = 'no_data_found';
  end if;
  select pl.profile_id into v_profile
  from public.game_players gp join public.players pl on pl.id = gp.player_id
  where gp.id = p_game_player_id;

  if not (
    v_profile = (select auth.uid())
    or v_game.host_id = (select auth.uid())
    or private.is_dealer_of(p_game_player_id)
  ) then
    raise exception 'Só o próprio jogador, o dealer da mesa dele ou o host' using errcode = 'insufficient_privilege';
  end if;
  if v_game.type <> 'tournament' or v_game.status <> 'live'
     or not coalesce((v_game.settings->'chipCount'->>'enabled')::boolean, false) then
    raise exception 'Contagem de fichas desligada' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.eliminations where game_player_id = p_game_player_id) then
    raise exception 'Esse jogador já caiu' using errcode = 'check_violation';
  end if;
  if p_chips is null or p_chips < 0 or p_chips > 100000000 then
    raise exception 'Quantidade de fichas inválida' using errcode = 'check_violation';
  end if;
  if p_by_color is not null and jsonb_typeof(p_by_color) <> 'array' then
    raise exception 'Contagem por cor inválida' using errcode = 'check_violation';
  end if;

  insert into public.chip_stacks (game_player_id, game_id, chips, by_color, counted_at, counted_by)
  values (p_game_player_id, v_game.id, p_chips, p_by_color, now(), (select auth.uid()))
  on conflict (game_player_id) do update set
    chips = excluded.chips,
    by_color = excluded.by_color,
    counted_at = excluded.counted_at,
    counted_by = excluded.counted_by;
end;
$$;
revoke execute on function public.report_chips(uuid, integer, jsonb) from public, anon;
grant execute on function public.report_chips(uuid, integer, jsonb) to authenticated;
