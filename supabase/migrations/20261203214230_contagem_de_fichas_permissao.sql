-- Correção: jogador sem conta (profile_id nulo) fazia a checagem de permissão dar nulo e passar.
create or replace function public.report_chips(p_game_player_id uuid, p_chips integer, p_by_color jsonb default null)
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

  if not coalesce(
    (v_profile is not null and v_profile = (select auth.uid()))
    or v_game.host_id = (select auth.uid())
    or private.is_dealer_of(p_game_player_id),
    false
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
