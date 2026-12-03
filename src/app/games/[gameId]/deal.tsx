import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import {
  AppText,
  Button,
  Card,
  EmptyState,
  FormMessage,
  GameDeleted,
  LoadingState,
  MoneyField,
  Screen,
  useRememberGroup,
} from '@/components';
import { estimateStacks } from '@/lib/chipCount';
import { formatChipValue } from '@/lib/kit';
import { formatBRL, type Cents } from '@/lib/money';
import { buildResult, checkResult, poolForAlive, splitByChips, splitEqual } from '@/lib/tournamentResult';
import {
  prizePool,
  resultPlayers,
  toChipPlayers,
  useFinishTournament,
  useTournament,
  type TournamentGame,
} from '@/services/tournament';
import { colors, spacing } from '@/theme';

/**
 * Acordo na mesa final (5d): o host digita quanto cada um que sobrou leva. O total não muda (o que não foi para
 * quem já caiu). Atalhos: dividir igual e proporcional às fichas (com a contagem de fichas ligada).
 */
export default function DealScreen() {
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
  if (!game.data.isHost || game.data.status !== 'live') {
    return (
      <Screen>
        <EmptyState title="Só o host fecha o acordo" message="O acordo é na mesa final, com o torneio em andamento." />
      </Screen>
    );
  }
  return <DealForm game={game.data} />;
}

function DealForm({ game }: { game: TournamentGame }) {
  const finish = useFinishTournament(game);
  const players = resultPlayers(game);
  const alive = players.filter((p) => p.eliminatedPosition === null);
  const pool = prizePool(game);
  const toSplit = poolForAlive(pool, game.settings.prizePercents, players);
  const [values, setValues] = useState<Record<string, Cents | null>>({});
  // Muda quando um atalho preenche os campos, para eles mostrarem os valores novos.
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const chipOn = !!game.settings.chipCount?.enabled;
  const stacks = chipOn
    ? estimateStacks(toChipPlayers(game.players.filter((p) => p.eliminatedPosition === null)), null)
    : [];

  const typed = alive.reduce((sum, p) => sum + (values[p.id] ?? 0), 0);
  const left = toSplit - typed;

  function fill(amounts: Cents[]) {
    setValues(Object.fromEntries(alive.map((p, i) => [p.id, amounts[i] ?? 0])));
    setVersion((v) => v + 1);
    setError(null);
  }

  function save() {
    const prizes = new Map(alive.map((p) => [p.id, values[p.id] ?? 0]));
    const rows = buildResult(players, pool, game.settings.prizePercents, prizes);
    const problem = checkResult(rows, pool);
    if (problem) return setError(left !== 0 ? `Faltam ${formatBRL(left)} para fechar o total.` : problem);
    setError(null);
    const lines = rows
      .filter((r) => alive.some((a) => a.id === r.id))
      .map((r) => `${r.position}º ${r.name}: ${formatBRL(r.prizeCents)}`)
      .join('\n');
    Alert.alert('Encerrar com este acordo?', lines, [
      { text: 'Voltar', style: 'cancel' },
      {
        text: 'Encerrar',
        onPress: () =>
          finish.mutate(
            rows
              .filter((r) => alive.some((a) => a.id === r.id))
              .map((r) => ({ gamePlayerId: r.id, position: r.position, prizeCents: r.prizeCents })),
            {
              // A tela do torneio vê que terminou e abre o resultado no lugar dela.
              onSuccess: () => router.back(),
              onError: (e) => setError(e.message),
            },
          ),
      },
    ]);
  }

  return (
    <Screen footer={<Button title="Encerrar com acordo" onPress={save} loading={finish.isPending} />}>
      <Card>
        <AppText variant="caption">Para dividir entre os {alive.length} que sobraram</AppText>
        <AppText variant="number" style={styles.gold}>
          {formatBRL(toSplit)}
        </AppText>
        <AppText variant="caption">Quem já caiu fica com o prêmio da posição. Quem levar mais fica em 1º.</AppText>
      </Card>

      <View style={styles.row}>
        <View style={styles.flex}>
          <Button title="Dividir igual" variant="secondary" onPress={() => fill(splitEqual(toSplit, alive.length))} />
        </View>
        {chipOn ? (
          <View style={styles.flex}>
            <Button
              title="Pelas fichas"
              variant="secondary"
              onPress={() =>
                fill(
                  splitByChips(
                    toSplit,
                    alive.map((p) => stacks.find((s) => s.id === p.id)?.chips ?? 0),
                  ),
                )
              }
            />
          </View>
        ) : null}
      </View>

      {alive.map((p) => (
        <Card key={`${p.id}-${version}`}>
          <MoneyField
            label={p.name}
            value={values[p.id] ?? null}
            onChange={(v) => setValues((current) => ({ ...current, [p.id]: v }))}
            placeholder="0"
            hint={chipOn ? `Fichas: ${formatChipValue(stacks.find((s) => s.id === p.id)?.chips ?? 0)}` : undefined}
          />
        </Card>
      ))}

      <AppText variant="label" style={left === 0 ? styles.ok : styles.warning}>
        {left === 0 ? 'Fecha o total ✓' : left > 0 ? `Faltam ${formatBRL(left)}` : `Passou ${formatBRL(-left)}`}
      </AppText>
      <FormMessage message={error} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md },
  flex: { flex: 1 },
  gold: { color: colors.gold },
  ok: { color: colors.primary },
  warning: { color: colors.warning },
});
