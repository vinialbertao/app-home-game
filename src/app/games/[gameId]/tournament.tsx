import { Redirect, router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import {
  AppText,
  Button,
  Card,
  DeleteGameButton,
  FormMessage,
  GameDeleted,
  LevelClock,
  LoadingState,
  ChipCountCard,
  PrizeEditor,
  RankingCard,
  Screen,
  ShotClockDisplay,
  useRememberGroup,
} from '@/components';
import { speak, useKeepScreenOn, useNow, useOnChange, useVoiceSetting, vibrate } from '@/hooks/tournamentAlerts';
import {
  averageStack,
  checkCount,
  chipRound,
  currentBigBlind,
  DEFAULT_CHIP_COUNT,
  estimateStacks,
  formatStack,
  playedLevelNumber,
  rankStacks,
  totalChips,
} from '@/lib/chipCount';
import { clockState, isAddonBreak, levelAnnouncement } from '@/lib/clock';
import { formatBRL } from '@/lib/money';
import { checkPrizePercents, prizeAmounts } from '@/lib/prizes';
import { shotClockOn, shotRemainingMs, shotSeconds } from '@/lib/shotClock';
import {
  applyMoves,
  drawFinalTable,
  drawSeats,
  movePlayer,
  planBalance,
  planTableChange,
  seatBack,
  seededRandom,
  type SeatedTable,
} from '@/lib/seating';
import { canRebuyMore, rebuyOpen } from '@/lib/tournament';
import { championPrizes } from '@/lib/tournamentResult';
import { useServerOffset, useShotClocks, useTimeBank } from '@/services/shotClock';
import {
  prizePool,
  resultPlayers,
  spentCents,
  toChipPlayers,
  useBeginTournament,
  useFinishTournament,
  useClockControl,
  useRegisterAddon,
  useUpdatePrizePercents,
  toSeatedTables,
  usePlayerBusted,
  useSetSeating,
  useSyncChipRound,
  useTournament,
  useUpdateChipCountSettings,
  useUndoElimination,
  type TournamentGame,
  type TournamentPlayer,
} from '@/services/tournament';
import { colors, minTouchSize, radius, spacing } from '@/theme';

/**
 * Torneio em jogo: relógio dos níveis (5c), mesas sorteadas, dealer de cada mesa, Rebuy / Caiu / Add-on,
 * balanceamento, desfazer mesa, mesa final, premiação ao vivo e alertas (voz, vibração, tela ligada).
 */
export default function TournamentGameScreen() {
  const { gameId } = useLocalSearchParams<{ gameId: string }>();
  const game = useTournament(gameId);
  const lastGroupId = useRememberGroup(game.data?.groupId);

  if (game.data === null) return <GameDeleted groupId={lastGroupId} label="torneio" />;
  if (!game.data) {
    return (
      <Screen>
        <LoadingState error={game.error} onRetry={() => game.refetch()} />
      </Screen>
    );
  }
  if (game.data.status === 'finished') {
    return <Redirect href={{ pathname: '/games/[gameId]/result', params: { gameId } }} />;
  }
  return <TournamentTables game={game.data} />;
}

function TournamentTables({ game }: { game: TournamentGame }) {
  const setSeating = useSetSeating(game);
  const busted = usePlayerBusted(game);
  const undo = useUndoElimination(game);
  const begin = useBeginTournament(game);
  const clock = useClockControl(game);
  const addon = useRegisterAddon(game);
  const prizes = useUpdatePrizePercents(game);
  const [voiceOn, setVoiceOn] = useVoiceSetting(game.isHost);
  const [editingPrizes, setEditingPrizes] = useState<number[] | null>(null);
  const offset = useServerOffset();
  const now = useNow(500) + offset;
  const shotClocks = useShotClocks(game.id);
  const timeBank = useTimeBank(game.id);
  const [message, setMessage] = useState<{ text: string; tone: 'error' | 'success' } | null>(null);
  const syncChips = useSyncChipRound(game);
  const chipSettingsMutation = useUpdateChipCountSettings(game);
  const [editingChipCount, setEditingChipCount] = useState(false);
  const finish = useFinishTournament(game);

  const byId = new Map(game.players.map((p) => [p.id, p]));
  const nameOf = (id: string | null) => (id ? (byId.get(id)?.name ?? 'Jogador') : '');
  const tables = toSeatedTables(game);
  const alive = game.players.filter((p) => p.eliminatedPosition === null);
  const out = game.players
    .filter((p) => p.eliminatedPosition !== null)
    .sort((a, b) => a.eliminatedPosition! - b.eliminatedPosition!);
  const hostGamePlayerId = game.players.find((p) => p.profileId === game.hostId)?.id ?? null;
  const maxSeats = game.settings.maxSeats;
  const state =
    game.status === 'live'
      ? clockState({
          levels: game.levels,
          currentLevel: game.currentLevel,
          levelStartedAt: game.levelStartedAt ? Date.parse(game.levelStartedAt) : null,
          pausedAt: game.pausedAt ? Date.parse(game.pausedAt) : null,
          now,
        })
      : null;
  const openRebuy = rebuyOpen(game.settings, game.levels, state?.position ?? game.currentLevel);
  const inAddonBreak = isAddonBreak(state);
  const iAmDealer = tables.some((t) => t.dealerId !== null && t.dealerId === game.myGamePlayerId);

  // Relógio da jogada: quando é a minha vez, a tela mostra a contagem e o botão de time bank.
  const shotOn = state ? shotClockOn(game.settings.shotClock, state.levelNumber) : false;
  const myClock = shotOn
    ? shotClocks.data?.find((c) => c.gamePlayerId !== null && c.gamePlayerId === game.myGamePlayerId)
    : undefined;
  const myRemaining = shotRemainingMs(myClock, now);
  useOnChange(myClock?.startedAt ?? null, (startedAt) => {
    if (startedAt !== null) vibrate('warning');
  });

  // O tempo do nível acabou: o celular do host grava o novo nível (os outros já mostram calculado).
  const { mutate: clockMutate, isPending: clockBusy } = clock;
  const syncPosition = state?.position ?? null;
  const syncStart = state?.startedAt ?? null;
  // Última posição que este celular gravou: não grava a mesma de novo enquanto a tela ainda não atualizou
  // (gravar sem parar fazia os botões do relógio piscarem).
  const syncedPosition = useRef<number | null>(null);
  useEffect(() => {
    if (!game.isHost || syncPosition === null || syncStart === null || clockBusy) return;
    if (syncPosition === game.currentLevel) {
      syncedPosition.current = null;
      return;
    }
    if (syncedPosition.current === syncPosition) return;
    syncedPosition.current = syncPosition;
    // Se falhar, não insiste (insistir também fazia piscar): os outros celulares já calculam o nível sozinhos,
    // e a próxima posição é gravada quando o relógio andar de novo.
    clockMutate({ kind: 'sync', position: syncPosition, startedAt: syncStart });
  }, [game.isHost, game.currentLevel, syncPosition, syncStart, clockBusy, clockMutate]);

  // Alertas: novo nível (voz + vibração), último minuto, rebuy e add-on falados.
  useOnChange(syncPosition, (position) => {
    if (position === null || !state) return;
    vibrate('level');
    if (voiceOn) speak(levelAnnouncement(state.level, state.levelNumber, game.settings.rebuy.untilLevel));
  });
  const lastMinute =
    state && !state.paused && state.level.kind === 'level' && state.next && state.remainingMs <= 60_000
      ? state.position
      : null;
  useOnChange(lastMinute, (value) => {
    if (value === null) return;
    vibrate('warning');
    if (voiceOn) speak('Falta um minuto para os blinds subirem.');
  });
  const extraBuyins = game.players.flatMap((p) =>
    p.buyins.filter((b) => b.kind !== 'buyin').map((b) => ({ ...b, name: p.name })),
  );
  useOnChange(extraBuyins.length, (count, previous) => {
    if (count <= previous || !voiceOn) return;
    const newest = [...extraBuyins].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    if (newest) speak(`${newest.name} fez ${newest.kind === 'addon' ? 'add-on' : 'rebuy'}.`);
  });

  useKeepScreenOn(game.status === 'live' && (game.isHost || iAmDealer));

  // Contagem de fichas e ranking (5c+).
  const chipSettings = game.settings.chipCount ?? DEFAULT_CHIP_COUNT;
  const chipOn = chipSettings.enabled;
  const position = state?.position ?? game.currentLevel;
  const bigBlind = currentBigBlind(game.levels, position);
  const chipsInPlay = totalChips(game.players.flatMap((p) => p.buyins));
  const average = averageStack(chipsInPlay, alive.length);
  const roundOpen = chipOn && game.chipRound > 0;
  const ranking = chipOn
    ? rankStacks(estimateStacks(toChipPlayers(alive), roundOpen ? game.chipRoundStartedAt : null))
    : [];
  const countCheck = game.isHost && roundOpen ? checkCount(ranking, chipsInPlay) : null;
  const myStack = ranking.find((r) => r.id === game.myGamePlayerId);
  const mustCount = roundOpen && game.status === 'live' && myStack !== undefined && myStack.status !== 'fresh';

  // O celular do host abre a rodada de contagem quando o nível chega nela.
  const wantedRound = game.status === 'live' ? chipRound(chipSettings, playedLevelNumber(game.levels, position)) : 0;
  const { mutate: syncChipRound, isPending: chipRoundBusy } = syncChips;
  // Última rodada que este celular gravou: não grava de novo enquanto a tela ainda não atualizou.
  const syncedRound = useRef<number | null>(null);
  const isLive = game.status === 'live';
  useEffect(() => {
    if (!game.isHost || !isLive || chipRoundBusy || wantedRound === game.chipRound) return;
    if (syncedRound.current === wantedRound) return;
    syncedRound.current = wantedRound;
    syncChipRound(wantedRound, {
      onError: () => {
        syncedRound.current = null;
      },
    });
  }, [game.isHost, isLive, game.chipRound, wantedRound, chipRoundBusy, syncChipRound]);
  useOnChange(game.chipRound, (round, previous) => {
    if (round <= previous || !chipOn) return;
    vibrate('warning');
    if (voiceOn) speak('Hora de contar as fichas.');
  });

  // Sorteios das sugestões com semente fixa para o estado atual: não mudam a cada atualização da tela.
  const seed = alive.length * 97 + tables.length * 13 + out.length;
  const tableChange = game.isHost
    ? planTableChange(tables, { maxSeats, random: seededRandom(seed) })
    : { kind: 'none' as const };
  const balance =
    game.isHost && tableChange.kind === 'none'
      ? planBalance(tables, { hostPlayerId: hostGamePlayerId, maxSeats, random: seededRandom(seed + 1) })
      : null;

  const started = game.status === 'live';
  const iControl = (table: SeatedTable) =>
    started && (game.isHost || (game.myGamePlayerId !== null && table.dealerId === game.myGamePlayerId));
  const tablesWithoutDealer = tables.filter((t) => t.number > 1 && !t.dealerId).map((t) => t.number);

  function startTournament() {
    if (tablesWithoutDealer.length > 0) {
      return setMessage({
        text: `Escolha o dealer da mesa ${tablesWithoutDealer.join(' e da mesa ')} antes de começar.`,
        tone: 'error',
      });
    }
    Alert.alert('Começar o torneio?', 'As mesas ficam como estão e o nível 1 começa agora.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Começar',
        onPress: () =>
          begin.mutate(undefined, {
            onSuccess: () => setMessage({ text: 'Torneio começou. Boa sorte a todos!', tone: 'success' }),
            onError: fail,
          }),
      },
    ]);
  }

  const fail = (e: Error) => setMessage({ text: e.message, tone: 'error' });

  function save(next: SeatedTable[], success?: string) {
    setMessage(null);
    setSeating.mutate(next, {
      onSuccess: () => success && setMessage({ text: success, tone: 'success' }),
      onError: fail,
    });
  }

  function eliminate(player: TournamentPlayer) {
    busted.mutate(
      { gamePlayerId: player.id, rebuy: false },
      {
        onSuccess: (r) =>
          setMessage({
            text: r.result === 'eliminated' ? `${player.name} caiu em ${r.position}º.` : '',
            tone: 'success',
          }),
        onError: fail,
      },
    );
  }

  function rebuy(player: TournamentPlayer) {
    busted.mutate(
      { gamePlayerId: player.id, rebuy: true },
      {
        onSuccess: () => setMessage({ text: `Rebuy de ${player.name} registrado.`, tone: 'success' }),
        onError: fail,
      },
    );
  }

  function onCaiu(player: TournamentPlayer) {
    const rebuys = player.buyins.filter((b) => b.kind === 'rebuy').length;
    if (openRebuy && canRebuyMore(game.settings, rebuys)) {
      Alert.alert(
        `${player.name} caiu`,
        `Vai dar rebuy? (${formatBRL(game.settings.buyinCents)} e ${game.settings.startingStack} fichas)`,
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Não, eliminar', style: 'destructive', onPress: () => eliminate(player) },
          { text: 'Sim, rebuy', onPress: () => rebuy(player) },
        ],
      );
      return;
    }
    Alert.alert(
      `${player.name} caiu?`,
      openRebuy ? 'Ele já fez o máximo de rebuys: vai ser eliminado.' : 'O período de rebuy acabou: vai ser eliminado.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar', style: 'destructive', onPress: () => eliminate(player) },
      ],
    );
  }

  function confirmAddon(player: TournamentPlayer) {
    Alert.alert(
      `Add-on de ${player.name}?`,
      `${formatBRL(game.settings.addon.cents)} e ${game.settings.addon.chips} fichas a mais. Só dá um por pessoa.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Registrar add-on',
          onPress: () =>
            addon.mutate(player.id, {
              onSuccess: () => setMessage({ text: `Add-on de ${player.name} registrado.`, tone: 'success' }),
              onError: fail,
            }),
        },
      ],
    );
  }

  function clockGoto(position: number, label: string) {
    Alert.alert(label, 'O tempo do nível começa de novo agora.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Confirmar', onPress: () => clock.mutate({ kind: 'goto', position }, { onError: fail }) },
    ]);
  }

  function savePrizes() {
    if (!editingPrizes) return;
    const problem = checkPrizePercents(editingPrizes);
    if (problem) return setMessage({ text: problem, tone: 'error' });
    prizes.mutate(editingPrizes, {
      onSuccess: () => {
        setEditingPrizes(null);
        setMessage({ text: 'Premiação atualizada.', tone: 'success' });
      },
      onError: fail,
    });
  }

  function confirmRebuy(player: TournamentPlayer) {
    Alert.alert(
      `Rebuy de ${player.name}?`,
      `${formatBRL(game.settings.buyinCents)} e ${game.settings.startingStack} fichas a mais.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Registrar rebuy', onPress: () => rebuy(player) },
      ],
    );
  }

  function chooseDealer(table: SeatedTable) {
    const options = table.seats.map((s) => ({
      text: nameOf(s.playerId),
      onPress: () =>
        save(
          tables.map((t) => (t.number === table.number ? { ...t, dealerId: s.playerId } : t)),
          `${nameOf(s.playerId)} é o dealer da mesa ${table.number}.`,
        ),
    }));
    Alert.alert(`Dealer da mesa ${table.number}`, 'Quem cuida desta mesa?', [
      ...options,
      { text: 'Cancelar', style: 'cancel' },
    ]);
  }

  /** Host: troca alguém de mesa à mão (vai para o menor lugar livre da mesa escolhida). */
  function chooseTable(player: TournamentPlayer, from: SeatedTable) {
    const others = tables.filter((t) => t.number !== from.number);
    Alert.alert(`Trocar ${player.name} de mesa`, `Hoje na mesa ${from.number}. Para qual mesa ele vai?`, [
      ...others.map((t) => ({
        text: `Mesa ${t.number} (${t.seats.length} jogadores)`,
        onPress: () => {
          const result = movePlayer(tables, player.id, t.number, { hostPlayerId: hostGamePlayerId, maxSeats });
          if ('error' in result) return setMessage({ text: result.error, tone: 'error' });
          save(result.tables, `${player.name} foi para a mesa ${t.number}, lugar ${result.move.toSeat}.`);
        },
      })),
      { text: 'Cancelar', style: 'cancel' as const },
    ]);
  }

  function redraw() {
    Alert.alert('Sortear de novo?', 'Todos os lugares mudam e os dealers precisam ser escolhidos de novo.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Sortear',
        onPress: () =>
          save(
            drawSeats({
              playerIds: alive.map((p) => p.id),
              hostPlayerId: hostGamePlayerId,
              maxSeats,
              random: Math.random,
            }),
            'Mesas sorteadas de novo.',
          ),
      },
    ]);
  }

  function undoLast(player: TournamentPlayer) {
    Alert.alert('Desfazer a eliminação?', `${player.name} volta para o torneio, num lugar livre.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Desfazer',
        onPress: () =>
          undo.mutate(
            { gamePlayerId: player.id, tables: seatBack(tables, player.id, maxSeats) },
            { onSuccess: () => setMessage({ text: `${player.name} voltou.`, tone: 'success' }), onError: fail },
          ),
      },
    ]);
  }

  /** Na mesa: de quem é a vez agora (para todos) e o atalho para o relógio (host e dealer da mesa). */
  function tableShotClock(table: SeatedTable) {
    const tableId = game.tables.find((t) => t.number === table.number)?.id;
    const clock = shotClocks.data?.find((c) => c.tableId === tableId);
    const remaining = shotRemainingMs(clock, now);
    const controls = iControl(table);
    if (!controls && remaining === null) return null;
    const label =
      remaining === null
        ? 'Relógio da jogada'
        : `Vez de ${nameOf(clock?.gamePlayerId ?? null)} · ${remaining > 0 ? `${shotSeconds(remaining)}s` : 'fold'}`;
    return controls ? (
      <Button
        title={`${label} ›`}
        variant="secondary"
        compact
        onPress={() =>
          router.push({
            pathname: '/games/[gameId]/table/[tableNumber]',
            params: { gameId: game.id, tableNumber: String(table.number) },
          })
        }
      />
    ) : (
      <AppText variant="label" style={remaining !== null && remaining <= 10_000 ? styles.warning : undefined}>
        {label}
      </AppText>
    );
  }

  /** Sobrou um: o host confirma e o campeão leva o que não foi para quem já caiu. */
  function finishWithChampion(champion: TournamentPlayer) {
    const prizes = championPrizes(resultPlayers(game), prizePool(game), game.settings.prizePercents);
    Alert.alert(
      `Encerrar o torneio?`,
      `${champion.name} é o campeão. Se o último "Caiu" foi engano, desfaça antes em "Já caíram".`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Encerrar',
          onPress: () =>
            finish.mutate([{ gamePlayerId: champion.id, position: 1, prizeCents: prizes.get(champion.id) ?? 0 }], {
              onError: fail,
            }),
        },
      ],
    );
  }

  function openChipCount(gamePlayerId: string) {
    router.push({ pathname: '/games/[gameId]/chips/[gamePlayerId]', params: { gameId: game.id, gamePlayerId } });
  }

  /** Host ou dealer da mesa do jogador: pode lançar a contagem dele. */
  function canLaunchFor(gamePlayerId: string): boolean {
    const table = tables.find((t) => t.seats.some((s) => s.playerId === gamePlayerId));
    return game.status === 'live' && (game.isHost || (!!table && iControl(table)));
  }

  const me = game.myGamePlayerId ? byId.get(game.myGamePlayerId) : undefined;
  // Com a contagem ligada, quem ainda está no torneio pode contar ou corrigir a própria contagem a qualquer hora.
  const canCorrectMine = !!me && chipOn && game.status === 'live' && me.eliminatedPosition === null;
  const myTable = me ? tables.find((t) => t.seats.some((s) => s.playerId === me.id)) : undefined;
  const mySeat = myTable?.seats.find((s) => s.playerId === me?.id)?.seat;
  const totalIn = game.players.reduce((sum, p) => sum + spentCents(p), 0);

  return (
    <Screen>
      <Stack.Screen options={{ title: alive.length > 1 ? `Torneio · ${alive.length} jogando` : 'Torneio' }} />

      {state ? (
        <LevelClock
          state={state}
          canGoBack={state.position > 1}
          onOpenDetails={() => router.push({ pathname: '/games/[gameId]/levels', params: { gameId: game.id } })}
          controls={
            game.isHost
              ? {
                  busy: clock.isPending,
                  onPause: () => clock.mutate({ kind: 'pause' }, { onError: fail }),
                  onResume: () => clock.mutate({ kind: 'resume' }, { onError: fail }),
                  onPrevious: () => clockGoto(state.position - 1, 'Voltar um nível?'),
                  onNext: () => clockGoto(state.position + 1, 'Pular para o próximo?'),
                }
              : undefined
          }
        />
      ) : null}
      {myClock && myRemaining !== null && me ? (
        <Card style={styles.myTurn}>
          <ShotClockDisplay name="você" remainingMs={myRemaining} />
          {myRemaining > 0 ? (
            <Button
              title={`Usar time bank (+${game.settings.shotClock.timeBankSeconds} s) · restam ${Math.max(0, game.settings.shotClock.timeBanks - me.timeBanksUsed)}`}
              disabled={me.timeBanksUsed >= game.settings.shotClock.timeBanks}
              loading={timeBank.isPending}
              onPress={() => timeBank.mutate(me.id, { onError: fail })}
            />
          ) : null}
        </Card>
      ) : null}
      {game.status === 'live' ? (
        <Button
          title={voiceOn ? 'Voz neste celular: ligada' : 'Voz neste celular: desligada'}
          variant="ghost"
          compact
          onPress={() => setVoiceOn(!voiceOn)}
        />
      ) : null}

      {mustCount && me ? (
        <Card style={styles.myTurn}>
          <AppText variant="heading">Hora de contar suas fichas</AppText>
          <AppText variant="caption">Entre uma mão e outra. O jogo não para.</AppText>
          <Button title="Contar minhas fichas" onPress={() => openChipCount(me.id)} />
        </Card>
      ) : null}

      {/* Meu resumo */}
      {me ? (
        <Card>
          {me.eliminatedPosition !== null ? (
            <AppText variant="heading">Você caiu em {me.eliminatedPosition}º</AppText>
          ) : (
            <AppText variant="heading">
              Mesa {myTable?.number ?? '—'} · lugar {mySeat ?? '—'}
            </AppText>
          )}
          <AppText variant="caption">Você gastou (é o que você deve ao host)</AppText>
          <AppText variant="number" style={styles.gold}>
            {formatBRL(spentCents(me))}
          </AppText>
          <AppText variant="caption">
            Buy-in
            {me.buyins.some((b) => b.kind === 'rebuy')
              ? ` + ${me.buyins.filter((b) => b.kind === 'rebuy').length} rebuy(s)`
              : ''}
            {me.buyins.some((b) => b.kind === 'addon') ? ' + add-on' : ''}
          </AppText>
          {canCorrectMine && !mustCount ? (
            <Button
              title={me.chipCount ? 'Corrigir minha contagem' : 'Contar minhas fichas'}
              variant="secondary"
              compact
              onPress={() => openChipCount(me.id)}
            />
          ) : null}
        </Card>
      ) : null}

      {/* Fim do torneio: sobrou um */}
      {game.status === 'live' && alive.length === 1 ? (
        <Card style={styles.alertCard}>
          <AppText variant="heading">Temos um campeão: {alive[0].name}! 🏆</AppText>
          {game.isHost ? (
            <Button title="Encerrar torneio" onPress={() => finishWithChampion(alive[0])} loading={finish.isPending} />
          ) : (
            <AppText variant="caption">Esperando o host encerrar o torneio.</AppText>
          )}
        </Card>
      ) : null}

      {/* Avisos do host: desfazer mesa / mesa final / balanceamento */}
      {tableChange.kind === 'final' ? (
        <Card style={styles.alertCard}>
          <AppText variant="heading">Hora da mesa final!</AppText>
          <AppText>Os {alive.length} que sobraram cabem numa mesa. O app sorteia os lugares de novo na mesa 1.</AppText>
          <Button
            title="Montar a mesa final"
            loading={setSeating.isPending}
            onPress={() =>
              save(
                [
                  drawFinalTable(
                    alive.map((p) => p.id),
                    Math.random,
                  ),
                ],
                'Mesa final montada. Boa sorte!',
              )
            }
          />
        </Card>
      ) : null}
      {tableChange.kind === 'break' ? (
        <Card style={styles.alertCard}>
          <AppText variant="heading">Desfazer a mesa {tableChange.table}</AppText>
          {tableChange.moves.map((m) => (
            <AppText key={m.playerId}>
              {nameOf(m.playerId)} → mesa {m.toTable}, lugar {m.toSeat}
            </AppText>
          ))}
          <Button
            title="Feito"
            loading={setSeating.isPending}
            onPress={() => save(applyMoves(tables, tableChange.moves), `Mesa ${tableChange.table} desfeita.`)}
          />
        </Card>
      ) : null}
      {balance ? (
        <Card style={styles.alertCard}>
          <AppText variant="heading">Balancear as mesas</AppText>
          <AppText>
            Mova {nameOf(balance.playerId)} da mesa {balance.fromTable} para a mesa {balance.toTable}, lugar{' '}
            {balance.toSeat}.
          </AppText>
          <Button
            title="Feito"
            loading={setSeating.isPending}
            onPress={() => save(applyMoves(tables, [balance]), `${nameOf(balance.playerId)} mudou de mesa.`)}
          />
        </Card>
      ) : null}

      <FormMessage message={message?.text} tone={message?.tone} />

      {/* Mesas */}
      {tables.map((table) => {
        const controls = iControl(table);
        const needsDealer = table.number > 1 && !table.dealerId;
        return (
          <Card key={table.number}>
            <View style={styles.row}>
              <AppText variant="heading" style={styles.flex}>
                Mesa {table.number}
              </AppText>
              <AppText variant="caption">{table.seats.length} jogadores</AppText>
            </View>
            {table.number === 1 ? (
              <AppText variant="caption">Dealer: o host</AppText>
            ) : game.isHost ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Escolher o dealer da mesa ${table.number}`}
                onPress={() => chooseDealer(table)}
                style={[styles.dealer, needsDealer && styles.dealerMissing]}
              >
                <AppText variant="label" style={needsDealer ? styles.warning : undefined}>
                  {needsDealer ? 'Escolher o dealer desta mesa' : `Dealer: ${nameOf(table.dealerId)} (trocar)`}
                </AppText>
              </Pressable>
            ) : (
              <AppText variant="caption">
                Dealer: {table.dealerId ? nameOf(table.dealerId) : 'ainda não escolhido'}
              </AppText>
            )}
            {shotOn ? tableShotClock(table) : null}
            {game.isHost && tables.length > 1 && table.number === 1 ? (
              <AppText variant="caption">Para trocar alguém de mesa, toque no nome dele.</AppText>
            ) : null}
            {table.seats.map((seat) => {
              const player = byId.get(seat.playerId);
              if (!player) return null;
              const rebuys = player.buyins.filter((b) => b.kind === 'rebuy').length;
              const isMe = player.id === game.myGamePlayerId;
              const canMove = game.isHost && tables.length > 1 && game.status !== 'finished';
              return (
                <View key={seat.playerId} style={[styles.seat, isMe && styles.seatMe]}>
                  <AppText variant="number" style={styles.seatNumber}>
                    {seat.seat}
                  </AppText>
                  <Pressable
                    style={styles.flex}
                    disabled={!canMove}
                    accessibilityRole={canMove ? 'button' : undefined}
                    accessibilityLabel={canMove ? `Trocar ${player.name} de mesa` : player.name}
                    onPress={() => chooseTable(player, table)}
                  >
                    <AppText variant="label">
                      {player.name}
                      {table.dealerId === player.id ? ' · dealer' : ''}
                    </AppText>
                    {rebuys > 0 ? <AppText variant="caption">{rebuys} rebuy</AppText> : null}
                  </Pressable>
                  {controls && inAddonBreak && !player.buyins.some((b) => b.kind === 'addon') ? (
                    <Button title="Add-on" variant="secondary" compact onPress={() => confirmAddon(player)} />
                  ) : null}
                  {controls && openRebuy && canRebuyMore(game.settings, rebuys) ? (
                    <Button title="Rebuy" variant="secondary" compact onPress={() => confirmRebuy(player)} />
                  ) : null}
                  {controls ? <Button title="Caiu" variant="danger" compact onPress={() => onCaiu(player)} /> : null}
                </View>
              );
            })}
          </Card>
        );
      })}

      {game.status === 'setup' ? (
        game.isHost ? (
          <>
            <Button title="Começar torneio" onPress={startTournament} loading={begin.isPending} />
            <Button
              title="Sortear as mesas de novo"
              variant="secondary"
              onPress={redraw}
              loading={setSeating.isPending}
            />
          </>
        ) : (
          <AppText variant="caption" style={styles.center}>
            Mesas sorteadas. Esperando o host começar o torneio.
          </AppText>
        )
      ) : null}

      {game.status !== 'setup' ? (
        <RankingCard
          enabled={chipOn}
          average={formatStack(average, bigBlind)}
          alive={alive.length}
          rows={ranking.map((r) => ({
            id: r.id,
            name: r.name,
            stack: formatStack(r.chips, bigBlind),
            status: r.status,
            isMe: r.id === game.myGamePlayerId,
            canLaunch: r.id === game.myGamePlayerId ? canCorrectMine : canLaunchFor(r.id),
          }))}
          check={countCheck}
          roundOpen={roundOpen}
          onLaunch={openChipCount}
          footer={
            game.isHost && game.status === 'live' ? (
              editingChipCount ? (
                <>
                  <ChipCountCard
                    value={chipSettings}
                    busy={chipSettingsMutation.isPending}
                    onChange={(value) => chipSettingsMutation.mutate(value, { onError: fail })}
                  />
                  <Button title="Fechar" variant="ghost" compact onPress={() => setEditingChipCount(false)} />
                </>
              ) : (
                <Button
                  title={chipOn ? 'Mudar a contagem de fichas' : 'Ligar a contagem de fichas'}
                  variant="secondary"
                  compact
                  onPress={() => setEditingChipCount(true)}
                />
              )
            ) : null
          }
        />
      ) : null}

      {/* Quem já caiu */}
      {out.length > 0 ? (
        <Card>
          <AppText variant="heading">Já caíram</AppText>
          {out.map((player, i) => (
            <View key={player.id} style={styles.row}>
              <AppText variant="number" style={styles.seatNumber}>
                {player.eliminatedPosition}º
              </AppText>
              <AppText style={styles.flex}>{player.name}</AppText>
              {i === 0 && game.isHost ? (
                <Button title="Desfazer" variant="ghost" compact onPress={() => undoLast(player)} />
              ) : null}
            </View>
          ))}
        </Card>
      ) : null}

      {game.isHost && game.status === 'live' && tables.length === 1 && alive.length >= 2 ? (
        <Button
          title="Encerrar com acordo"
          variant="secondary"
          onPress={() => router.push({ pathname: '/games/[gameId]/deal', params: { gameId: game.id } })}
        />
      ) : null}

      {game.isHost && openRebuy && game.status !== 'finished' ? (
        <Button
          title="Adicionar quem chegou atrasado"
          variant="secondary"
          onPress={() => router.push({ pathname: '/games/[gameId]/late-player', params: { gameId: game.id } })}
        />
      ) : null}

      <Card>
        <AppText variant="heading">Premiação</AppText>
        <AppText variant="caption">Arrecadado até agora (buy-ins, rebuys e add-ons)</AppText>
        <AppText variant="number" style={styles.gold}>
          {formatBRL(totalIn)}
        </AppText>
        {editingPrizes ? (
          <>
            <PrizeEditor percents={editingPrizes} pool={totalIn} onChange={setEditingPrizes} />
            <Button title="Salvar premiação" onPress={savePrizes} loading={prizes.isPending} />
            <Button title="Cancelar" variant="ghost" onPress={() => setEditingPrizes(null)} />
          </>
        ) : (
          <>
            {prizeAmounts(totalIn, game.settings.prizePercents).map((amount, i) => (
              <View key={i} style={styles.row}>
                <AppText style={styles.flex}>
                  {i + 1}º lugar · {game.settings.prizePercents[i]}%
                </AppText>
                <AppText variant="number" style={styles.gold}>
                  {formatBRL(amount)}
                </AppText>
              </View>
            ))}
            {game.isHost ? (
              <Button
                title="Mudar a premiação"
                variant="secondary"
                compact
                onPress={() => setEditingPrizes([...game.settings.prizePercents])}
              />
            ) : null}
          </>
        )}
        <AppText variant="caption">
          {openRebuy
            ? 'Período de rebuy aberto.'
            : inAddonBreak
              ? 'Intervalo do add-on.'
              : 'Período de rebuy encerrado: quem cair é eliminado.'}
        </AppText>
      </Card>

      <DeleteGameButton game={{ ...game, settlements: [] }} label="torneio" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  gold: { color: colors.gold },
  warning: { color: colors.warning },
  alertCard: { borderColor: colors.gold },
  myTurn: { borderColor: colors.primary, gap: spacing.sm },
  dealer: {
    minHeight: minTouchSize,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dealerMissing: { borderColor: colors.warning },
  seat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: minTouchSize,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
  },
  seatMe: { backgroundColor: colors.primarySoft },
  seatNumber: { width: 32, textAlign: 'center', color: colors.textMuted },
});
