# Mesa Final HG — regras do projeto

App de home game de poker (cash e torneio) para grupos de amigos. Nome: **Mesa Final** (decidido em 03/12; o app
ainda mostra "Mesa Final HG", que é trocado na etapa "Lapidar o visual"). Subtítulo na loja: "Home game de poker com amigos".

- Roteiro da versão 1 (fases e critérios de "pronto"): https://claude.ai/artifact/EZtjoTUJSrJ9RAfZi2A5Y8
- Fluxo das telas (Whiteboard): https://claude.ai/artifact/EvvTRqGefdf1BFhYe3UqNG

Leia este arquivo e o roteiro no começo de toda sessão. Atualize este arquivo sempre que uma decisão mudar.

@AGENTS.md

## Stack

| Peça | Tecnologia |
|---|---|
| App (iPhone e Android) | React Native + Expo SDK 58 + Expo Router, TypeScript estrito |
| Backend | Supabase (Postgres, Auth, Realtime), projeto `app-home-game`, ref `nwtaxbfngcaetblpknnk`, região `sa-east-1` |
| Painel por link | Rota web do próprio app (Expo web, `output: static`) na Cloudflare |
| Builds iOS | EAS Build (o dono usa Windows, sem Mac) |
| Testes | Jest (`jest-expo`) |

O desenvolvimento roda no **Expo Go** do iPhone. Não adicione biblioteca com código nativo fora do Expo Go
sem combinar antes: isso exige development build (EAS) e muda o fluxo de teste.

## Estrutura

```
src/app/            telas (Expo Router: cada arquivo é uma rota)
  _layout.tsx       sessão + rotas protegidas (Stack.Protected): sem login só abre login/signup
  index.tsx         redireciona: logado → /groups, sem login → /login
  login.tsx         Entrar (e-mail e senha)
  signup.tsx        Criar conta (nome, nascimento 18+, e-mail, senha)
  groups/index.tsx  Tela inicial: perfil (foto, nome, ID, botão "Meus dados") + Meus grupos
  groups/new.tsx    Criar grupo (modal)
  groups/join.tsx   Entrar com código (modal; cola a mensagem do WhatsApp)
  groups/[groupId]/index.tsx       Tela do grupo (convite, jogadores, kit, novo jogo)
  groups/[groupId]/players/        Lista de jogadores, editar jogador, ligar conta a um nome
  groups/[groupId]/kit.tsx         Kit de fichas (?kind=cash|tournament; admin edita; sugestões de 300 e 500)
  groups/[groupId]/cash.tsx        Novo cash: quem veio, buy-in, blinds
  games/[gameId]/index.tsx         Mesa ao vivo do cash (redireciona para contagem/acerto conforme o status)
  games/[gameId]/player/…          Jogador na mesa: rebuy de valor livre, desfazer, contar quem vai embora
  games/[gameId]/add-player.tsx    Quem chegou depois
  games/[gameId]/count/            Contagem por cor e conferência; adjust.tsx = ajuste do host
  games/[gameId]/settlement.tsx    Acerto: resultado, Pix (pix/[settlementId] = QR), Paguei/Recebi, resumo
  groups/[groupId]/tournament.tsx  Torneio: gerar/editar a estrutura (5a) e estruturas salvas do grupo
  groups/[groupId]/tournament-start.tsx  Quem vai jogar, lugares por mesa, sortear (cria o torneio)
  games/[gameId]/tournament.tsx    Torneio em jogo: relógio dos níveis, mesas, dealer, Rebuy/Caiu/Add-on, balanceamento,
                                   mesa final, premiação ao vivo, voz e vibração
  games/[gameId]/late-player.tsx   Quem chegou atrasado (da lista do grupo ou nome novo)
  games/[gameId]/levels.tsx        Níveis e fichas (modal ao tocar no relógio): níveis com o atual destacado, stack por cor,
                                   rebuy e add-on; para todos
  games/[gameId]/deal.tsx          Acordo na mesa final (host digita os prêmios; dividir igual / pelas fichas)
  games/[gameId]/result.tsx        Resultado do torneio: classificação, saldo, acerto via host, WhatsApp, reabrir
  games/[gameId]/chips/[gamePlayerId].tsx  Contagem de fichas do torneio (por cor ou total), do jogador ou lançada por outro
  games/[gameId]/table/[tableNumber].tsx  Relógio da jogada da mesa (host e dealer): vez, Saiu o flop, Nova mão, time bank
  profile.tsx       Meus dados (foto, nome, ID, Pix, histórico de cash e torneio com saldo)
src/components/     componentes visuais reutilizáveis (importe de '@/components')
src/hooks/          hooks de aparelho: voz, vibração, tela ligada, relógio da tela (tournamentAlerts.ts)
src/lib/            regras e cálculos puros, sem React e sem Supabase, sempre com testes
src/services/       acesso ao Supabase: um arquivo por assunto (auth, profile, groups, players, kits, games), com hooks do TanStack Query
src/theme/          cores, espaçamentos, raios e tipografia
src/services/supabase.ts          cliente do Supabase (getSupabase) e teste de conexão
src/services/session.tsx          SessionProvider/useSession/useUserId (login guardado no celular)
src/services/queryClient.ts       cache do TanStack Query e as chaves (queryKeys)
src/services/database.types.ts    tipos gerados do banco (não editar à mão)
supabase/migrations/              todas as mudanças do banco, em ordem (ver supabase/README.md)
supabase/tests/rls_test.sql       teste das regras de segurança (resultado certo: TESTES_OK)
```

