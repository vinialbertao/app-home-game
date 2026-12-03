-- Teste: resultado do torneio (finish_tournament, reopen_tournament). Só o host encerra; a soma dos prêmios tem que
-- bater; todo mundo que está vivo precisa vir; o acerto é via host; reabrir só sem pagamento marcado; host que não
-- jogou ganha um nome na lista. Resultado: "TESTES_OK: 6 verificações".
do $$
declare a uuid := gen_random_uuid(); d uuid := gen_random_uuid(); x uuid := gen_random_uuid(); h uuid := gen_random_uuid();
  g uuid; inv text; kit uuid; game uuid; game2 uuid; p uuid[] := '{}'; gp uuid[]; gp2 uuid[]; pid uuid; i int; checks int := 0;
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@t.dev', '{"display_name":"A"}', now(), now()),
    (d, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd@t.dev', '{"display_name":"D"}', now(), now()),
    (x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'x@t.dev', '{"display_name":"X"}', now(), now()),
    (h, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'h@t.dev', '{"display_name":"Hélio"}', now(), now());
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  g := public.create_group('T'); select invite_code into inv from public.groups where id = g;
  insert into public.chip_kits (group_id, name, kind) values (g, 'Torneio', 'tournament') returning id into kit;
  -- O grupo já cria o nome do admin ("A"); ele é o primeiro jogador (e o host).
  select id into pid from public.players where group_id = g and profile_id = a;
  p := p || pid;
  for i in 2..4 loop
    insert into public.players (group_id, name, profile_id) values (g, 'J' || i, case i when 3 then d when 4 then x end) returning id into pid;
    p := p || pid;
  end loop;
  game := public.start_tournament(g, 'S',
    '{"buyinCents":5000,"startingStack":3000,"rebuy":{"enabled":true,"maxPerPlayer":null,"untilLevel":1},"prizePercents":[70,30]}',
    '[{"position":1,"is_break":false,"small_blind":25,"big_blind":50,"duration_minutes":20}]', kit, p);
  select array_agg(gp_.id order by pl.name) into gp from public.game_players gp_ join public.players pl on pl.id = gp_.player_id where gp_.game_id = game;
  perform public.set_seating(game, jsonb_build_array(jsonb_build_object('number',1,'dealer',null,'seats',jsonb_build_array(
    jsonb_build_object('seat',1,'game_player_id',gp[1]),jsonb_build_object('seat',2,'game_player_id',gp[2]),
    jsonb_build_object('seat',3,'game_player_id',gp[3]),jsonb_build_object('seat',4,'game_player_id',gp[4])))));
  update public.games set status = 'live', current_level = 1, level_started_at = now() where id = game;
  perform public.player_busted(gp[2], true);   -- J2 rebuy: total 25.000
  perform public.player_busted(gp[4], false);  -- J4 em 4º
  perform public.player_busted(gp[3], false);  -- J3 em 3º

  -- Quem não é host não encerra
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  perform public.join_group(inv);
  begin perform public.finish_tournament(game, jsonb_build_array(jsonb_build_object('game_player_id',gp[1],'position',1,'prize_cents',25000)));
    raise exception 'FALHA não host encerrou';
  exception when insufficient_privilege then null; end;
  checks := checks + 1;

  -- Soma errada e jogador vivo faltando são recusados
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin perform public.finish_tournament(game, jsonb_build_array(
      jsonb_build_object('game_player_id',gp[1],'position',1,'prize_cents',15000),
      jsonb_build_object('game_player_id',gp[2],'position',2,'prize_cents',9000)));
    raise exception 'FALHA soma errada';
  exception when check_violation then null; end;
  begin perform public.finish_tournament(game, jsonb_build_array(jsonb_build_object('game_player_id',gp[1],'position',1,'prize_cents',25000)));
    raise exception 'FALHA faltou jogador';
  exception when check_violation then null; end;
  checks := checks + 1;

  -- Acordo: A (host) 15.000, J2 10.000. Acerto via host: J3 e J4 mandam 5.000 para A; J2 zera.
  perform public.finish_tournament(game, jsonb_build_array(
    jsonb_build_object('game_player_id',gp[1],'position',1,'prize_cents',15000),
    jsonb_build_object('game_player_id',gp[2],'position',2,'prize_cents',10000)));
  if (select status from public.games where id = game) <> 'finished' then raise exception 'FALHA status'; end if;
  if (select count(*) from public.settlements where game_id = game) <> 2
     or exists (select 1 from public.settlements where game_id = game and (to_player_id <> p[1] or amount_cents <> 5000)) then
    raise exception 'FALHA acerto via host';
  end if;
  if (select finish_position from public.game_players where id = gp[3]) <> 3 then raise exception 'FALHA posição'; end if;
  checks := checks + 1;

  -- Reabre (ninguém pagou), encerra de novo; depois que J4 marca "Paguei", não reabre mais
  perform public.reopen_tournament(game);
  if (select status from public.games where id = game) <> 'live' or exists (select 1 from public.settlements where game_id = game) then
    raise exception 'FALHA reabrir';
  end if;
  perform public.finish_tournament(game, jsonb_build_array(
    jsonb_build_object('game_player_id',gp[1],'position',2,'prize_cents',7500),
    jsonb_build_object('game_player_id',gp[2],'position',1,'prize_cents',17500)));
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  update public.settlements set paid_at = now() where game_id = game and from_player_id = p[4];
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin perform public.reopen_tournament(game); raise exception 'FALHA reabriu com pagamento';
  exception when check_violation then null; end;
  checks := checks + 1;

  -- Jogador não mexe no próprio prêmio
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  begin update public.game_players set prize_cents = 99999 where id = gp[4];
  exception when insufficient_privilege then null; end;
  if (select prize_cents from public.game_players where id = gp[4]) <> 0 then raise exception 'FALHA mexeu no prêmio'; end if;
  checks := checks + 1;

  -- Host que não joga e não tem nome: ganha um nome ligado à conta e recebe/paga o acerto
  perform set_config('request.jwt.claims', json_build_object('sub', h, 'role', 'authenticated')::text, true);
  perform public.join_group(inv);
  game2 := public.start_tournament(g, 'S2', '{"buyinCents":5000,"startingStack":3000,"prizePercents":[100]}',
    '[{"position":1,"is_break":false,"small_blind":25,"big_blind":50,"duration_minutes":20}]', kit, array[p[2], p[3]]);
  select array_agg(gp_.id order by pl.name) into gp2 from public.game_players gp_ join public.players pl on pl.id = gp_.player_id where gp_.game_id = game2;
  perform public.set_seating(game2, jsonb_build_array(jsonb_build_object('number',1,'dealer',null,'seats',jsonb_build_array(
    jsonb_build_object('seat',1,'game_player_id',gp2[1]),jsonb_build_object('seat',2,'game_player_id',gp2[2])))));
  update public.games set status = 'live', current_level = 1, level_started_at = now() where id = game2;
  perform public.player_busted(gp2[2], false);
  perform public.finish_tournament(game2, jsonb_build_array(jsonb_build_object('game_player_id',gp2[1],'position',1,'prize_cents',10000)));
  if not exists (select 1 from public.players where group_id = g and profile_id = h and name = 'Hélio') then raise exception 'FALHA nome do host'; end if;
  if (select count(*) from public.settlements s join public.players pl on pl.id in (s.from_player_id, s.to_player_id)
      where s.game_id = game2 and pl.profile_id = h) <> 2 then raise exception 'FALHA acerto com host sem nome'; end if;
  checks := checks + 1;
  raise exception 'TESTES_OK: % verificações', checks;
end $$;
