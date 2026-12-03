import { StyleSheet, View } from 'react-native';

import { formatBRL } from '@/lib/money';
import type { Settlement } from '@/services/games';
import { colors, radius, spacing } from '@/theme';

import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';

/** Uma transferência do acerto (cash ou torneio): valor, Pago/Recebido, Pix e os botões Paguei/Recebi. */
export function TransferCard({
  settlement,
  fromName,
  toName,
  canMarkPaid,
  canMarkReceived,
  isPayer,
  onPix,
  onMark,
  busy,
}: {
  settlement: Settlement;
  fromName: string;
  toName: string;
  canMarkPaid: boolean;
  canMarkReceived: boolean;
  isPayer: boolean;
  onPix: () => void;
  onMark: (field: 'paid' | 'received', value: boolean) => void;
  busy: boolean;
}) {
  const paid = !!settlement.paidAt;
  const received = !!settlement.receivedAt;
  return (
    <Card>
      <View style={styles.line}>
        <AppText variant="label" style={styles.flex}>
          {fromName} → {toName}
        </AppText>
        <AppText variant="number" style={styles.gold}>
          {formatBRL(settlement.amountCents)}
        </AppText>
      </View>
      <View style={styles.badges}>
        <Badge on={paid} label={paid ? 'Pago' : 'Não pago'} />
        <Badge on={received} label={received ? 'Recebido' : 'Não recebido'} />
      </View>
      {!received ? <Button title={isPayer ? 'Pagar com Pix' : 'Ver Pix'} variant="secondary" onPress={onPix} /> : null}
      <View style={styles.actions}>
        {canMarkPaid ? (
          <View style={styles.flex}>
            <Button
              title={paid ? 'Desmarcar pago' : 'Paguei'}
              variant={paid ? 'ghost' : 'primary'}
              compact
              onPress={() => onMark('paid', !paid)}
              disabled={busy}
            />
          </View>
        ) : null}
        {canMarkReceived ? (
          <View style={styles.flex}>
            <Button
              title={received ? 'Desmarcar recebido' : 'Recebi'}
              variant={received ? 'ghost' : 'primary'}
              compact
              onPress={() => onMark('received', !received)}
              disabled={busy}
            />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

export function Badge({ on, label }: { on: boolean; label: string }) {
  return (
    <View style={[styles.badge, on && styles.badgeOn]}>
      <AppText variant="caption" style={on ? styles.win : undefined}>
        {on ? '✓ ' : ''}
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1 },
  win: { color: colors.success },
  gold: { color: colors.gold },
  badges: { flexDirection: 'row', gap: spacing.sm },
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
  },
  badgeOn: { backgroundColor: colors.primarySoft },
  actions: { flexDirection: 'row', gap: spacing.sm },
});