O roteiro fala em `app/` para as telas; o Expo SDK 58 usa `src/app/`, que é o que vale aqui.
Nada que não seja tela fica dentro de `src/app/`. Import com alias `@/` (= `src/`).

## Regras de código

- **Dinheiro é sempre inteiro em centavos** (`Cents` em `src/lib/money.ts`). Nunca use `number` com casas
  decimais para valores. Formatação e leitura só por `formatBRL` / `parseBRL`. O acerto não pode errar nem por um centavo.
- Todo cálculo (acerto de contas, conferência de fichas, gerador de estrutura, balanceamento de mesas,
  premiação) mora em `src/lib/` como função pura, com testes em `*.test.ts` ao lado. Testes importam de `@jest/globals`.
- Telas só montam a interface e chamam `src/lib` e `src/services`; não colocam regra de negócio no componente.
- Cores, tamanhos e fontes só pelo `@/theme`. Texto sempre com `AppText`; botões com `Button`; campos com
  `TextField`; blocos com `Card`; toda tela dentro de `Screen`; listas vazias com `EmptyState`.
- Tema único escuro: fundo verde quase preto, verde de feltro (`primary`) para ações, dourado (`gold`) para
  dinheiro e destaque. Fonte do sistema. Números (R$, fichas, timer) com `variant="number"` (algarismos fixos).
- Área de toque mínima de 48 pt; todo botão e cartão clicável tem `accessibilityRole`/`accessibilityLabel`.
- Interface em português do Brasil. Código (nomes de arquivos, rotas, variáveis) em inglês. Commits em português.
- **ID do jogador:** toda conta tem um ID público, único e que nunca muda, gerado no cadastro
  (`profiles.public_id`, formato `MF-` + 6 caracteres sem 0/O/1/I, ex.: `MF-7K4Q2X`). Aparece na tela
  inicial e em Meus dados, e serve para o admin achar e vincular a pessoa na lista do grupo. Nunca é o `uuid` interno.
- Timer do torneio é baseado no horário de início do nível salvo no Supabase (nunca um contador local).
- Dados do servidor nas telas: sempre por hooks de `src/services` (TanStack Query). Depois de gravar, invalide
  as chaves de `queryKeys` e devolva a promessa no `onSuccess` (a gravação só termina quando os dados novos chegam;
  sem isso a tela vê o dado antigo e pode gravar de novo, como no relógio piscando de 05/12). Gravação automática
  (relógio, rodada de contagem) guarda num `useRef` o que já gravou, para não repetir. Erros chegam às telas já em português (`throw new Error('…')`).
- Formulário que edita dados do servidor: um componente filho que recebe os dados prontos e começa o
  `useState` com eles (não preencher em `useEffect`; o lint recusa).
- Chave Pix do acerto: vale a do perfil de quem tem conta; a do jogador na lista é para quem não tem conta.
- Pix: `src/lib/pix.ts` monta o "copia e cola" (BR Code do Banco Central, CRC16 testado com o exemplo do manual);
  o QR é desenhado com `react-native-qrcode-svg` (preto no branco: `colors.qrForeground/qrBackground`).
- Atualização sozinha (`refetchInterval`): na contagem, todos a cada 3 s; fora dela, quem não é host a cada 5 s;
  a tela do grupo (jogos e acertos pendentes) a cada 5 s enquanto está na frente (`useIsFocused`).
  O tempo real fica para a Fase 6, menos o relógio da jogada (`shot_clocks`), que já usa o tempo real do Supabase
  (`useShotClocks`; atualiza também a cada 10 s se o tempo real cair; cada tela abre o próprio canal, com nome único). Os relógios somam `useServerOffset` ao "agora"
  do celular, para todos contarem igual.
