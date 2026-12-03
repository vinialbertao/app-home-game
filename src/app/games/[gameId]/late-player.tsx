import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { AppText, Button, Card, EmptyState, FormMessage, LoadingState, Screen, TextField } from '@/components';
import { formatBRL } from '@/lib/money';
import { useMembers, usePlayers } from '@/services/players';
import { useAddLatePlayer, useTournament, type TournamentGame } from '@/services/tournament';
import { spacing } from '@/theme';

/** Quem chegou atrasado (só com o rebuy aberto): alguém da lista do grupo ou um nome novo. */
export default function LatePlayerScreen() {
  const { gameId } = useLocalSearchParams<{ gameId: string }>();
  const game = useTournament(gameId);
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

  function confirm(label: string, who: { playerId: string } | { name: string } | { profileId: string }) {
    Alert.alert(
      `Adicionar ${label}?`,
      `Entra com o buy-in de ${formatBRL(game.settings.buyinCents)} e senta na mesa com menos gente.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Adicionar',
          onPress: () =>
            add.mutate(who, {
              onSuccess: () => router.back(),
              onError: (e) => setError(e.message),
            }),
        },
      ],
    );
  }

  return (
    <Screen>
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
