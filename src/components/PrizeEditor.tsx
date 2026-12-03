import { StyleSheet, View } from 'react-native';

import { formatBRL, type Cents } from '@/lib/money';
import { checkPrizePercents, defaultPrizePercents, prizeAmounts } from '@/lib/prizes';
import { colors, spacing } from '@/theme';

import { AppText } from './AppText';
import { Button } from './Button';
import { NumberField } from './NumberField';

/**
 * Premiação editável: quantos premiados (− / +) e a porcentagem de cada lugar, com o valor ao lado.
 * `note` é o texto de explicação embaixo do título.
 */
export function PrizeEditor({
  percents,
  pool,
  onChange,
  note,
}: {
  percents: number[];
  pool: Cents;
  onChange: (p: number[]) => void;
  note?: string;
}) {
  const problem = checkPrizePercents(percents);
  const amounts = problem ? null : prizeAmounts(pool, percents);
  const setPlaces = (places: number) => onChange(defaultPrizePercents(Math.max(1, places)));

  return (
    <View style={styles.box}>
      {note ? <AppText variant="caption">{note}</AppText> : null}
      <View style={styles.row}>
        <Button title="−" variant="secondary" compact onPress={() => setPlaces(percents.length - 1)} />
        <AppText variant="label" style={styles.flexCenter}>
          {percents.length} {percents.length === 1 ? 'premiado' : 'premiados'}
        </AppText>
        <Button title="+" variant="secondary" compact onPress={() => setPlaces(percents.length + 1)} />
      </View>
      {percents.map((percent, i) => (
        <View key={`${percents.length}-${i}`} style={styles.row}>
          <View style={styles.flex}>
            <NumberField
              label={`${i + 1}º lugar (%)`}
              value={percent}
              onChange={(n) => onChange(percents.map((p, j) => (j === i ? (n ?? 0) : p)))}
            />
          </View>
          <AppText variant="number" style={[styles.gold, styles.prizeValue]}>
            {amounts ? formatBRL(amounts[i]) : '—'}
          </AppText>
        </View>
      ))}
      {problem ? (
        <AppText variant="caption" style={styles.warning}>
          {problem}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1, gap: 2 },
  flexCenter: { flex: 1, textAlign: 'center' },
  gold: { color: colors.gold },
  warning: { color: colors.warning },
  prizeValue: { minWidth: 110, textAlign: 'right', paddingTop: spacing.lg },
});
