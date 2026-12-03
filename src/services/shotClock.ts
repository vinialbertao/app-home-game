import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import { serverOffset, type ShotClock } from '@/lib/shotClock';

import { queryClient, queryKeys } from './queryClient';
import { getSupabase } from './supabase';

/**
 * Diferença entre o relógio do servidor e o deste celular (ms). Somada ao "agora" do celular, faz todos os
 * aparelhos contarem o relógio da jogada (e o dos níveis) igual. Pergunta de novo a cada 10 minutos.
 */
export function useServerOffset(): number {
  const query = useQuery({
    queryKey: queryKeys.serverOffset,
    queryFn: async () => {
      const sentAt = Date.now();
      const { data, error } = await getSupabase().rpc('server_time');
      const receivedAt = Date.now();
      if (error || !data) return 0;
      return serverOffset(Date.parse(data), sentAt, receivedAt);
    },
    staleTime: 10 * 60_000,
  });
  return query.data ?? 0;
}

/** Relógios da jogada de todas as mesas do torneio, atualizados na hora pelo tempo real do Supabase. */
export function useShotClocks(gameId: string) {
  const query = useQuery({
    queryKey: queryKeys.shotClocks(gameId),
    queryFn: async (): Promise<ShotClock[]> => {
      const { data, error } = await getSupabase()
        .from('shot_clocks')
        .select('table_id, game_player_id, street, started_at, base_seconds, extra_seconds')
        .eq('game_id', gameId);
      if (error) throw new Error('Não foi possível carregar o relógio da jogada.');
      return data.map((c) => ({
        tableId: c.table_id,
        gamePlayerId: c.game_player_id,
        street: c.street as ShotClock['street'],
        startedAt: c.started_at ? Date.parse(c.started_at) : null,
        baseSeconds: c.base_seconds,
        extraSeconds: c.extra_seconds,
      }));
    },
    // Se o tempo real cair, ainda atualiza a cada 10 s.
    refetchInterval: 10_000,
  });

  useEffect(() => {
    const supabase = getSupabase();
    // Nome único por tela: a tela do torneio e a da mesa ficam abertas juntas, e o Supabase não deixa
    // duas telas se inscreverem no mesmo canal.
    const channel = supabase
      .channel(`shot_clocks:${gameId}:${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'shot_clocks', filter: `game_id=eq.${gameId}` },
        () => queryClient.invalidateQueries({ queryKey: queryKeys.shotClocks(gameId) }),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [gameId]);

  return query;
}

function invalidate(gameId: string) {
  queryClient.invalidateQueries({ queryKey: queryKeys.shotClocks(gameId) });
  queryClient.invalidateQueries({ queryKey: queryKeys.tournament(gameId) });
}

/**
 * Dealer/host: liga o relógio para quem vai agir (`gamePlayerId`) ou para (`null`).
 * `street` troca antes/depois do flop ("Nova mão" = preflop, "Saiu o flop" = postflop).
 */
export function useSetShotClock(gameId: string) {
  return useMutation({
    mutationFn: async ({
      tableId,
      gamePlayerId,
      street,
    }: {
      tableId: string;
      gamePlayerId: string | null;
      street?: 'preflop' | 'postflop';
    }) => {
      const { error } = await getSupabase().rpc('shot_clock_set', {
        p_table_id: tableId,
        p_game_player_id: gamePlayerId,
        ...(street ? { p_street: street } : {}),
      });
      if (error) {
        if (error.message.includes('desligado')) throw new Error('O relógio da jogada está desligado neste torneio.');
        if (error.message.includes('não está nesta mesa')) throw new Error('Esse jogador não está nesta mesa.');
        throw new Error('Só o host ou o dealer desta mesa mexe no relógio.');
      }
    },
    onSuccess: () => invalidate(gameId),
  });
}

/** Time bank (+30 s): o próprio jogador, ou o dealer/host por ele. */
export function useTimeBank(gameId: string) {
  return useMutation({
    mutationFn: async (gamePlayerId: string) => {
      const { error } = await getSupabase().rpc('use_time_bank', { p_game_player_id: gamePlayerId });
      if (error) {
        if (error.message.includes('Acabaram')) throw new Error('Acabaram os time banks.');
        if (error.message.includes('já acabou')) throw new Error('O tempo já acabou.');
        if (error.message.includes('sua vez')) throw new Error('Não é a vez desse jogador.');
        throw new Error('Não foi possível usar o time bank.');
      }
    },
    onSuccess: () => invalidate(gameId),
  });
}
