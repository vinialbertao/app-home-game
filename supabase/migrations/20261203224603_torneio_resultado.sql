-- Torneio 5d: resultado. O host encerra (campeão ou acordo na mesa final); o banco confere os prêmios e grava o
-- acerto via host: quem ficou negativo manda para o host, o host manda para quem ficou positivo.

alter table public.game_players add column prize_cents bigint not null default 0 check (prize_cents >= 0);

-- Jogador não mexe no próprio prêmio nem nos time banks (só o host e as funções do banco).
create or replace function private.game_players_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or private.is_game_host(old.game_id) then
    return new;
  end if;
  if (new.game_id, new.player_id, new.finish_position, new.created_at, new.prize_cents, new.time_banks_used)
     is distinct from
     (old.game_id, old.player_id, old.finish_position, old.created_at, old.prize_cents, old.time_banks_used) then
    raise exception 'Você só pode alterar a sua contagem' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Encerra o torneio. p_alive = quem ainda está no torneio, com posição e prêmio:
-- [{"game_player_id": "...", "position": 1, "prize_cents": 19000}, ...]
-- Sem acordo é só o campeão; com acordo, todos da mesa final. Quem já caiu fica com a posição da eliminação e o
-- prêmio das porcentagens (reais inteiros, para baixo). A soma tem que dar o total arrecadado.
create function public.finish_tournament(p_game_id uuid, p_alive jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games;
  v_pool bigint;
  v_alive_count integer;
  v_eliminated_prizes bigint;
  v_alive_prizes bigint;
  v_host_player uuid;
begin
  select * into v_game from public.games where id = p_game_id;
  if v_game.id is null or not coalesce(v_game.host_id = (select auth.uid()), false) then
    raise exception 'Só o host encerra o torneio' using errcode = 'insufficient_privilege';
  end if;
  if v_game.type <> 'tournament' or v_game.status <> 'live' then
    raise exception 'O torneio não está em andamento' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(p_alive) <> 'array' then
    raise exception 'Resultado inválido' using errcode = 'check_violation';
  end if;

  -- Quem ainda está no torneio: exatamente os que vieram, com posições 1..k sem repetir e prêmios >= 0.
  select count(*) into v_alive_count
  from public.game_players gp
  where gp.game_id = p_game_id and not exists (select 1 from public.eliminations e where e.game_player_id = gp.id);
  if v_alive_count < 1
     or jsonb_array_length(p_alive) <> v_alive_count
     or (select count(distinct (a->>'game_player_id')) from jsonb_array_elements(p_alive) a) <> v_alive_count
     or exists (
       select 1 from jsonb_array_elements(p_alive) a
       where not exists (
         select 1 from public.game_players gp
         where gp.id = (a->>'game_player_id')::uuid and gp.game_id = p_game_id
           and not exists (select 1 from public.eliminations e where e.game_player_id = gp.id)
       )
       or (a->>'prize_cents')::bigint < 0
       or (a->>'position')::integer not between 1 and v_alive_count
     )
     or (select count(distinct (a->>'position')) from jsonb_array_elements(p_alive) a) <> v_alive_count then
    raise exception 'O resultado precisa ter todos os jogadores que ainda estão no torneio' using errcode = 'check_violation';
  end if;

  -- Total arrecadado e prêmios de quem já caiu (mesma conta do app: prizeAmounts).
  select coalesce(sum(amount_cents), 0) into v_pool from public.buyins where game_id = p_game_id;
  select coalesce(sum(
    floor(v_pool * coalesce((v_game.settings->'prizePercents'->>(e.position - 1))::numeric, 0) / 10000) * 100
  ), 0)::bigint
  into v_eliminated_prizes
  from public.eliminations e where e.game_id = p_game_id;
  select coalesce(sum((a->>'prize_cents')::bigint), 0) into v_alive_prizes from jsonb_array_elements(p_alive) a;
  if v_alive_prizes + v_eliminated_prizes <> v_pool then
    raise exception 'A soma dos prêmios precisa ser igual ao total arrecadado' using errcode = 'check_violation';
  end if;

  if exists (select 1 from public.settlements where game_id = p_game_id) then
    raise exception 'Esse torneio já tem acerto' using errcode = 'check_violation';
  end if;

  -- Posições e prêmios.
  update public.game_players gp set
    finish_position = (a->>'position')::smallint,
    prize_cents = (a->>'prize_cents')::bigint
  from jsonb_array_elements(p_alive) a
  where gp.id = (a->>'game_player_id')::uuid;
  update public.game_players gp set
    finish_position = e.position,
    prize_cents = floor(v_pool * coalesce((v_game.settings->'prizePercents'->>(e.position - 1))::numeric, 0) / 10000) * 100
  from public.eliminations e
  where e.game_player_id = gp.id and gp.game_id = p_game_id;

  -- O host precisa de um nome na lista do grupo para aparecer nas transferências.
  select id into v_host_player from public.players
  where group_id = v_game.group_id and profile_id = v_game.host_id;
  if v_host_player is null then
    insert into public.players (group_id, name, profile_id)
    select v_game.group_id, left(p.display_name, 60), p.id from public.profiles p where p.id = v_game.host_id
    returning id into v_host_player;
  end if;

  -- Acerto via host: saldo = prêmio − gasto. O host fica de fora.
  insert into public.settlements (game_id, from_player_id, to_player_id, amount_cents)
  select p_game_id,
         case when x.net < 0 then x.player_id else v_host_player end,
         case when x.net < 0 then v_host_player else x.player_id end,
         abs(x.net)
  from (
    select gp.player_id,
           gp.prize_cents - coalesce((select sum(b.amount_cents) from public.buyins b where b.game_player_id = gp.id), 0) as net
    from public.game_players gp
    where gp.game_id = p_game_id
  ) x
  where x.net <> 0 and x.player_id <> v_host_player;

  update public.games set status = 'finished', finished_at = now(), paused_at = coalesce(paused_at, now())
  where id = p_game_id;
end;
$$;
revoke execute on function public.finish_tournament(uuid, jsonb) from public, anon;
grant execute on function public.finish_tournament(uuid, jsonb) to authenticated;

-- Reabre o torneio (o host apertou "Encerrar" cedo demais). Só enquanto ninguém marcou pagamento.
create function public.reopen_tournament(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games;
begin
  select * into v_game from public.games where id = p_game_id;
  if v_game.id is null or not coalesce(v_game.host_id = (select auth.uid()), false) then
    raise exception 'Só o host reabre o torneio' using errcode = 'insufficient_privilege';
  end if;
  if v_game.type <> 'tournament' or v_game.status <> 'finished' then
    raise exception 'O torneio não está encerrado' using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from public.settlements
    where game_id = p_game_id and (paid_at is not null or received_at is not null)
  ) then
    raise exception 'Alguém já marcou pagamento: não dá para reabrir' using errcode = 'check_violation';
  end if;

  delete from public.settlements where game_id = p_game_id;
  update public.game_players set finish_position = null, prize_cents = 0 where game_id = p_game_id;
  update public.games set status = 'live', finished_at = null where id = p_game_id;
end;
$$;
revoke execute on function public.reopen_tournament(uuid) from public, anon;
grant execute on function public.reopen_tournament(uuid) to authenticated;
