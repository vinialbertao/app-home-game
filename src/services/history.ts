import { useQuery } from '@tanstack/react-query';

import { historyNet } from '@/lib/history';
import type { Cents } from '@/lib/money';

import { queryKeys } from './queryClient';
import { useUserId } from './session';
import { getSupabase } from './supabase';

export type HistoryEntry = {
  gameId: string;
  type: 'cash' | 'tournament';
  groupName: string;
  date: string;
  /** Posição no torneio (null no cash ou se não jogou). */
  position: number | null;
  playerCount: number;
  netCents: Cents;
};

/** Meus jogos encerrados (cash e torneio), do mais novo para o mais antigo, com o saldo de cada um. */
export function useMyHistory() {
  const userId = useUserId();
  return useQuery({
    queryKey: queryKeys.myHistory,
    queryFn: async (): Promise<HistoryEntry[]> => {
      const supabase = getSupabase();
      const mine = await supabase.from('players').select('id').eq('profile_id', userId);
      if (mine.error) throw new Error('Não foi possível carregar o histórico.');
      const ids = mine.data.map((p) => p.id);
      if (ids.length === 0) return [];

      const list = ids.join(',');
      const [played, transfers] = await Promise.all([
        supabase.from('game_players').select('game_id, finish_position').in('player_id', ids),
        supabase
          .from('settlements')
          .select('game_id, from_player_id, to_player_id, amount_cents')
          .or(`from_player_id.in.(${list}),to_player_id.in.(${list})`),
      ]);
      if (played.error || transfers.error) throw new Error('Não foi possível carregar o histórico.');

      const gameIds = [...new Set([...played.data.map((g) => g.game_id), ...transfers.data.map((t) => t.game_id)])];
      if (gameIds.length === 0) return [];
      const games = await supabase
        .from('games')
        .select('id, type, started_at, finished_at, created_at, groups(name), game_players(count)')
        .in('id', gameIds)
        .eq('status', 'finished')
        .order('finished_at', { ascending: false })
        .limit(50);
      if (games.error) throw new Error('Não foi possível carregar o histórico.');

      const net = historyNet(
        transfers.data.map((t) => ({
          gameId: t.game_id,
          fromPlayerId: t.from_player_id,
          toPlayerId: t.to_player_id,
          amountCents: t.amount_cents,
        })),
        new Set(ids),
      );
      return games.data.map((g) => ({
        gameId: g.id,
        type: g.type as HistoryEntry['type'],
        groupName: g.groups?.name ?? 'Grupo',
        date: g.finished_at ?? g.started_at ?? g.created_at,
        position: played.data.find((p) => p.game_id === g.id)?.finish_position ?? null,
        playerCount: g.game_players[0]?.count ?? 0,
        netCents: net.get(g.id) ?? 0,
      }));
    },
  });
}