- Jogador que já jogou não é apagado: `useRemovePlayer` deixa inativo para não quebrar o histórico.

## Regras do banco (Supabase)

- Toda mudança no banco é uma migration nova em `supabase/migrations/` (aplicada pelo MCP do Supabase,
  arquivo com a versão que o Supabase registrou). Depois: gerar de novo `database.types.ts` e rodar
  `supabase/tests/rls_test.sql` (precisa dar `TESTES_OK`), acrescentando testes para a regra nova.
- Toda tabela nova: `enable row level security` + políticas na mesma migration. Quem não tem login não
  acessa tabela nenhuma; o único acesso sem login é a função `get_panel(código)`.
- Funções novas em `public` não têm permissão por padrão: dê `grant execute ... to authenticated` explicitamente.
- Quem vê o quê: membro do grupo lê tudo do grupo; admin edita grupo, membros e lista de jogadores;
  qualquer membro cria jogo e vira o host; só o host altera os dados do jogo (host ou admin alteram e
  excluem `games`); no acerto, quem paga marca `paid_at` e quem recebe marca `received_at`.
- Exceção: na contagem do cash (`counting`), o jogador grava `chip_counts` e `game_players.counted_cents` da
  própria linha (`private.is_my_game_player`); um trigger impede que ele mexa em outra coluna.
- Remover do grupo: o admin apaga a linha de `group_members` (a própria pessoa também pode sair); o trigger
  `group_members_keep_admin` impede o grupo de ficar sem admin. O nome na lista sai como em "Tirar da lista"
  (quem já jogou fica inativo e continua no histórico). Quem o admin tirou fica anotado em
  `private.group_removed_members`; "Voltar para a lista" é a função `restore_player`, que reativa o nome e,
  se a conta está nessa anotação, devolve a pessoa ao grupo como membro. Quem está na anotação não entra pelo
  convite (`join_group` recusa com "Removido do grupo"); quem saiu sozinho volta pelo convite, com o nome
  reativado (trigger `group_members_track_removal`). Remover do grupo nunca apaga o nome: ele vai para
  "Fora da lista" (quem não tinha nome ganha um, já inativo), para o admin poder trazer de volta.
- Fotos de perfil: bucket público `avatars`, cada pessoa só grava na pasta `avatars/<id da conta>/`.
- Criar grupo, entrar por convite e achar alguém pelo ID: funções `create_group`, `join_group`,
  `find_profile_by_public_id` (via `supabase.rpc`).
- `profiles`: selecione colunas explícitas, nunca `select('*')`. A data de nascimento é privada (sem permissão
  de leitura) e só o dono lê, por `my_birth_date()`. O cadastro envia `display_name` e `birth_date` em
  `options.data` do `signUp`; o banco recusa menor de 18.
- Kit de fichas: `chip_kits.kind` = `cash` (valor de cada cor em centavos) ou `tournament` (valor em pontos).
  O grupo tem `default_cash_kit_id` e `default_tournament_kit_id` (um trigger confere o tipo).
- Acerto do cash: sempre por `save_cash_settlement(game_id, transfers)`, que confere no banco, centavo por
  centavo, fichas contadas + ajustes − buy-ins, salva as transferências e encerra o jogo. Não dá para refazer
  depois que alguém marcou pagamento.
- Contagem do cash, de um dos dois jeitos: por cor (linhas em `chip_counts`, todas as cores, inclusive as
  zeradas) ou pelo valor total digitado (`game_players.counted_cents`). Quando o total existe, ele vale no lugar
  das fichas (no app e no `save_cash_settlement`); salvar um jeito apaga o outro.
- Estrutura do torneio: `structures.settings` guarda `TournamentSettings` (`src/lib/tournament.ts`: entradas,
  stack por cor, relógio da jogada, porcentagens da premiação); `levels` guarda níveis e intervalos (com color up).
  O intervalo do add-on não é gravado: é o primeiro intervalo depois de `rebuy.untilLevel` (`markAddonBreak`).
  `settings.breaks` (`everyMinutes` null = sem intervalo, `minutes`) guarda "intervalo a cada"; mudar isso no
  editor refaz os intervalos com `placeBreaks` (color up vai junto) e depois `markAddonBreak`.
  `settings.rebuyStack` / `settings.addonStack` = fichas de cada entrada (somam `startingStack` e `addon.chips`);
  estruturas antigas não têm (`entryStacks`: rebuy = stack; add-on = stack se vale o mesmo). Kit conferido cor por
  cor (`kitShortage`, `checkKit`: stacks × jogadores + rebuy × metade dos jogadores + add-on × jogadores).
  Gerador em `src/lib/structure.ts`, premiação em `src/lib/prizes.ts`. Não existe duração desejada: a escada de
  blinds (valores redondos 1, 1,2, 1,5, 2, 2,5, 3, 4, 5, 6, 8 × 10ⁿ, small blind múltiplo da menor ficha em jogo)
  sobe um degrau por nível até ~1/25 das fichas em jogo, mais 3 níveis de reserva (no máximo 60). `checkStructure`
  recusa blind acima de 1 bilhão (o banco guarda em `integer`).
