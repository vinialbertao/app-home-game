import { StyleSheet, View } from 'react-native';

import type { ChipCountSettings } from '@/lib/chipCount';
import { spacing } from '@/theme';

import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { SegmentedControl } from './SegmentedControl';

/**
 * Contagem de fichas (5c+): ligada ou desligada e "contar a cada X níveis" com − e +.
 * Usado na estrutura do torneio e pelo host durante o torneio.
 */
export function ChipCountCard({
  value,
  onChange,
  busy,
}: {
  value: ChipCountSettings;
  onChange: (value: ChipCountSettings) => void;
  busy?: boolean;
}) {
  const every = Math.max(1, value.everyLevels);
  return (
    <Card>
      <AppText variant="heading">Contagem de fichas</AppText>
      <SegmentedControl
        accessibilityLabel="Contagem de fichas"
        options={[
          { value: 'yes', label: 'Ligada' },
          { value: 'no', label: 'Desligada' },
        ]}
        value={value.enabled ? 'yes' : 'no'}
        onChange={(v) => onChange({ ...value, enabled: v === 'yes' })}
      />
      {value.enabled ? (
        <>
          <AppText variant="label">Contar a cada</AppText>
          <View style={styles.stepper}>
            <Button
              title="−"
              variant="secondary"
              compact
              disabled={every <= 1 || busy}
              accessibilityLabel="Menos um nível"
              onPress={() => onChange({ ...value, everyLevels: every - 1 })}
            />
            <AppText variant="number" style={styles.value}>
              {every === 1 ? '1 nível' : `${every} níveis`}
            </AppText>
            <Button
              title="+"
              variant="secondary"
              compact
              disabled={busy}
              accessibilityLabel="Mais um nível"
              onPress={() => onChange({ ...value, everyLevels: every + 1 })}
            />
          </View>
          <AppText variant="caption">
            Na subida de blind, cada jogador conta as próprias fichas no celular, sem pausar o jogo. O app monta o
            ranking e o stack médio.
          </AppText>
        </>
      ) : (
        <AppText variant="caption">Desligada: o torneio mostra só o stack médio e quantos jogadores restam.</AppText>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  value: { flex: 1, textAlign: 'center' },
});
