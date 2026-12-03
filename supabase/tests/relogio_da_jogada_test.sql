-- Teste: relógio da jogada (shot_clock_set, use_time_bank). Dealer liga para quem está na mesa dele; o jogador
-- usa o próprio time bank (até o limite); quem é de outra mesa não mexe. Resultado: "TESTES_OK: 6 verificações".
do $$
declare a uuid := gen_random_uuid(); d uuid := gen_random_uuid(); x uuid := gen_random_uuid(); g uuid; inv text; kit uuid; game uuid;
  p uuid[] := '{}'; gp uuid[]; pid uuid; i int; t2 uuid; t1 uuid; left_banks smallint; checks int := 0;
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
    '{"buyinCents":5000,"startingStack":3000,"rebuy":{"enabled":false},"shotClock":{"enabled":true,"preflopSeconds":20,"postflopSeconds":30,"timeBanks":2,"timeBankSeconds":30,"fromLevel":1}}',
    '[{"position":1,"is_break":false,"small_blind":25,"big_blind":50,"duration_minutes":20}]', kit, p);
  select array_agg(gp2.id order by pl.name) into gp from public.game_players gp2 join public.players pl on pl.id = gp2.player_id where gp2.game_id = game;
  perform public.set_seating(game, jsonb_build_array(
    jsonb_build_object('number',1,'dealer',null,'seats',jsonb_build_array(jsonb_build_object('seat',1,'game_player_id',gp[1]),jsonb_build_object('seat',2,'game_player_id',gp[2]))),
    jsonb_build_object('number',2,'dealer',gp[3],'seats',jsonb_build_array(jsonb_build_object('seat',1,'game_player_id',gp[3]),jsonb_build_object('seat',2,'game_player_id',gp[4])))));
  select id into t1 from public.tables where game_id = game and number = 1;
  select id into t2 from public.tables where game_id = game and number = 2;

  -- Antes de começar: recusado
  begin perform public.shot_clock_set(t2, gp[4]); raise exception 'FALHA antes de começar';
  exception when check_violation then null; end;
  update public.games set status = 'live', current_level = 1, level_started_at = now() where id = game;
  checks := checks + 1;

  -- Dealer da mesa 2 liga para o J4: 20 s antes do flop
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  perform public.join_group(inv);
  perform public.shot_clock_set(t2, gp[4]);
  if (select base_seconds from public.shot_clocks where table_id = t2) <> 20 then raise exception 'FALHA 20 s'; end if;
  -- não liga para quem está em outra mesa, nem mexe na mesa 1
  begin perform public.shot_clock_set(t2, gp[1]); raise exception 'FALHA jogador de outra mesa';
  exception when check_violation then null; end;
  begin perform public.shot_clock_set(t1, gp[1]); raise exception 'FALHA dealer mexeu na mesa 1';
  exception when insufficient_privilege then null; end;
  checks := checks + 1;

  -- Saiu o flop: 30 s
  perform public.shot_clock_set(t2, null, 'postflop');
  perform public.shot_clock_set(t2, gp[4]);
  if (select base_seconds from public.shot_clocks where table_id = t2) <> 30 then raise exception 'FALHA 30 s'; end if;
  checks := checks + 1;

  -- O próprio J4 usa time bank: +30 s, até acabar (2)
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  perform public.join_group(inv);
  left_banks := public.use_time_bank(gp[4]);
  if left_banks <> 1 or (select extra_seconds from public.shot_clocks where table_id = t2) <> 30 then raise exception 'FALHA time bank'; end if;
  left_banks := public.use_time_bank(gp[4]);
  begin perform public.use_time_bank(gp[4]); raise exception 'FALHA passou do limite';
  exception when check_violation then null; end;
  checks := checks + 1;

  -- J4 não usa time bank de outro jogador (não é a vez dele / não é ele)
  begin perform public.use_time_bank(gp[1]); raise exception 'FALHA time bank de outro';
  exception when check_violation then null; end;
  checks := checks + 1;

  -- Todo mundo do grupo vê o relógio
  if not exists (select 1 from public.shot_clocks where table_id = t2) then raise exception 'FALHA ver relógio'; end if;
  checks := checks + 1;
  raise exception 'TESTES_OK: % verificações', checks;
end $$;