- Torneio em jogo: `start_tournament` (copia a estrutura escondida, cria jogo em `setup`, jogadores e buy-ins),
  `set_seating` (troca todos os lugares e dealers de uma vez; mesa que não vem fica inativa),
  `player_busted(gp, rebuy)` ("Caiu": host ou dealer da mesa do jogador; rebuy só com `private.rebuy_open`),
  `undo_elimination` (só a última). `tables.dealer_game_player_id`; quem é eliminado deixa de ser dealer (trigger).
  `games.current_level` = posição na lista de níveis contando intervalos. Lógica das mesas em `src/lib/seating.ts`.
- Relógio do torneio: `src/lib/clock.ts` calcula o nível pelo que está no banco (`current_level`, `level_started_at`,
  `paused_at`) e anda sozinho quando o tempo acaba; o celular do host grava a nova posição (`useClockControl`
  'sync'). Pausar grava `paused_at`; continuar empurra `level_started_at` o tempo que ficou pausado.
  `register_addon` (host ou dealer; só no intervalo do add-on = `private.addon_break_position`; um por pessoa) e
  `add_late_player(game, player_id | name | profile_id)` (só o host, só com `rebuy_open`; nome novo entra na lista do
  grupo; `profile_id` = quem entrou pelo convite e ainda não tem nome: cria o nome da conta já ligado a ela).
- Relógio da jogada: tabela `shot_clocks` (uma linha por mesa: quem tem a vez, antes/depois do flop, quando começou,
  segundos e time banks somados), só leitura para o grupo; grava só por `shot_clock_set(mesa, jogador | null, rua)`
  (host ou dealer da mesa, `private.controls_table`) e `use_time_bank(jogador)` (o próprio jogador, o dealer ou o
  host; até `shotClock.timeBanks`, conta em `game_players.time_banks_used`). Lógica em `src/lib/shotClock.ts`.
- Contagem de fichas (5c+): `settings.chipCount` (`enabled`, `everyLevels`; estruturas antigas sem = desligada).
  `games.chip_round` / `chip_round_started_at` = rodada aberta (0 = nenhuma); o celular do host abre a rodada quando o
  nível chega nela (`useSyncChipRound`, rodada = (nível jogado − 1) ÷ X). Tabela `chip_stacks` (última contagem de
  cada jogador, com `by_color` opcional), só leitura para o grupo; grava só por `report_chips(jogador, fichas, cores)`
  (o próprio jogador, o dealer da mesa dele ou o host; só `live`, contagem ligada e jogador vivo). Contagem antes do
  começo da rodada = desatualizada. Ranking, estimativa (última contagem + rebuys/add-on depois dela; quem nunca
  contou = tudo o que recebeu), stack médio, BB e conferência em `src/lib/chipCount.ts`.
- Resultado do torneio (5d): `finish_tournament(jogo, vivos)` (só o host, só `live`): `vivos` = quem não caiu, com
  posição e prêmio (só o campeão, ou todos no acordo). O banco calcula o prêmio de quem caiu pelas porcentagens
  (`floor(total × % / 10000) × 100`, igual a `prizeAmounts`), confere que a soma = total arrecadado, grava
  `game_players.finish_position` / `prize_cents`, cria o nome do host na lista se ele não tiver e grava o acerto via
  host (saldo = prêmio − gasto; negativo paga o host, positivo recebe do host; o host fica de fora). Encerrar pausa o
  relógio. `reopen_tournament` desfaz tudo enquanto ninguém marcou pagamento. Cálculos do app em
  `src/lib/tournamentResult.ts`. `useCashGame` traz `parties` (jogadores + host que não jogou) para nomes e Pix.
- Histórico (Meus dados, `useMyHistory`): saldo de cada jogo = recebido − pago nas transferências do acerto
  (`src/lib/history.ts`); vale para cash e torneio, inclusive para o host.
- Funções com checagem de permissão: sempre `if not coalesce(..., false)`. Uma comparação com nulo (jogador sem
  conta, `host_id` nulo) dá nulo, e `if not (nulo)` deixa passar (corrigido em `report_chips`, `player_busted` e
  `register_addon` em 03/12).
