import { StyleSheet, View } from 'react-native';

import { shotSeconds } from '@/lib/shotClock';
import { colors, spacing } from '@/theme';

import { AppText } from './AppText';

/** Contagem grande do relógio da jogada: verde, laranja nos últimos 10 s e vermelho com "fold" no zero. */
export function ShotClockDisplay({
  name,
  remainingMs,
  size = 'large',
}: {
  name: string;
  remainingMs: number;
  size?: 'large' | 'small';
}) {
  const seconds = shotSeconds(remainingMs);
  const over = remainingMs <= 0;
  const ending = !over && seconds <= 10;
  return (
    <View
      style={styles.box}
      accessibilityLabel={over ? `Tempo esgotado para ${name}` : `${name}, faltam ${seconds} segundos`}
    >
      <AppText variant="label">Vez de {name}</AppText>
      <AppText
        variant="number"
        style={[size === 'large' ? styles.large : styles.small, ending && styles.ending, over && styles.over]}
      >
        {over ? 'FOLD' : `${seconds}s`}
      </AppText>
      {over ? <AppText style={styles.over}>Tempo esgotado: fold</AppText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: spacing.xs },
  large: { fontSize: 72, lineHeight: 80, color: colors.primary },
  small: { fontSize: 28, lineHeight: 34, color: colors.primary },
  ending: { color: colors.warning },
  over: { color: colors.danger },
});
