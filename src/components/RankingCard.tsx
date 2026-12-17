import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import type { CountCheck, CountStatus } from '@/lib/chipCount';
import { formatChipValue } from '@/lib/kit';
import { colors, spacing } from '@/theme';

import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';

export type RankingRow = {
  id: string;
  name: string;
  /** "15.000 (30 BB)" */
  stack: string;
  status: CountStatus;
  isMe: boolean;
  /** Host ou dealer da mesa dele: pode lançar a contagem. */
  canLaunch: boolean;
};

const STATUS_TEXT: Record<CountStatus, string | null> = {
  fresh: null,
  stale: 'desatualizado',
  never: 'ainda não contou',
};

/** Ranking do torneio (5c+): stack médio, do chip leader ao último, e a conferência para o host. */
export function RankingCard({
  enabled,
  average,
  alive,
  rows,
  check,
  roundOpen,
  onLaunch,
  footer,
}: {
  enabled: boolean;
  /** "6.667 (13 BB)" */
  average: string;
  alive: number;
  rows: RankingRow[];
  /** Só para o host, com uma rodada aberta. */
  check: CountCheck | null;
  roundOpen: boolean;
  onLaunch: (id: string) => void;
  /** Ações do host (mudar a contagem). */
  footer?: ReactNode;
}) {
  return (
    <Card>
      <AppText variant="heading">{enabled ? 'Ranking' : 'Fichas'}</AppText>
      <View style={styles.row}>
        <AppText variant="caption" style={styles.flex}>
          Stack médio · {alive} {alive === 1 ? 'jogador' : 'jogadores'}
        </AppText>
        <AppText variant="number" style={styles.gold}>
          {average}
        </AppText>
      </View>

      {enabled
        ? rows.map((row, i) => (
            <View key={row.id} style={[styles.line, row.isMe && styles.me]}>
              <AppText variant="number" style={styles.position}>
                {i + 1}º
              </AppText>
              <View style={styles.flex}>
                <AppText variant="label">{row.name}</AppText>
                <AppText variant="number">{row.stack}</AppText>
                {STATUS_TEXT[row.status] && roundOpen ? (
                  <AppText variant="caption" style={styles.warning}>
                    {STATUS_TEXT[row.status]}
                  </AppText>
                ) : null}
              </View>
              {row.canLaunch ? (
                <Button
                  title={row.isMe ? 'Corrigir' : 'Lançar'}
                  variant="ghost"
                  compact
                  accessibilityLabel={row.isMe ? 'Corrigir minha contagem' : `Lançar a contagem de ${row.name}`}
                  onPress={() => onLaunch(row.id)}
                />
              ) : null}
            </View>
          ))
        : null}

      {enabled && !roundOpen ? (
        <AppText variant="caption">Antes da primeira contagem, cada um aparece com as fichas que recebeu.</AppText>
      ) : null}
      {check ? (
        check.complete ? (
          <AppText variant="label" style={check.difference === 0 ? styles.ok : styles.warning}>
            {check.difference === 0
              ? 'Contagem confere ✓'
              : `Diferença de ${formatChipValue(Math.abs(check.difference))} fichas (${check.difference > 0 ? 'sobrando' : 'faltando'})`}
          </AppText>
        ) : (
          <AppText variant="caption">
            Contaram {check.counted} de {check.counted + check.missing}. A conferência sai quando todos mandarem.
          </AppText>
        )
      ) : null}
      {footer}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs },
  me: { backgroundColor: colors.primarySoft },
  flex: { flex: 1 },
  position: { width: 36, textAlign: 'center', color: colors.textMuted },
  gold: { color: colors.gold },
  warning: { color: colors.warning },
  ok: { color: colors.primary },
});