- O projeto do Supabase é do plano grátis: depois de 7 dias sem uso ele pausa sozinho e o app não conecta. Para
  voltar: painel do Supabase → projeto → "Restore project" (ou pedir ao Claude, que restaura pelo MCP).
  Depois da restauração de 03/12 o Supabase passou a recusar a chave `sb_publishable_...` ("invalid API key"),
  e o `.env` do dono está usando a chave pública "anon" antiga (JWT), que faz o mesmo papel. Conferir mais tarde
  se a `sb_publishable_...` voltou a funcionar e devolvê-la ao `.env`.
- Status do cash: `live` (mesa) → `counting` (contagem/conferência) → `finished` (acerto salvo).
- Blinds dos níveis são em fichas, não em reais. Dinheiro no banco é sempre `bigint` em centavos (`*_cents`).

## Segredos

- Chaves ficam em `.env` (fora do GitHub). Modelo em `.env.example`.
- No app só entram `EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`). Elas ficam
  visíveis dentro do app: a segurança vem do RLS no banco. A chave secret (`sb_secret_...`, antiga `service_role`) nunca entra no app nem no repositório.

## Comandos

```bash
npm start            # npx expo start — escanear o QR com a câmera do iPhone (Expo Go)
npm run check        # typecheck + lint + testes: rode antes de todo commit
npm test             # só os testes
npx expo export --platform ios   # confere que o bundle do app compila
```

Instale dependências com `npx expo install <pacote>` (escolhe a versão compatível com o SDK).
No Windows do dono, depois de `git pull` use `npm ci` (não `npm install`): segue o `package-lock.json` sem alterá-lo.

## Como trabalhar

- Uma fase de cada vez, todas na mesma conversa. Plano antes do código; o dono revisa e aprova.
- Toda decisão vai na hora para este arquivo ou para o roteiro: nada pode depender da memória da conversa.
  Se a conversa ficar pesada, o dono abre uma nova e tudo continua a partir daqui.
- Commits pequenos, com mensagens claras em português, feitos direto na `main` do GitHub.
- Cada fase termina testada no iPhone pelo Expo Go antes de começar a próxima.
- Explique o código quando o dono pedir: ele está aprendendo React Native no caminho.

## Estado

- [x] Fase 0 — Preparação
- [x] Fase 1 — Esqueleto do app: projeto, pastas, telas navegáveis (tela inicial com perfil + grupos), tema e componentes; testada no iPhone em 24/11
- [x] Fase 2 — Banco de dados: 17 tabelas, RLS testado (36 verificações), cliente no app; "Conectado ao servidor" conferido no iPhone em 24/11
- [x] Fase 3 — Login, grupos, convite por código, jogadores (ligar conta), kit e Meus dados com foto; testada no iPhone com duas contas em 25/11
- [x] Fase 4 — Cash game: config, mesa, contagem (cada um no seu celular), conferência, acerto com Pix, excluir jogo; testada com dois celulares em 25/11
- [x] Fase 5 — Torneio com várias mesas: 5a, 5b, 5c, 5c+ e 5d testadas no iPhone; concluída em 03/12
  - [x] 5a — Gerador da estrutura (stack, níveis, intervalo a cada X horas, color up, premiação, relógio da jogada, salvar no grupo); testada no iPhone em 25/11
  - [x] 5b — Mesas (sorteio, dealer, Começar torneio, Rebuy e Caiu, balanceamento, desfazer mesa, mesa final); testada no iPhone em 26/11
  - [x] 5c — Torneio ao vivo (relógio dos níveis, add-on, atrasado, premiação ao vivo, alertas, relógio da jogada em tempo real, troca de mesa); testada com dois celulares em 03/12
  - [x] 5c+ — Contagem de fichas e ranking (opcional na estrutura), torneio sem duração (o host escolhe o tempo do
    nível); testada com dois celulares em 03/12
  - [x] 5d — Resultado (campeão, acordo na mesa final, classificação, acerto via host, WhatsApp, reabrir, histórico);
    testada com dois celulares em 03/12
- [ ] Correções do teste de 05/12 (antes de lapidar o visual), em 4 blocos testados no iPhone:
  - [x] Bloco 1 — erros: salvar estrutura, relógio piscando, tela do grupo atualizando; testado no iPhone em 17/12
  - [x] Bloco 2 — torneio em jogo: tocar no relógio abre níveis + distribuição de fichas; corrigir a própria contagem;
    testado no iPhone em 17/12
  - [ ] Bloco 3 — rever `distributeStack` (primeiros blinds, color up, kit para rebuys e add-ons) (código pronto em 17/12)
  - [ ] Bloco 4 — relógio da jogada pela posição na mesa (botão "Próximo")
