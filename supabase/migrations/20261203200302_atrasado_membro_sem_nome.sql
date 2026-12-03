-- Atrasado: também quem entrou no grupo pelo convite e ainda não tem nome na lista (p_profile_id).
-- O app cria o nome dele (o nome da conta), já ligado à conta, e põe no torneio.
drop function public.add_late_player(uuid, uuid, text);

create function public.add_late_player(
  p_game_id uuid,
  p_player_id uuid default null,
  p_name text default null,
  p_profile_id uuid default null
)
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

  if v_player is null and p_profile_id is not null then
    if not exists (select 1 from public.group_members where group_id = v_game.group_id and user_id = p_profile_id) then
      raise exception 'Essa conta não é do grupo' using errcode = 'check_violation';
    end if;
    select id into v_player from public.players where group_id = v_game.group_id and profile_id = p_profile_id;
    if v_player is null then
      insert into public.players (group_id, name, profile_id)
      select v_game.group_id, left(p.display_name, 60), p.id from public.profiles p where p.id = p_profile_id
      returning id into v_player;
    else
      update public.players set active = true where id = v_player;
    end if;
  elsif v_player is null then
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
revoke execute on function public.add_late_player(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.add_late_player(uuid, uuid, text, uuid) to authenticated;
