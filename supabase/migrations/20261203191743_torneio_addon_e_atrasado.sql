-- Torneio 5c-1: add-on (só no intervalo do add-on, um por pessoa) e jogador atrasado (só com o rebuy aberto).

-- Posição do intervalo do add-on: o item logo depois do último nível de rebuy, se for intervalo.
create function private.addon_break_position(p_game_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  with g as (
    select structure_id, (settings->'rebuy'->>'untilLevel')::int as until_level,
           coalesce((settings->'addon'->>'enabled')::boolean, false) as addon
    from public.games where id = p_game_id
  ),
  numbered as (
    select l.position, row_number() over (order by l.position) as n
    from public.levels l, g
    where l.structure_id = g.structure_id and not l.is_break
  )
  select b.position::integer
  from g
  join numbered n on n.n = g.until_level
  join public.levels b on b.structure_id = g.structure_id and b.position = n.position + 1 and b.is_break
  where g.addon;
$$;
revoke execute on function private.addon_break_position(uuid) from public, anon;
grant execute on function private.addon_break_position(uuid) to authenticated;

-- Add-on: host ou dealer da mesa do jogador; torneio em andamento, no intervalo do add-on; um por pessoa.
create function public.register_addon(p_game_player_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games;
begin
  select g.* into v_game
  from public.games g join public.game_players gp on gp.game_id = g.id
  where gp.id = p_game_player_id;

  if v_game.id is null or v_game.type <> 'tournament' then
    raise exception 'Jogador não encontrado' using errcode = 'no_data_found';
  end if;
  if not (v_game.host_id = (select auth.uid()) or private.is_dealer_of(p_game_player_id)) then
    raise exception 'Só o host ou o dealer da mesa' using errcode = 'insufficient_privilege';
  end if;
  if v_game.status <> 'live' or v_game.current_level is distinct from private.addon_break_position(v_game.id) then
    raise exception 'Add-on só no intervalo do add-on' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.eliminations where game_player_id = p_game_player_id) then
    raise exception 'Esse jogador já foi eliminado' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.buyins where game_player_id = p_game_player_id and kind = 'addon') then
    raise exception 'Esse jogador já fez o add-on' using errcode = 'check_violation';
  end if;

  insert into public.buyins (game_id, game_player_id, kind, amount_cents, chips)
  values (v_game.id, p_game_player_id, 'addon',
          (v_game.settings->'addon'->>'cents')::bigint, (v_game.settings->'addon'->>'chips')::integer);
end;
$$;
revoke execute on function public.register_addon(uuid) from public, anon;
grant execute on function public.register_addon(uuid) to authenticated;

-- Atrasado: o host põe no torneio alguém da lista do grupo (p_player_id) ou um nome novo (p_name, que entra
-- na lista do grupo), com o buy-in normal. Devolve o id em game_players; o lugar vem depois com set_seating.
create function public.add_late_player(p_game_id uuid, p_player_id uuid default null, p_name text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games;
  v_player uuid := p_player_id;
  v_gp uuid;
begin
  select * into v_game from public.games where id = p_game_id;
  if v_game.id is null or v_game.host_id is distinct from (select auth.uid()) then
    raise exception 'Só o host adiciona jogadores' using errcode = 'insufficient_privilege';
  end if;
  if v_game.type <> 'tournament' or v_game.status not in ('setup', 'live') or not private.rebuy_open(p_game_id) then
    raise exception 'Não entra mais ninguém' using errcode = 'check_violation';
  end if;

  if v_player is null then
    if p_name is null or length(btrim(p_name)) < 1 or length(btrim(p_name)) > 60 then
      raise exception 'Nome inválido' using errcode = 'check_violation';
    end if;
    insert into public.players (group_id, name) values (v_game.group_id, btrim(p_name)) returning id into v_player;
  elsif not exists (select 1 from public.players where id = v_player and group_id = v_game.group_id) then
    raise exception 'Jogador não é deste grupo' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.game_players where game_id = p_game_id and player_id = v_player) then
    raise exception 'Esse jogador já está no torneio' using errcode = 'check_violation';
  end if;

  insert into public.game_players (game_id, player_id) values (p_game_id, v_player) returning id into v_gp;
  insert into public.buyins (game_id, game_player_id, kind, amount_cents, chips)
  values (p_game_id, v_gp, 'buyin', (v_game.settings->>'buyinCents')::bigint,
          (v_game.settings->>'startingStack')::integer);
  return v_gp;
end;
$$;
revoke execute on function public.add_late_player(uuid, uuid, text) from public, anon;
grant execute on function public.add_late_player(uuid, uuid, text) to authenticated;