- [ ] Lapidar o visual (entre as Fases 5 e 6) — logo, tela de entrada, nome "Mesa Final", ícone e splash, acabamento das telas
- [ ] Fase 6 — Painel por link (TV e celulares)
- [ ] Fase 7 — Testes e distribuição
- [ ] Fase 8 — Torneio de teste com os amigos

Decisões tomadas:
- Conta da Apple Developer como pessoa física (24/11).
- Confirmação de e-mail do Supabase desligada na versão 1; religar antes de publicar nas lojas (25/11).
  No painel: Authentication → Sign In / Providers. Em "User Signups", "Confirm email" DESLIGADO;
  no painel "Email" da lista de provedores, "Enable email provider" LIGADO (desligar ele bloqueia o cadastro).
- Convite para grupo por código colado no app até a Fase 6; depois vira link clicável (25/11).
- "Esqueci a senha" fica para a Fase 7; até lá a senha é redefinida pelo painel do Supabase (25/11).
- Cash: ficha é dinheiro. Cada grupo tem um kit do cash (valor de cada cor em centavos) e um kit do torneio
  (valor em pontos). No cash não há conversão: valor contado = soma de quantidade × valor (25/11).
- Cash: todos começam com o mesmo buy-in; o rebuy tem valor livre (vem com o buy-in inicial, editável).
  Torneio: rebuy = buy-in; o add-on é que tem valor próprio (25/11). Em fichas, o add-on padrão é 4× o stack (17/12).
- Contagem do cash: além da contagem por cor, a pessoa pode digitar direto o valor total que já calculou (25/11).
- Contagem do cash: cada jogador com conta conta as próprias fichas no celular dele (só a dele, só com o jogo
  em `counting`); o host conta por quem não tem o app, corrige qualquer um e é o único que fecha o acerto.
  Rebuys continuam só com o host (25/11).
- Excluir jogo (cash ou torneio), durante ou depois: host do jogo ou admin do grupo, com confirmação. Apaga tudo
  do jogo; a lista de jogadores do grupo não muda (25/11).
- Conferência do cash que não bate: o app não decide. O host reconta ou registra um ajuste com motivo e
  escolhe em qual jogador ele cai (`adjustments.game_player_id`) (25/11).
- Ligar um ID a um nome da lista não coloca a pessoa no grupo: ela só entra aceitando o convite. Se a conta
  ligada ainda não é membro, o app avisa (na hora, na tela do jogador e na lista) e o admin decide se envia o
  convite (25/11).
- Remover jogador do grupo (admin, com confirmação): a pessoa perde o acesso ao grupo e aos jogos, mas os jogos
  em que ela já jogou continuam no histórico. Não dá para remover a si mesmo por essa tela (25/11).
- "Voltar para a lista": nome sem conta volta normal; nome com conta que o admin tinha tirado do grupo volta
  ao grupo com a conta, como antes. Quem nunca aceitou o convite ou saiu sozinho continua precisando do convite (25/11).
- Não existe "remover de vez": quem está "Fora da lista" fica lá, no histórico do grupo, até o admin voltar com
  ele para a lista (25/11).
- Quem o admin tirou do grupo não volta pelo convite que já tem: só o admin traz de volta, por "Voltar para a
  lista". Quem saiu do grupo sozinho pode voltar pelo convite (25/11).
- Torneio: toda mesa tem um dealer. Na mesa do host é o host; nas outras, o host escolhe um jogador do torneio
  (pode trocar a qualquer momento). Host e dealers controlam o relógio da jogada da própria mesa (25/11).
- Relógio da jogada (shot clock), como na WSOP: 20 s antes do flop e 30 s depois; 6 time banks de 30 s por
  jogador no torneio, sem ganhar mais nos intervalos; ligado desde o nível 1. Tudo editável no começo do torneio.
  O jogador usa o time bank na própria tela (o dealer usa por quem não tem o app). Tempo esgotado: o app só
  avisa "fold", quem aplica é o dealer. Time banks que sobram se perdem na eliminação. Esse relógio usa o tempo
  real do Supabase já na Fase 5 (25/11).
- Torneio, premiação: editável o tempo todo (antes, durante e no acordo da mesa final; o total não muda).
  Padrão com um pouco mais de premiados (~40%): até 5 jogadores 2 premiados; 6–8: 3; 9–11: 4; 12–14: 5;
  15–17: 6; 18–20: 7; 21–24: 8. Sem taxa da casa (25/11).
