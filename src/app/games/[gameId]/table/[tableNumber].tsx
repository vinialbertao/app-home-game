import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  AppText,
  Button,
  Card,
  EmptyState,
  FormMessage,
  GameDeleted,
  LoadingState,
  Screen,
  ShotClockDisplay,
  useRememberGroup,
} from '@/components';
import { useKeepScreenOn, useNow, useOnChange, vibrate } from '@/hooks/tournamentAlerts';
import { blindsText, clockState } from '@/lib/clock';
import { shotClockOn, shotRemainingMs, shotSeconds } from '@/lib/shotClock';
import { useServerOffset, useSetShotClock, useShotClocks, useTimeBank } from '@/services/shotClock';
import { useTournament, type TournamentGame } from '@/services/tournament';
import { colors, minTouchSize, radius, spacing } from '@/theme';

/**
 * Relógio da jogada de uma mesa (host e dealer daquela mesa). Toque em quem vai agir para começar a contar;
 * "Saiu o flop" passa para o tempo de depois do flop; "Nova mão" volta para o de antes do flop.
 */
export default function TableClockScreen() {
  const { gameId, tableNumber } = useLocalSearchParams<{ gameId: string; tableNumber: string }>();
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
  return <TableClock game={game.data} tableNumber={Number(tableNumber)} />;
}

function TableClock({ game, tableNumber }: { game: TournamentGame; tableNumber: number }) {
  const clocks = useShotClocks(game.id);
  const setClock = useSetShotClock(game.id);
  const timeBank = useTimeBank(game.id);
  const offset = useServerOffset();
  const now = useNow(250) + offset;
  const [error, setError] = useState<string | null>(null);

  const table = game.tables.find((t) => t.number === tableNumber);
  const controls =
    !!table && (game.isHost || (game.myGamePlayerId !== null && table.dealerGamePlayerId === game.myGamePlayerId));
  useKeepScreenOn(controls && game.status === 'live');

  const clock = table ? clocks.data?.find((c) => c.tableId === table.id) : undefined;
  const remaining = shotRemainingMs(clock, now);
  const acting = clock?.gamePlayerId ? game.players.find((p) => p.id === clock.gamePlayerId) : undefined;

  // Vibra nos últimos 10 s e no zero.
  const stage = remaining === null ? 'off' : remaining <= 0 ? 'over' : shotSeconds(remaining) <= 10 ? 'ending' : 'on';
  useOnChange(`${clock?.gamePlayerId ?? ''}-${stage}`, () => {
    if (stage === 'ending') vibrate('warning');
    if (stage === 'over') vibrate('level');
  });

  if (!table) {
    return (
      <Screen>
        <EmptyState title="Mesa não encontrada" message="Ela pode ter sido desfeita. Volte para o torneio." />
      </Screen>
    );
  }
  if (!controls) {
    return (
      <Screen>
        <EmptyState
          title="Só o dealer desta mesa"
          message="O relógio da jogada é controlado pelo dealer e pelo host."
        />
      </Screen>
    );
  }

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
  const on = state ? shotClockOn(game.settings.shotClock, state.levelNumber) : false;
  const street = clock?.street ?? 'preflop';
  const sc = game.settings.shotClock;
  const fail = (e: Error) => setError(e.message);

  const start = (gamePlayerId: string | null, nextStreet?: 'preflop' | 'postflop') => {
    setError(null);
    setClock.mutate({ tableId: table.id, gamePlayerId, street: nextStreet }, { onError: fail });
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: `Relógio · Mesa ${table.number}` }} />

      {state?.level.kind === 'level' ? (
        <AppText variant="caption" style={styles.center}>
          Nível {state.levelNumber} · {blindsText(state.level)}
        </AppText>
      ) : null}

      {!on ? (
        <Card>
          <AppText variant="heading">Relógio da jogada parado</AppText>
          <AppText>
            {!sc.enabled
              ? 'O relógio da jogada está desligado neste torneio.'
              : state?.levelNumber === null
                ? 'É intervalo: o relógio volta no próximo nível.'
                : `Ele começa no nível ${sc.fromLevel}.`}
          </AppText>
        </Card>
      ) : (
        <>
          <Card style={styles.clockCard}>
            {acting && remaining !== null ? (
              <ShotClockDisplay name={acting.name} remainingMs={remaining} />
            ) : (
              <AppText style={styles.center}>Toque em quem vai agir para começar a contar.</AppText>
            )}
            <AppText variant="caption" style={styles.center}>
              {street === 'preflop'
                ? `Antes do flop · ${sc.preflopSeconds} s`
                : `Depois do flop · ${sc.postflopSeconds} s`}
            </AppText>
            {acting && remaining !== null && remaining > 0 ? (
              <Button
                title={`Time bank por ele (+${sc.timeBankSeconds} s) · restam ${Math.max(0, sc.timeBanks - acting.timeBanksUsed)}`}
                variant="secondary"
                disabled={acting.timeBanksUsed >= sc.timeBanks}
                loading={timeBank.isPending}
                onPress={() => timeBank.mutate(acting.id, { onError: fail })}
              />
            ) : null}
          </Card>

          <View style={styles.row}>
            <View style={styles.flex}>
              <Button title="Nova mão" variant="secondary" onPress={() => start(null, 'preflop')} />
            </View>
            <View style={styles.flex}>
              <Button
                title="Saiu o flop"
                variant="secondary"
                disabled={street === 'postflop'}
                onPress={() => start(null, 'postflop')}
              />
            </View>
            <View style={styles.flex}>
              <Button title="Parar" variant="ghost" disabled={!acting} onPress={() => start(null)} />
            </View>
          </View>

          <FormMessage message={error} />

          <AppText variant="heading">Quem vai agir?</AppText>
          {table.seats.map((seat) => {
            const player = game.players.find((p) => p.id === seat.gamePlayerId);
            if (!player) return null;
            const isActing = clock?.gamePlayerId === player.id;
            const left = Math.max(0, sc.timeBanks - player.timeBanksUsed);
            return (
              <Pressable
                key={seat.gamePlayerId}
                accessibilityRole="button"
                accessibilityLabel={`Começar o relógio para ${player.name}`}
                onPress={() => start(player.id)}
                style={[styles.seat, isActing && styles.seatActing]}
              >
                <AppText variant="number" style={styles.seatNumber}>
                  {seat.seat}
                </AppText>
                <AppText variant="label" style={styles.flex}>
                  {player.name}
                </AppText>
                <AppText variant="caption">
                  {left} time bank{left === 1 ? '' : 's'}
                </AppText>
              </Pressable>
            );
          })}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  row: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
  clockCard: { borderColor: colors.primary, gap: spacing.sm },
  seat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: minTouchSize + 8,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  seatActing: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  seatNumber: { width: 32, textAlign: 'center', color: colors.textMuted },
});
