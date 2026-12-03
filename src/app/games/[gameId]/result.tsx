import { Redirect, router, Stack, useLocalSearchParams } from 'expo-router';
import { Alert, Share, StyleSheet, View } from 'react-native';

import {
  AppText,
  Button,
  Card,
  DeleteGameButton,
  FormMessage,
  GameDeleted,
  LoadingState,
  Screen,
  TransferCard,
  useRememberGroup,
} from '@/components';
import { formatBRL } from '@/lib/money';
import { buildTournamentSummary, type ResultRow } from '@/lib/tournamentResult';
import { useCashGame, useMarkSettlement, type CashGame } from '@/services/games';
import { useGroup } from '@/services/groups';
import { useUserId } from '@/services/session';
import { useReopenTournament, useTournament } from '@/services/tournament';
import { colors, spacing } from '@/theme';

function signed(cents: number): string {
  if (cents > 0) return `+${formatBRL(cents)}`;
  if (cents < 0) return `−${formatBRL(-cents)}`;
  return formatBRL(0);
}

function dateLabel(iso: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Resultado do torneio (5d): classificação, prêmios, saldo e o acerto via host (Pix, Paguei/Recebi). */
export default function TournamentResultScreen() {
  const { gameId } = useLocalSearchParams<{ gameId: string }>();
  const game = useCashGame(gameId);
  const tournament = useTournament(gameId);
  const lastGroupId = useRememberGroup(game.data?.groupId);

  if (game.data === null) return <GameDeleted groupId={lastGroupId} label="torneio" />;
  if (!game.data) {
    return (
      <Screen>
        <LoadingState error={game.error} onRetry={() => game.refetch()} />
      </Screen>
    );
  }
  // Mesma fonte da tela do torneio (useTournament) para decidir se terminou: assim uma não manda para a outra em
  // vai e volta quando o host reabre.
  const status = tournament.data?.status ?? game.data.status;
  if (status !== 'finished') {
    return <Redirect href={{ pathname: '/games/[gameId]/tournament', params: { gameId } }} />;
  }
  const leftAlive = tournament.data ? tournament.data.players.filter((p) => p.eliminatedPosition === null).length : 1;
  return <ResultView game={game.data} deal={leftAlive > 1} />;
}

function ResultView({ game, deal }: { game: CashGame; deal: boolean }) {
  const userId = useUserId();
  const group = useGroup(game.groupId);
  const mark = useMarkSettlement(game.groupId, game.id);
  const reopen = useReopenTournament(game);

  const rows: ResultRow[] = game.players
    .map((p) => {
      const spent = p.buyins.reduce((sum, b) => sum + b.amountCents, 0);
      return {
        id: p.id,
        playerId: p.playerId,
        name: p.name,
        position: p.finishPosition ?? game.players.length,
        prizeCents: p.prizeCents,
        spentCents: spent,
        netCents: p.prizeCents - spent,
      };
    })
    .sort((a, b) => a.position - b.position);
  const byPlayerId = new Map(game.parties.map((p) => [p.playerId, p]));
  const nameOf = (playerId: string) => byPlayerId.get(playerId)?.name ?? 'Jogador';
  const isMe = (playerId: string) => byPlayerId.get(playerId)?.profileId === userId;
  const host = game.parties.find((p) => p.profileId === game.hostId);
  const anyMarked = game.settlements.some((s) => s.paidAt || s.receivedAt);
  const allDone = game.settlements.every((s) => s.paidAt && s.receivedAt);
  const total = rows.reduce((sum, r) => sum + r.prizeCents, 0);

  async function shareSummary() {
    await Share.share({
      message: buildTournamentSummary({
        groupName: group.data?.name ?? 'Grupo',
        dateLabel: dateLabel(game.startedAt),
        rows,
        transfers: game.settlements.map((s) => ({
          fromPlayerId: s.fromPlayerId,
          toPlayerId: s.toPlayerId,
          amountCents: s.amountCents,
        })),
        hostName: host?.name ?? 'host',
        nameOf,
        deal,
      }),
    });
  }

  function confirmReopen() {
    Alert.alert(
      'Reabrir o torneio?',
      'O resultado e o acerto são desfeitos e o torneio volta como estava (o relógio fica pausado). Só dá enquanto ninguém marcou pagamento.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Reabrir',
          onPress: () =>
            reopen.mutate(undefined, {
              onSuccess: () => router.replace({ pathname: '/games/[gameId]/tournament', params: { gameId: game.id } }),
            }),
        },
      ],
    );
  }

  return (
    <Screen
      footer={
        <>
          <Button
            title="Voltar para o grupo"
            variant={allDone ? 'primary' : 'secondary'}
            onPress={() => router.dismissTo({ pathname: '/groups/[groupId]', params: { groupId: game.groupId } })}
          />
          <Button title="Mandar resultado no WhatsApp" variant="secondary" onPress={shareSummary} />
          {game.isHost && !anyMarked ? (
            <Button title="Reabrir torneio" variant="ghost" onPress={confirmReopen} loading={reopen.isPending} />
          ) : null}
        </>
      }
    >
      <Stack.Screen options={{ title: `Resultado · ${dateLabel(game.startedAt)}` }} />

      {rows[0] ? (
        <Card style={styles.champion}>
          <AppText variant="caption">{deal ? 'Primeiro lugar (com acordo na mesa final)' : 'Campeão'}</AppText>
          <AppText variant="heading">🏆 {rows[0].name}</AppText>
          <AppText variant="number" style={styles.gold}>
            {formatBRL(rows[0].prizeCents)}
          </AppText>
        </Card>
      ) : null}

      <Card>
        <AppText variant="heading">Classificação</AppText>
        <AppText variant="caption">Prêmios somando {formatBRL(total)}. Saldo = prêmio − o que cada um gastou.</AppText>
        {rows.map((r) => (
          <View key={r.id} style={styles.line}>
            <AppText variant="number" style={styles.position}>
              {r.position}º
            </AppText>
            <View style={styles.flex}>
              <AppText variant="label">{r.name}</AppText>
              <AppText variant="caption">
                {r.prizeCents > 0 ? `Prêmio ${formatBRL(r.prizeCents)} · ` : ''}gastou {formatBRL(r.spentCents)}
              </AppText>
            </View>
            <AppText variant="number" style={r.netCents > 0 ? styles.win : r.netCents < 0 ? styles.loss : undefined}>
              {signed(r.netCents)}
            </AppText>
          </View>
        ))}
      </Card>

      <View style={styles.section}>
        <AppText variant="heading">Acerto com o host{host ? ` (${host.name})` : ''}</AppText>
        {game.settlements.length === 0 ? (
          <AppText muted>Ninguém deve nada. 🤝</AppText>
        ) : (
          <AppText variant="caption">
            {allDone
              ? 'Tudo pago e recebido. ✓'
              : 'Quem ficou negativo paga o host; o host paga quem ficou positivo. Quem paga toca em “Paguei”; quem recebe confere e toca em “Recebi”.'}
          </AppText>
        )}
        {game.settlements.map((s) => (
          <TransferCard
            key={s.id}
            settlement={s}
            fromName={nameOf(s.fromPlayerId)}
            toName={nameOf(s.toPlayerId)}
            canMarkPaid={game.isHost || isMe(s.fromPlayerId)}
            canMarkReceived={game.isHost || isMe(s.toPlayerId)}
            isPayer={isMe(s.fromPlayerId)}
            onPix={() =>
              router.push({
                pathname: '/games/[gameId]/pix/[settlementId]',
                params: { gameId: game.id, settlementId: s.id },
              })
            }
            onMark={(field, value) => mark.mutate({ settlementId: s.id, field, value })}
            busy={mark.isPending}
          />
        ))}
      </View>

      <FormMessage message={mark.error?.message ?? reopen.error?.message} />
      <DeleteGameButton game={game} label="torneio" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs },
  flex: { flex: 1 },
  position: { width: 36, textAlign: 'center', color: colors.textMuted },
  champion: { borderColor: colors.gold, alignItems: 'center', gap: spacing.xs },
  win: { color: colors.success },
  loss: { color: colors.danger },
  gold: { color: colors.gold },
});