- Torneio, acerto: no final o app calcula quanto cada um gastou (buy-in + rebuys + add-on); todos mandam para o
  host e o host paga os prêmios (quem ganhou prêmio recebe a diferença). Não é Pix entre os jogadores (25/11).
- Torneio, intervalos: o host escolhe "intervalo a cada" (sem, 1h, 1h30, 2h, 3h de jogo) e a duração, ao gerar e
  no editor; o app já marca os intervalos na lista de níveis, sem precisar apagar e adicionar à mão (25/11).
- Torneio, entradas: rebuy e jogador atrasado só até o fim do período de rebuy; depois do intervalo do add-on
  não entra mais ninguém, nem rebuy. O host registra o rebuy quando a pessoa pede, mesmo sem estar zerada (25/11).
- Torneio, mesas: no máximo 9 lugares por mesa (editável). Número de mesas = o mínimo que cabe, e os jogadores
  são divididos por igual (16 → 8 e 8; 17 → 9 e 8). O host fica na mesa 1 (é o dealer dela). Balanceamento
  quando uma mesa tem 2 ou mais jogadores a mais que outra: o app sorteia quem muda (nunca o dealer). Quando os
  que sobram cabem em menos mesas, a mesa de número mais alto é desfeita; na mesa final, novo sorteio (25/11).
- Torneio, "Caiu": host e dealer de cada mesa tocam no nome de quem perdeu tudo e em "Caiu". No período de
  rebuy, o app pergunta "Vai dar rebuy?": Sim registra o rebuy (respeitando o máximo por pessoa) e ele continua;
  Não elimina. Depois do intervalo do add-on, "Caiu" só elimina. O jogador vê na tela dele quanto já gastou
  (buy-in + rebuys + add-on), que é o que ele deve ao host (25/11).
- Torneio, começar: depois do sorteio o host pode sortear de novo e escolher os dealers; o torneio só começa no
  botão "Começar torneio" (exige dealer em todas as mesas além da 1). Antes disso não há "Caiu" nem rebuy; depois,
  "Sortear de novo" some. Ao lado do "Caiu" há o botão "Rebuy", para quem quer rebuy sem ter caído (com
  confirmação; só no período de rebuy e dentro do máximo por pessoa) (26/11).
- Torneio ao vivo (5c): quando o tempo do nível acaba, o app passa sozinho para o próximo, avisando. Add-on só no
  intervalo do add-on, um por pessoa (host ou dealer da mesa registram). A voz ("Blinds subindo para…") sai só no
  celular do host; cada um pode ligar ou desligar a voz no próprio celular. Atrasado (só com o rebuy aberto): o
  host escolhe alguém da lista do grupo ou digita um nome novo (entra na lista do grupo); o app senta na mesa com
  menos gente e cobra o buy-in normal. Na tela do atrasado também aparece quem entrou pelo convite e ainda não tem
  nome: um toque cria o nome ligado à conta e põe no torneio. A 5c sai em duas partes: 5c-1 (relógio dos níveis, add-on, atrasado,
  premiação ao vivo, alertas) e 5c-2 (relógio da jogada em tempo real) (03/12).
- Ajustes do teste da 5c (03/12):
  - Com add-on sempre há o intervalo do add-on, mesmo escolhendo "sem intervalos". Ele não tem "Remover" (sai com
    "Sem add-on"), mas os minutos são editáveis e ficam guardados quando a lista de níveis é refeita.
  - Sem intervalos, existe um intervalo só (o do add-on), que anda junto com "Rebuy e atrasados até o nível":
    não sobra intervalo no lugar antigo. Sem add-on e sem intervalos, a lista não tem intervalo nenhum.
  - Na primeira tela, sem intervalos e com add-on, o campo vira "Minutos do intervalo do add-on".
  - Na tela da estrutura, jogadores, buy-in, rebuy, add-on e intervalos aparecem num resumo, com "Mudar" para editar.
  - Na tela da estrutura, a lista de níveis mostra só as 5 primeiras linhas, com "Ver todos" para abrir o resto.
  - "Quem vai jogar?" abre com ninguém marcado.
  - Teclados só de números no iPhone têm uma barra com "OK" para fechar (`TextField`).
  - Atrasado: o host escolhe a mesa; já vem marcada a com menos gente e, se empatar, ele escolhe.
  - O host troca qualquer jogador de mesa tocando no nome dele (`movePlayer`). Não vale para o host, que fica na
    mesa 1, nem para o dealer de uma mesa (troca o dealer antes).
  - Jogo excluído: na próxima atualização (3 a 5 s), quem estava na tela vê "Este jogo/torneio foi excluído" e volta
    para o grupo (`GameDeleted`).
