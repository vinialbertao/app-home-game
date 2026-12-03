-- Correção de segurança: com host_id nulo (conta do host apagada), "host_id = auth.uid()" dava nulo e a
-- checagem "if not (...)" deixava passar. Agora nulo conta como "não".
create or replace function public.player_busted(p_game_player_id uuid, p_rebuy boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games;
  v_max integer;
  v_position smallint;
begin
  select g.* into v_game
  from public.games g join public.game_players gp on gp.game_id = g.id
  where gp.id = p_game_player_id;

  if v_game.id is null or v_game.type <> 'tournament' then
    raise exception 'Jogador não encontrado' using errcode = 'no_data_found';
  end if;
  if not coalesce(v_game.host_id = (select auth.uid()) or private.is_dealer_of(p_game_player_id), false) then
    raise exception 'Só o host ou o dealer da mesa' using errcode = 'insufficient_privilege';
  end if;
  if v_game.status <> 'live' then
    raise exception 'O torneio ainda não começou' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.eliminations where game_player_id = p_game_player_id) then
    raise exception 'Esse jogador já foi eliminado' using errcode = 'check_violation';
  end if;

  if p_rebuy then
    if not private.rebuy_open(v_game.id) then
      raise exception 'O período de rebuy acabou' using errcode = 'check_violation';
    end if;
    v_max := (v_game.settings->'rebuy'->>'maxPerPlayer')::integer;
    if v_max is not null and (
      select count(*) from public.buyins where game_player_id = p_game_player_id and kind = 'rebuy'
    ) >= v_max then
      raise exception 'Limite de rebuys atingido' using errcode = 'check_violation';
    end if;
    insert into public.buyins (game_id, game_player_id, kind, amount_cents, chips)
    values (v_game.id, p_game_player_id, 'rebuy',
            (v_game.settings->>'buyinCents')::bigint, (v_game.settings->>'startingStack')::integer);
    return jsonb_build_object('result', 'rebuy');
  end if;

  select count(*) into v_position
  from public.game_players gp
  where gp.game_id = v_game.id
    and not exists (select 1 from public.eliminations e where e.game_player_id = gp.id);
  if v_position <= 1 then
    raise exception 'Só sobrou o campeão' using errcode = 'check_violation';
  end if;

  delete from public.seats where game_player_id = p_game_player_id;
  insert into public.eliminations (game_id, game_player_id, position)
  values (v_game.id, p_game_player_id, v_position);
  return jsonb_build_object('result', 'eliminated', 'position', v_position);
end;
$$;

create or replace function public.register_addon(p_game_player_id uuid)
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
  if not coalesce(v_game.host_id = (select auth.uid()) or private.is_dealer_of(p_game_player_id), false) then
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
