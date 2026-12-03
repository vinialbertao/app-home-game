-- Teste: add-on (só no intervalo do add-on, um por pessoa, host ou dealer) e jogador atrasado (só o host,
-- só com o rebuy aberto, da lista ou nome novo). Resultado esperado: erro "TESTES_OK: 6 verificações".
do $$
declare a uuid := gen_random_uuid(); d uuid := gen_random_uuid(); g uuid; inv text; kit uuid; game uuid;
  p uuid[] := '{}'; gp uuid[]; pid uuid; late uuid; i int; checks int := 0;
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@t.dev', '{"display_name":"A"}', now(), now()),
    (d, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd@t.dev', '{"display_name":"D"}', now(), now());
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  g := public.create_group('T'); select invite_code into inv from public.groups where id = g;
  insert into public.chip_kits (group_id, name, kind) values (g, 'Torneio', 'tournament') returning id into kit;
  for i in 1..4 loop
    insert into public.players (group_id, name, profile_id) values (g, 'J' || i, case i when 3 then d end) returning id into pid;
    p := p || pid;
  end loop;
  insert into public.players (group_id, name) values (g, 'Atrasado') returning id into pid;
  game := public.start_tournament(g, 'S',
    '{"buyinCents":5000,"startingStack":3000,"rebuy":{"enabled":true,"maxPerPlayer":null,"untilLevel":1},"addon":{"enabled":true,"cents":4000,"chips":5000}}',
    '[{"position":1,"is_break":false,"small_blind":25,"big_blind":50,"duration_minutes":20},
      {"position":2,"is_break":true,"duration_minutes":10},
      {"position":3,"is_break":false,"small_blind":50,"big_blind":100,"duration_minutes":20}]', kit, p);
  select array_agg(gp2.id order by pl.name) into gp from public.game_players gp2 join public.players pl on pl.id = gp2.player_id where gp2.game_id = game;
  perform public.set_seating(game, jsonb_build_array(
    jsonb_build_object('number',1,'dealer',null,'seats',jsonb_build_array(jsonb_build_object('seat',1,'game_player_id',gp[1]),jsonb_build_object('seat',2,'game_player_id',gp[2]))),
    jsonb_build_object('number',2,'dealer',gp[3],'seats',jsonb_build_array(jsonb_build_object('seat',1,'game_player_id',gp[3]),jsonb_build_object('seat',2,'game_player_id',gp[4])))));
  update public.games set status = 'live', current_level = 1, level_started_at = now() where id = game;

  -- Atrasado: da lista e nome novo, com o buy-in normal
  late := public.add_late_player(game, pid);
  if (select amount_cents from public.buyins where game_player_id = late) <> 5000 then raise exception 'FALHA buy-in do atrasado'; end if;
  late := public.add_late_player(game, null, 'Visitante');
  if not exists (select 1 from public.players where group_id = g and name = 'Visitante') then raise exception 'FALHA nome novo'; end if;
  begin perform public.add_late_player(game, pid); raise exception 'FALHA entrou duas vezes';
  exception when check_violation then null; end;
  checks := checks + 1;

  -- Add-on fora do intervalo é recusado
  begin perform public.register_addon(gp[1]); raise exception 'FALHA add-on fora do intervalo';
  exception when check_violation then null; end;
  checks := checks + 1;

  -- No intervalo do add-on: dealer registra na mesa dele, uma vez só
  update public.games set current_level = 2 where id = game;
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  perform public.join_group(inv);
  perform public.register_addon(gp[4]);
  if (select amount_cents from public.buyins where game_player_id = gp[4] and kind = 'addon') <> 4000 then raise exception 'FALHA valor do add-on'; end if;
  begin perform public.register_addon(gp[4]); raise exception 'FALHA dois add-ons';
  exception when check_violation then null; end;
  checks := checks + 1;
  begin perform public.register_addon(gp[1]); raise exception 'FALHA add-on em outra mesa';
  exception when insufficient_privilege then null; end;
  begin perform public.add_late_player(game, null, 'Outro'); raise exception 'FALHA dealer adicionou atrasado';
  exception when insufficient_privilege then null; end;
  checks := checks + 1;

  -- Depois do intervalo do add-on: não entra mais ninguém
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  update public.games set current_level = 3 where id = game;
  begin perform public.add_late_player(game, null, 'Tarde demais'); raise exception 'FALHA entrou depois do add-on';
  exception when check_violation then null; end;
  begin perform public.register_addon(gp[1]); raise exception 'FALHA add-on depois do intervalo';
  exception when check_violation then null; end;
  checks := checks + 1;

  -- Relógio: o host grava pausa e nível
  update public.games set paused_at = now(), current_level = 3 where id = game;
  if (select paused_at from public.games where id = game) is null then raise exception 'FALHA pausa'; end if;
  checks := checks + 1;
  raise exception 'TESTES_OK: % verificações', checks;
end $$;