- Contagem de fichas (5c+, 03/12): opcional na estrutura, vem desligada; ligada, "contar a cada X níveis" (− e +,
  padrão 2). O host liga, desliga ou muda no meio do torneio. Na subida de blind da rodada, o celular de cada um
  vibra e aparece "Hora de contar suas fichas" (por cor ou total, como no cash). O host e o dealer da mesa lançam
  por quem não tem o app. Ranking do chip leader ao último com "15.000 (30 BB)", stack médio sempre visível,
  "desatualizado" para quem não contou na rodada, e conferência com o total de fichas só para o host (o app só avisa).
- Torneio sem duração (03/12): o host não diz quantas horas o torneio vai durar; ele dura o que precisar. A primeira
  tela pede o tempo de cada nível (10, 15, 20, 30 min ou outro, de 5 a 60). Na tela da estrutura, "Minutos de cada
  nível" muda todos os níveis de uma vez (com confirmação; os blinds não mudam).
- Resultado do torneio (5d, 03/12): quando sobra um, o host vê "Temos um campeão" e confirma em "Encerrar torneio"
  (dá para desfazer o último "Caiu" antes). Na mesa final, "Encerrar com acordo": o host digita quanto cada um leva
  (atalhos "Dividir igual" e "Pelas fichas" com a contagem ligada); quem já caiu fica com o prêmio da posição e quem
  leva mais fica em 1º. Acerto via host, com o nome do host criado na lista se ele não tiver. O host reabre enquanto
  ninguém marcou pagamento. Meus dados mostra o histórico de cash e torneio com o saldo de cada um.
  O torneio abre por cima da tela do grupo (ao começar, o app volta até o grupo e abre o torneio): o "voltar" nunca
  leva para as telas de criar o torneio. O resultado tem "Voltar para o grupo" (03/12).
- Nome do app: **Mesa Final** (03/12).
- Visual: fica o tema atual (verde de feltro + dourado). Entre as Fases 5 e 6 entra a etapa "Lapidar o visual":
  criar o logo, caprichar na tela de entrada (login hoje não tem logo nem nada), trocar o nome para "Mesa Final",
  ícone e splash, e acabamento das telas pelo `src/theme` e pelos componentes (03/12).
- Correções do teste (17/12): na tela da estrutura, "Nome da estrutura" fica no topo e os problemas ao salvar ou
  começar aparecem num alerta (antes o aviso ficava no fim da tela, longe dos botões fixos, e parecia que não salvava).
- Torneio em jogo (17/12): tocar no relógio dos níveis abre "Níveis e fichas" para todos: o nível atual no topo (os que
  passaram ficam escondidos, com "Ver os N que já passaram"), stack inicial por cor, rebuy (= stack inicial) e add-on.
  Com a contagem de fichas ligada, quem está vivo conta ou corrige a própria contagem a qualquer hora ("Corrigir" na
  própria linha do ranking e em "Meu resumo"); a tela abre com a contagem da rodada já preenchida.
- Fichas do torneio (17/12): o add-on padrão dá 4× o stack inicial em fichas (o preço é o que o host digitar).
  Stack inicial: ~100 big blinds, as duas menores cores pagam pelo menos 5 big blinds do último nível antes do 1º
  intervalo, pelo menos 8 da menor ficha, nenhuma ficha vale mais que 1/4 do stack. Rebuy (mesmo valor do stack) e
  add-on têm fichas próprias, tiradas do que sobra no kit, de preferência as grandes; editáveis na estrutura e
  refeitas quando o stack muda. Se o kit não dá, o aviso diz cor por cor o que falta. A troca de cor explica a conta
  ("cada 5 Branca = 1 Vermelha").
Pendências do teste com os amigos (05/12), para corrigir depois:
- Relógio da jogada pela posição na mesa: em vez de tocar no nome de quem tem a vez (em qualquer ordem), um botão só
  "Próximo" passa a ação para o próximo lugar, na ordem da mesa. O app segue o botão do dealer (antes do flop começa
  depois do big blind; depois do flop, à esquerda do botão) e quem já foldou sai da volta.
- Expo Go: cada celular precisa estar logado na mesma conta Expo do computador que roda o `npx expo start` (regra do
  Expo Go). Para os testes: o host loga a própria conta Expo no Expo Go de cada um e sai depois. Some com o
  TestFlight (Fase 7).
Decisões em aberto: data do torneio de teste.
Ícone e splash ainda são os do template do Expo.
