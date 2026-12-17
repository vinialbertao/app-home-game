import { Pressable, StyleSheet, View } from 'react-native';

import { blindsText, formatClock, type ClockState } from '@/lib/clock';
import { colors, spacing } from '@/theme';

import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';

type Props = {
  state: ClockState;
  /** Só o host recebe os controles. */
  controls?: {
    onPause: () => void;
    onResume: () => void;
    onPrevious: () => void;
    onNext: () => void;
    busy: boolean;
  };
  canGoBack: boolean;
  /** Toque no relógio: abre a lista de níveis e a distribuição de fichas. */
  onOpenDetails?: () => void;
};

/** Relógio grande do nível: nível, blinds, tempo que falta e o que vem depois. */
export function LevelClock({ state, controls, canGoBack, onOpenDetails }: Props) {
  const { level } = state;
  const almostOver = !state.paused && state.remainingMs <= 60_000;
  const title =
    level.kind === 'level' ? `Nível ${state.levelNumber}` : level.addon ? 'Intervalo · hora do add-on' : 'Intervalo';

  return (
    <Card style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Ver níveis e fichas do torneio"
        disabled={!onOpenDetails}
        onPress={onOpenDetails}
        style={({ pressed }) => [styles.details, pressed && styles.pressed]}
      >
        <View style={styles.row}>
          <AppText variant="label" style={styles.flex}>
            {title}
          </AppText>
          {state.paused ? (
            <AppText variant="label" style={styles.paused}>
              PAUSADO
            </AppText>
          ) : null}
        </View>

        {level.kind === 'level' ? (
          <AppText variant="number" style={styles.blinds} accessibilityLabel={`Blinds ${blindsText(level)}`}>
            {blindsText(level)}
          </AppText>
        ) : level.colorUp ? (
          <AppText style={styles.gold}>{level.colorUp}</AppText>
        ) : null}

        <AppText
          variant="number"
          style={[styles.time, almostOver && styles.timeEnding]}
          accessibilityLabel={`Faltam ${formatClock(state.remainingMs)}`}
        >
          {formatClock(state.remainingMs)}
        </AppText>

        <AppText variant="caption">
          {state.ended
            ? 'Acabaram os níveis da estrutura: o último nível continua.'
            : state.nextLevel
              ? `Próximo: ${blindsText(state.nextLevel)}${state.next?.kind === 'break' ? ' (depois do intervalo)' : ''}`
              : 'Último nível'}
        </AppText>
        {onOpenDetails ? (
          <AppText variant="caption" style={styles.hint}>
            Toque para ver níveis e fichas ›
          </AppText>
        ) : null}
      </Pressable>

      {controls ? (
        <View style={styles.controls}>
          <View style={styles.flex}>
            <Button
              title="Voltar"
              variant="secondary"
              compact
              disabled={!canGoBack || controls.busy}
              onPress={controls.onPrevious}
            />
          </View>
          <View style={styles.flex}>
            <Button
              title={state.paused ? 'Continuar' : 'Pausar'}
              compact
              disabled={controls.busy}
              onPress={state.paused ? controls.onResume : controls.onPause}
            />
          </View>
          <View style={styles.flex}>
            <Button
              title="Pular"
              variant="secondary"
              compact
              disabled={state.ended || controls.busy}
              onPress={controls.onNext}
            />
          </View>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: 'stretch', borderColor: colors.gold },
  details: { gap: spacing.sm },
  pressed: { opacity: 0.7 },
  hint: { textAlign: 'center', color: colors.gold },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1 },
  paused: { color: colors.warning },
  blinds: { fontSize: 30, lineHeight: 36, textAlign: 'center' },
  time: { fontSize: 56, lineHeight: 64, textAlign: 'center', color: colors.gold },
  timeEnding: { color: colors.warning },
  gold: { color: colors.gold, textAlign: 'center' },
  controls: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
});
