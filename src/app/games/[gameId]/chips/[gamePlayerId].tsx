import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  AppText,
  Button,
  Card,
  EmptyState,
  FormMessage,
  GameDeleted,
  LoadingState,
  NumberField,
  Screen,
  SegmentedControl,
  useRememberGroup,
} from '@/components';
import { useNow } from '@/hooks/tournamentAlerts';
import { countedThisRound, currentBigBlind, formatStack, sumByColor } from '@/lib/chipCount';
import { clockState } from '@/lib/clock';
import { formatChipValue } from '@/lib/kit';
import {
  toSeatedTables,
  useReportChips,
  useTournament,
  type TournamentGame,
  type TournamentPlayer,
} from '@/services/tournament';
import { colors, spacing } from '@/theme';

type Mode = 'colors' | 'total';

/** Contagem de fichas do torneio (5c+): o jogador conta as próprias; host e dealer da mesa lançam por ele. */
export default function ChipCountScreen() {
  const { gameId, gamePlayerId } = useLocalSearchParams<{ gameId: string; gamePlayerId: string }>();
  const game = useTournament(gameId);
  const lastGroupId = useRememberGroup(game.data?.groupId);

  if (game.data === null) return <GameDeleted groupId={lastGroupId} label="torneio" />;
  const player = game.data?.players.find((p) => p.id === gamePlayerId);
  if (!game.data || !player) {
    return (
      <Screen>
        <LoadingState error={game.error} onRetry={() => game.refetch()} />
      </Screen>
    );
  }

  const tables = toSeatedTables(game.data);
  const table = tables.find((t) => t.seats.some((s) => s.playerId === player.id));
  const canLaunch =
    player.id === game.data.myGamePlayerId ||
    game.data.isHost ||
    (game.data.myGamePlayerId !== null && table?.dealerId === game.data.myGamePlayerId);
  if (!canLaunch || player.eliminatedPosition !== null || !game.data.settings.chipCount?.enabled) {
    return (
      <Screen>
        <EmptyState
          title="Não dá para contar agora"
          message={
            player.eliminatedPosition !== null
              ? `${player.name} já caiu.`
              : !game.data.settings.chipCount?.enabled
                ? 'A contagem de fichas está desligada neste torneio.'
                : 'Cada um conta as próprias fichas. O dealer da mesa e o host lançam por quem não tem o app.'
          }
          action={<Button title="Voltar" variant="secondary" onPress={() => router.back()} />}
        />
      </Screen>
    );
  }
  return <ChipForm game={game.data} player={player} />;
}

function ChipForm({ game, player }: { game: TournamentGame; player: TournamentPlayer }) {
  const report = useReportChips(game);
  // Já contou nesta rodada: abre com a contagem anterior preenchida, para corrigir só o que errou.
  const previous = countedThisRound(player.chipCount?.countedAt, game.chipRoundStartedAt) ? player.chipCount : null;
  const [mode, setMode] = useState<Mode>(previous && !previous.byColor ? 'total' : 'colors');
  const [counts, setCounts] = useState<Record<string, number | null>>(() =>
    Object.fromEntries((previous?.byColor ?? []).map((c) => [c.color, c.count])),
  );
  const [total, setTotal] = useState<number | null>(previous && !previous.byColor ? previous.chips : null);
  const [error, setError] = useState<string | null>(null);
  const isMine = player.id === game.myGamePlayerId;
  const now = useNow(5000);

  const chips = game.settings.stack;
  const rows = chips.map((c) => ({ color: c.color, value: c.value, count: counts[c.color] ?? 0 }));
  const byColorTotal = sumByColor(rows);
  const value = mode === 'colors' ? byColorTotal : total;

  const state = clockState({
    levels: game.levels,
    currentLevel: game.currentLevel,
    levelStartedAt: game.levelStartedAt ? Date.parse(game.levelStartedAt) : null,
    pausedAt: game.pausedAt ? Date.parse(game.pausedAt) : null,
    now,
  });
  const bigBlind = currentBigBlind(game.levels, state?.position ?? game.currentLevel);

  function save() {
    if (value === null) return setError('Digite quantas fichas você tem.');
    setError(null);
    report.mutate(
      {
        gamePlayerId: player.id,
        chips: value,
        byColor: mode === 'colors' ? rows.map((r) => ({ ...r, count: r.count ?? 0 })) : null,
      },
      { onSuccess: () => router.back(), onError: (e) => setError(e.message) },
    );
  }

  return (
    <Screen
      footer={
        <>
          <View style={styles.totalRow}>
            <AppText variant="caption" style={styles.flex}>
              {isMine ? 'Suas fichas' : `Fichas de ${player.name}`}
            </AppText>
            <AppText variant="number" style={styles.gold}>
              {value === null ? '—' : formatStack(value, bigBlind)}
            </AppText>
          </View>
          <Button title="Enviar contagem" onPress={save} loading={report.isPending} />
        </>
      }
    >
      <Stack.Screen options={{ title: isMine ? 'Minhas fichas' : `Fichas de ${player.name}` }} />
      <AppText muted>Conte entre uma mão e outra: o jogo não para.</AppText>

      <SegmentedControl<Mode>
        accessibilityLabel="Como contar"
        value={mode}
        onChange={(next) => {
          setMode(next);
          setError(null);
        }}
        options={[
          { value: 'colors', label: 'Por cor' },
          { value: 'total', label: 'Total' },
        ]}
      />

      {mode === 'total' ? (
        <Card>
          <NumberField
            label="Quantas fichas, no total?"
            value={total}
            onChange={setTotal}
            placeholder="15000"
            hint="Para quem já fez a conta. Vale no lugar da contagem por cor."
          />
        </Card>
      ) : (
        <>
          <AppText muted>Quantas fichas de cada cor? Deixe em branco a cor que não tem.</AppText>
          {chips.map((chip) => (
            <Card key={chip.color}>
              <NumberField
                label={`${chip.color} (${formatChipValue(chip.value)} cada)`}
                value={counts[chip.color] ?? null}
                onChange={(n) => setCounts((current) => ({ ...current, [chip.color]: n }))}
                placeholder="0"
              />
            </Card>
          ))}
        </>
      )}
      <FormMessage message={error} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  totalRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1 },
  gold: { color: colors.gold },
});
