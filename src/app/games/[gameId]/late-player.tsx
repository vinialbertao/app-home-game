import { router, useLocalSearchParams } from 'expo-router';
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
  Screen,
  SegmentedControl,
  TextField,
  useRememberGroup,
} from '@/components';
import { formatBRL } from '@/lib/money';
import { smallestTables } from '@/lib/seating';
import { useMembers, usePlayers } from '@/services/players';
import { toSeatedTables, useAddLatePlayer, useTournament, type TournamentGame } from '@/services/tournament';
import { spacing } from '@/theme';

/** Quem chegou atrasado (só com o rebuy aberto): alguém da lista do grupo ou um nome novo. */
export default function LatePlayerScreen() {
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
  return <LatePlayer game={game.data} />;
}

function LatePlayer({ game }: { game: TournamentGame }) {
  const players = usePlayers(game.groupId);
  const members = useMembers(game.groupId);
  const add = useAddLatePlayer(game);
  const [name, setName] = useState('');
  // Começa na mesa com menos gente; o host pode trocar (e escolhe quando estão empatadas).
  const least = smallestTables(toSeatedTables(game));
  const [table, setTable] = useState<string>(String(least[0] ?? 1));
  const [error, setError] = useState<string | null>(null);

  if (!game.isHost) {
    return (
      <Screen>
        <EmptyState title="Só o host adiciona jogadores" message="Peça para o host do torneio." />
      </Screen>
    );
  }

  const inGame = new Set(game.players.map((p) => p.playerId));
  const available = (players.data ?? []).filter((p) => p.active && !inGame.has(p.id));
  // Entraram pelo convite e ainda não têm nome na lista.
  const linked = new Set((players.data ?? []).map((p) => p.profileId).filter(Boolean));
  const withoutName = (members.data ?? []).filter((m) => !linked.has(m.userId));

  const tableNumber = game.tables.length > 0 ? Number(table) : null;

  function confirm(label: string, who: { playerId: string } | { name: string } | { profileId: string }) {
    Alert.alert(
      `Adicionar ${label}?`,
      `Entra com o buy-in de ${formatBRL(game.settings.buyinCents)} e senta na mesa ${tableNumber ?? 1}.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Adicionar',
          onPress: () =>
            add.mutate(
              { ...who, tableNumber },
              {
                onSuccess: () => router.back(),
                onError: (e) => setError(e.message),
              },
            ),
        },
      ],
    );
  }

  return (
    <Screen>
      {game.tables.length > 1 ? (
        <Card>
          <AppText variant="heading">Em qual mesa?</AppText>
          <SegmentedControl
            accessibilityLabel="Mesa de quem chegou"
            options={game.tables.map((t) => ({
              value: String(t.number),
              label: `Mesa ${t.number} (${t.seats.length})`,
            }))}
            value={table}
            onChange={setTable}
          />
          <AppText variant="caption">
            {least.length > 1
              ? 'As mesas estão com o mesmo número de jogadores: escolha onde ele senta.'
              : `A mesa ${least[0]} tem menos gente, por isso já vem marcada. Pode trocar.`}
          </AppText>
        </Card>
      ) : null}
      {withoutName.length > 0 ? (
        <View style={styles.section}>
          <AppText variant="heading">Entraram pelo convite</AppText>
          <AppText variant="caption">Ainda sem nome na lista: o app cria o nome já ligado à conta.</AppText>
          {withoutName.map((member) => (
            <Card
              key={member.userId}
              accessibilityLabel={`Adicionar ${member.displayName}`}
              onPress={() => confirm(member.displayName, { profileId: member.userId })}
            >
              <AppText variant="label">{member.displayName}</AppText>
              <AppText variant="caption">{member.publicId}</AppText>
            </Card>
          ))}
        </View>
      ) : null}

      <View style={styles.section}>
        <AppText variant="heading">Da lista do grupo</AppText>
        {players.isLoading ? <LoadingState /> : null}
        {available.length === 0 && !players.isLoading ? (
          <AppText variant="caption">Todo mundo da lista já está no torneio.</AppText>
        ) : null}
        {available.map((player) => (
          <Card
            key={player.id}
            accessibilityLabel={`Adicionar ${player.name}`}
            onPress={() => confirm(player.name, { playerId: player.id })}
          >
            <AppText variant="label">{player.name}</AppText>
          </Card>
        ))}
      </View>

      <Card>
        <AppText variant="heading">Não é do grupo</AppText>
        <TextField
          label="Nome"
          value={name}
          onChangeText={setName}
          placeholder="Nome de quem chegou"
          maxLength={60}
          hint="O nome entra na lista de jogadores do grupo."
        />
        <Button
          title="Adicionar"
          loading={add.isPending}
          onPress={() => {
            if (!name.trim()) return setError('Digite o nome.');
            confirm(name.trim(), { name: name.trim() });
          }}
        />
      </Card>
      <FormMessage message={error} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
});
