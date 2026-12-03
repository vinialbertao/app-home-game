-- Teste: contagem de fichas (report_chips). O jogador lança a própria contagem; o dealer lança por quem está na
-- mesa dele; quem é de outra mesa não lança; desligada ou antes de começar é recusada; quem caiu não conta.
-- Resultado: "TESTES_OK: 6 verificações".
do $$
declare a uuid := gen_random_uuid(); d uuid := gen_random_uuid(); x uuid := gen_random_uuid(); g uuid; inv text; kit uuid; game uuid;
  p uuid[] := '{}'; gp uuid[]; pid uuid; i int; checks int := 0;
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@t.dev', '{"display_name":"A"}', now(), now()),
    (d, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd@t.dev', '{"display_name":"D"}', now(), now()),
    (x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'x@t.dev', '{"display_name":"X"}', now(), now());
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  g := public.create_group('T'); select invite_code into inv from public.groups where id = g;
  insert into public.chip_kits (group_id, name, kind) values (g, 'Torneio', 'tournament') returning id into kit;
  for i in 1..4 loop
    insert into public.players (group_id, name, profile_id) values (g, 'J' || i, case i when 3 then d when 4 then x end) returning id into pid;
    p := p || pid;
  end loop;
  game := public.start_tournament(g, 'S',
    '{"buyinCents":5000,"startingStack":3000,"rebuy":{"enabled":false},"shotClock":{"enabled":false},"chipCount":{"enabled":true,"everyLevels":2}}',
    '[{"position":1,"is_break":false,"small_blind":25,"big_blind":50,"duration_minutes":20}]', kit, p);
  select array_agg(gp2.id order by pl.name) into gp from public.game_players gp2 join public.players pl on pl.id = gp2.player_id where gp2.game_id = game;
  -- J1 e J2 na mesa 1 (host); J3 (dealer, conta d) e J4 (conta x) na mesa 2
  perform public.set_seating(game, jsonb_build_array(
    jsonb_build_object('number',1,'dealer',null,'seats',jsonb_build_array(jsonb_build_object('seat',1,'game_player_id',gp[1]),jsonb_build_object('seat',2,'game_player_id',gp[2]))),
    jsonb_build_object('number',2,'dealer',gp[3],'seats',jsonb_build_array(jsonb_build_object('seat',1,'game_player_id',gp[3]),jsonb_build_object('seat',2,'game_player_id',gp[4])))));

  -- Antes de começar: recusado
  begin perform public.report_chips(gp[1], 3000); raise exception 'FALHA antes de começar';
  exception when check_violation then null; end;
  update public.games set status = 'live', current_level = 1, level_started_at = now() where id = game;
  checks := checks + 1;

  -- Host lança por qualquer um
  perform public.report_chips(gp[1], 2500);
  if (select chips from public.chip_stacks where game_player_id = gp[1]) <> 2500 then raise exception 'FALHA host'; end if;
  checks := checks + 1;

  -- O próprio J4 conta (por cor) e corrige depois
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  perform public.join_group(inv);
  perform public.report_chips(gp[4], 3500, '[{"color":"Branca","value":25,"count":20},{"color":"Verde","value":100,"count":30}]');
  perform public.report_chips(gp[4], 3600);
  if (select chips from public.chip_stacks where game_player_id = gp[4]) <> 3600 then raise exception 'FALHA própria'; end if;
  -- mas não lança pelo J1
  begin perform public.report_chips(gp[1], 1); raise exception 'FALHA lançou por outro';
  exception when insufficient_privilege then null; end;
  checks := checks + 1;

  -- Dealer da mesa 2 lança pelo J4, não pelo J2 (mesa 1)
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  perform public.join_group(inv);
  perform public.report_chips(gp[4], 3700);
  begin perform public.report_chips(gp[2], 1); raise exception 'FALHA dealer de outra mesa';
  exception when insufficient_privilege then null; end;
  -- ninguém grava direto na tabela
  begin insert into public.chip_stacks (game_player_id, game_id, chips) values (gp[2], game, 1); raise exception 'FALHA insert direto';
  exception when insufficient_privilege then null; end;
  checks := checks + 1;

  -- Valor inválido e jogador que caiu
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin perform public.report_chips(gp[2], -5); raise exception 'FALHA negativo';
  exception when check_violation then null; end;
  perform public.player_busted(gp[2], false);
  begin perform public.report_chips(gp[2], 100); raise exception 'FALHA quem caiu';
  exception when check_violation then null; end;
  checks := checks + 1;

  -- Desligada no meio do torneio: recusa; todo mundo do grupo vê as contagens
  update public.games set settings = jsonb_set(settings, '{chipCount,enabled}', 'false') where id = game;
  begin perform public.report_chips(gp[1], 100); raise exception 'FALHA desligada';
  exception when check_violation then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  if (select count(*) from public.chip_stacks where game_id = game) <> 2 then raise exception 'FALHA ver contagens'; end if;
  checks := checks + 1;
  raise exception 'TESTES_OK: % verificações', checks;
end $$;
