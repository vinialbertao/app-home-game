-- Teste: atrasado que entrou pelo convite e ainda não tem nome (add_late_player com p_profile_id).
-- Resultado esperado: erro "TESTES_OK: 3 verificações".
do $$
declare a uuid := gen_random_uuid(); n uuid := gen_random_uuid(); o uuid := gen_random_uuid(); g uuid; inv text; kit uuid; game uuid;
  p uuid[] := '{}'; pid uuid; i int; gp uuid; checks int := 0;
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@t.dev', '{"display_name":"A"}', now(), now()),
    (n, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'n@t.dev', '{"display_name":"Novato"}', now(), now()),
    (o, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'o@t.dev', '{"display_name":"Fora"}', now(), now());
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  g := public.create_group('T'); select invite_code into inv from public.groups where id = g;
  insert into public.chip_kits (group_id, name, kind) values (g, 'Torneio', 'tournament') returning id into kit;
  for i in 1..2 loop insert into public.players (group_id, name) values (g, 'J' || i) returning id into pid; p := p || pid; end loop;
  game := public.start_tournament(g, 'S', '{"buyinCents":5000,"startingStack":3000,"rebuy":{"enabled":true,"maxPerPlayer":null,"untilLevel":1}}',
    '[{"position":1,"is_break":false,"small_blind":25,"big_blind":50,"duration_minutes":20}]', kit, p);
  perform set_config('request.jwt.claims', json_build_object('sub', n, 'role', 'authenticated')::text, true);
  perform public.join_group(inv);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  gp := public.add_late_player(game, null, null, n);
  if not exists (select 1 from public.game_players gp2 join public.players pl on pl.id = gp2.player_id
                 where gp2.id = gp and pl.profile_id = n and pl.name = 'Novato') then raise exception 'FALHA membro sem nome'; end if;
  checks := checks + 1;
  begin perform public.add_late_player(game, null, null, o); raise exception 'FALHA conta de fora do grupo';
  exception when check_violation then null; end;
  checks := checks + 1;
  gp := public.add_late_player(game, null, 'Visitante');
  checks := checks + 1;
  raise exception 'TESTES_OK: % verificações', checks;
end $$;
