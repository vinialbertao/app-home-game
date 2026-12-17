import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, Button, Card, GameDeleted, LoadingState, Screen, useRememberGroup } from '@/components';
import { useNow } from '@/hooks/tournamentAlerts';
import { blindsText, clockState, levelTimeline, type TimelineRow } from '@/lib/clock';
import { formatChipValue } from '@/lib/kit';
import { formatBRL } from '@/lib/money';
import { stackRows, type StackChip } from '@/lib/structure';
import { entryStacks } from '@/lib/tournament';
import { useServerOffset } from '@/services/shotClock';
import { useTournament, type TournamentGame } from '@/services/tournament';
import { colors, radius, spacing } from '@/theme';

/** Níveis e fichas do torneio em jogo (abre ao tocar no relógio): lista de níveis e o que vale cada entrada. */
export default function TournamentLevelsScreen() {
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
  return <LevelsAndChips game={game.data} />;
}

function LevelsAndChips({ game }: { game: TournamentGame }) {
  const offset = useServerOffset();
  const now = useNow(5000) + offset;
  const [showPast, setShowPast] = useState(false);

  const state = clockState({
    levels: game.levels,
    currentLevel: game.currentLevel,
    levelStartedAt: game.levelStartedAt ? Date.parse(game.levelStartedAt) : null,
    pausedAt: game.pausedAt ? Date.parse(game.pausedAt) : null,
    now,
  });
  const timeline = levelTimeline(game.levels, state?.position ?? game.currentLevel);
  const past = timeline.filter((r) => r.status === 'past');
  const visible = showPast ? timeline : timeline.filter((r) => r.status !== 'past');

  const { settings } = game;
  const stack = stackRows(settings.stack);
  const entries = entryStacks(settings);

  return (
    <Screen>
      {/* Níveis: o atual no topo; os que já passaram ficam escondidos até pedir */}
      <Card>
        <AppText variant="heading">Níveis</AppText>
        {past.length ? (
          <Button
            title={showPast ? 'Esconder os que já passaram' : `Ver os ${past.length} que já passaram`}
            variant="ghost"
            compact
            onPress={() => setShowPast(!showPast)}
          />
        ) : null}
        {visible.map((row) => (
          <LevelLine key={row.position} row={row} />
        ))}
      </Card>

      {/* Fichas e valores de cada entrada */}
      <Card>
        <AppText variant="heading">Stack inicial</AppText>
        <ChipRows stack={settings.stack} />
        <AppText variant="caption">Buy-in {formatBRL(settings.buyinCents)}</AppText>
      </Card>

      <Card>
        <AppText variant="heading">Rebuy</AppText>
        {settings.rebuy.enabled ? (
          <>
            <AppText>
              {formatBRL(settings.buyinCents)} · {formatChipValue(stack.total)} em fichas (o mesmo do stack inicial)
            </AppText>
            <ChipRows stack={entries.rebuy} />
            <AppText variant="caption">
              {settings.rebuy.maxPerPlayer === null
                ? 'Sem limite por pessoa'
                : `Até ${settings.rebuy.maxPerPlayer} por pessoa`}
              {settings.rebuy.untilLevel !== null
                ? `. Rebuy e atrasados até o nível ${settings.rebuy.untilLevel} e o intervalo do add-on.`
                : '.'}
            </AppText>
          </>
        ) : (
          <AppText variant="caption">Este torneio não tem rebuy.</AppText>
        )}
      </Card>

      <Card>
        <AppText variant="heading">Add-on</AppText>
        {settings.addon.enabled ? (
          <>
            <AppText>
              {formatBRL(settings.addon.cents)} · {formatChipValue(settings.addon.chips)} em fichas
            </AppText>
            {entries.addon ? <ChipRows stack={entries.addon} /> : null}
            <AppText variant="caption">Um por pessoa, só no intervalo do add-on.</AppText>
          </>
        ) : (
          <AppText variant="caption">Este torneio não tem add-on.</AppText>
        )}
      </Card>
    </Screen>
  );
}

/** Fichas por cor ("8 × 25 = 200") e o total. */
function ChipRows({ stack }: { stack: StackChip[] }) {
  const { rows, total } = stackRows(stack);
  return (
    <>
      {rows.map((chip) => (
        <View key={`${chip.color}-${chip.value}`} style={styles.chipRow}>
          <AppText style={styles.flex}>
            {chip.color} ({formatChipValue(chip.value)})
          </AppText>
          <AppText variant="number">
            {chip.count} × {formatChipValue(chip.value)} = {formatChipValue(chip.total)}
          </AppText>
        </View>
      ))}
      <View style={[styles.chipRow, styles.totalRow]}>
        <AppText variant="label" style={styles.flex}>
          Total
        </AppText>
        <AppText variant="number" style={styles.gold}>
          {formatChipValue(total)}
        </AppText>
      </View>
    </>
  );
}

function LevelLine({ row }: { row: TimelineRow }) {
  const { level } = row;
  const current = row.status === 'current';
  const title = level.kind === 'level' ? `Nível ${row.levelNumber}` : level.addon ? 'Intervalo · add-on' : 'Intervalo';
  return (
    <View
      style={[styles.line, current && styles.current, row.status === 'past' && styles.past]}
      accessibilityLabel={`${title}${current ? ', agora' : ''}`}
    >
      <View style={styles.flex}>
        <AppText variant="label" style={current ? styles.gold : undefined}>
          {title}
          {current ? ' · agora' : ''}
        </AppText>
        {level.kind === 'level' ? (
          <AppText variant="number">{blindsText(level)}</AppText>
        ) : level.colorUp ? (
          <AppText variant="caption">{level.colorUp}</AppText>
        ) : null}
      </View>
      <AppText variant="caption">{level.minutes} min</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gold: { color: colors.gold },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  current: { borderColor: colors.gold, backgroundColor: colors.surfaceRaised },
  past: { opacity: 0.5 },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  totalRow: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
});
