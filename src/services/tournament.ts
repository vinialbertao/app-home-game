import { useMutation, useQuery } from '@tanstack/react-query';

import type { ChipCountSettings, ChipPlayer } from '@/lib/chipCount';
import type { Cents } from '@/lib/money';
import { drawSeats, seatAt, type SeatedTable } from '@/lib/seating';
import type { StackChip, StructureLevel } from '@/lib/structure';
import type { TournamentDraft, TournamentSettings } from '@/lib/tournament';
import type { ResultPlayer } from '@/lib/tournamentResult';

import type { Json } from './database.types';
import type { BuyinEntry, GameStatus } from './games';
import { queryClient, queryKeys } from './queryClient';
import { useUserId } from './session';
import { fromRows, levelRows, type LevelRow } from './structures';
import { getSupabase } from './supabase';

/** Configurações do torneio guardadas no jogo (as da estrutura + lugares por mesa). */
export type TournamentGameSettings = TournamentSettings & { maxSeats: number };

export type TournamentPlayer = {
  /** id em game_players */
  id: string;
  playerId: string;
  name: string;
  profileId: string | null;
  /** Buy-in, rebuys e add-on, com as fichas de cada um. */
  buyins: (BuyinEntry & { chips: number })[];
  /** Última contagem de fichas (5c+), ou null se nunca contou. */
  chipCount: { chips: number; countedAt: string; byColor: StackChip[] | null } | null;
  /** Posição final de quem já caiu (14º, 13º...), ou null se ainda está no torneio. */
  eliminatedPosition: number | null;
  timeBanksUsed: number;
};

export type TournamentTable = {
  id: string;
  number: number;
  dealerGamePlayerId: string | null;
  seats: { seat: number; gamePlayerId: string }[];
};

export type TournamentGame = {
  id: string;
  groupId: string;
  status: GameStatus;
  hostId: string | null;
  isHost: boolean;
  myGamePlayerId: string | null;
  settings: TournamentGameSettings;
  levels: StructureLevel[];
  /** Posição na lista de níveis (contando intervalos), 1 = primeiro. null = ainda não começou. */
  currentLevel: number | null;
  levelStartedAt: string | null;
  pausedAt: string | null;
  /** Rodada de contagem de fichas aberta (0 = nenhuma) e quando começou. */
  chipRound: number;
  chipRoundStartedAt: string | null;
  players: TournamentPlayer[];
  /** Só as mesas em jogo, em ordem. */
  tables: TournamentTable[];
};

/** null = o torneio foi excluído (some na hora para quem estiver com ele aberto). */
async function fetchTournament(gameId: string, userId: string): Promise<TournamentGame | null> {
  const supabase = getSupabase();
  const { data: game, error } = await supabase
    .from('games')
    .select(
      'id, group_id, type, status, host_id, settings, structure_id, current_level, level_started_at, paused_at, chip_round, chip_round_started_at',
    )
    .eq('id', gameId)
    .maybeSingle();
  if (error) throw new Error('Não foi possível abrir o torneio.');
  if (!game) {
    gameGone();
    return null;
  }

  const [levels, players, buyins, eliminations, tables, seats, stacks] = await Promise.all([
    supabase
      .from('levels')
      .select('position, is_break, small_blind, big_blind, ante, duration_minutes, color_up')
      .eq('structure_id', game.structure_id ?? ''),
    supabase
      .from('game_players')
      .select('id, player_id, time_banks_used, players(name, profile_id)')
      .eq('game_id', gameId)
      .order('created_at'),
    supabase
      .from('buyins')
      .select('id, game_player_id, kind, amount_cents, chips, created_at')
      .eq('game_id', gameId)
      .order('created_at'),
    supabase.from('eliminations').select('game_player_id, position').eq('game_id', gameId),
    supabase
      .from('tables')
      .select('id, number, dealer_game_player_id')
      .eq('game_id', gameId)
      .eq('active', true)
      .order('number'),
    supabase.from('seats').select('table_id, seat_number, game_player_id').eq('game_id', gameId),
    supabase.from('chip_stacks').select('game_player_id, chips, counted_at, by_color').eq('game_id', gameId),
  ]);
  for (const result of [levels, players, buyins, eliminations, tables, seats, stacks]) {
    if (result.error) throw new Error('Não foi possível carregar o torneio.');
  }

  const settings = game.settings as unknown as TournamentGameSettings;
  const list: TournamentPlayer[] = players.data!.map((gp) => ({
    id: gp.id,
    playerId: gp.player_id,
    name: gp.players?.name ?? 'Jogador',
    profileId: gp.players?.profile_id ?? null,
    buyins: buyins
      .data!.filter((b) => b.game_player_id === gp.id)
      .map((b) => ({
        id: b.id,
        kind: b.kind as BuyinEntry['kind'],
        amountCents: b.amount_cents,
        chips: b.chips ?? 0,
        createdAt: b.created_at,
      })),
    chipCount: (() => {
      const stack = stacks.data!.find((c) => c.game_player_id === gp.id);
      return stack
        ? {
            chips: stack.chips,
            countedAt: stack.counted_at,
            byColor: (stack.by_color as unknown as StackChip[] | null) ?? null,
          }
        : null;
    })(),
    eliminatedPosition: eliminations.data!.find((e) => e.game_player_id === gp.id)?.position ?? null,
    timeBanksUsed: gp.time_banks_used,
  }));

  return {
    id: game.id,
    groupId: game.group_id,
    status: game.status as GameStatus,
    hostId: game.host_id,
    isHost: game.host_id === userId,
    myGamePlayerId: list.find((p) => p.profileId === userId)?.id ?? null,
    settings: { ...settings, maxSeats: settings.maxSeats ?? 9 },
    levels: fromRows(levels.data as LevelRow[], settings),
    currentLevel: game.current_level,
    levelStartedAt: game.level_started_at,
    pausedAt: game.paused_at,
    chipRound: game.chip_round,
    chipRoundStartedAt: game.chip_round_started_at,
    players: list,
    tables: tables.data!.map((t) => ({
      id: t.id,
      number: t.number,
      dealerGamePlayerId: t.dealer_game_player_id,
      seats: seats
        .data!.filter((s) => s.table_id === t.id)
        .map((s) => ({ seat: s.seat_number, gamePlayerId: s.game_player_id }))
        .sort((a, b) => a.seat - b.seat),
    })),
  };
}

/** Torneio completo. Atualiza a cada 3 s para todo mundo (host e dealers mexem nas mesas); encerrado, a cada 10 s. */
export function useTournament(gameId: string) {
  const userId = useUserId();
  return useQuery({
    queryKey: queryKeys.tournament(gameId),
    queryFn: () => fetchTournament(gameId, userId),
    // Encerrado: mais devagar (só para ver se o host reabriu).
    refetchInterval: (query) =>
      query.state.data === null ? false : query.state.data?.status === 'finished' ? 10_000 : 3000,
  });
}

/** O jogo foi excluído: atualiza as listas de jogos dos grupos (o "Retomar" some). */
export function gameGone() {
  queryClient.invalidateQueries({ queryKey: ['group-games'] });
  queryClient.invalidateQueries({ queryKey: ['group-settlements'] });
}

/** Mesas do torneio no formato das funções de `src/lib/seating` (ids de game_players). */
export function toSeatedTables(game: TournamentGame): SeatedTable[] {
  return game.tables.map((t) => ({
    number: t.number,
    dealerId: t.dealerGamePlayerId,
    seats: t.seats.map((s) => ({ seat: s.seat, playerId: s.gamePlayerId })),
  }));
}

function seatingPayload(tables: SeatedTable[]): Json {
  return tables.map((t) => ({
    number: t.number,
    dealer: t.dealerId,
    seats: t.seats.map((s) => ({ seat: s.seat, game_player_id: s.playerId })),
  }));
}

async function setSeating(gameId: string, tables: SeatedTable[]) {
  const { error } = await getSupabase().rpc('set_seating', { p_game_id: gameId, p_tables: seatingPayload(tables) });
  if (error) throw new Error('Não foi possível salvar as mesas. Só o host mexe nas mesas.');
}

/**
 * Recarrega o torneio e a lista de jogos do grupo. Devolve a promessa: no `onSuccess` de uma gravação, a gravação
 * só termina quando os dados novos chegam (senão a tela ainda vê o dado antigo e pode gravar de novo).
 */
function invalidate(game: { id: string; groupId: string }) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.tournament(game.id) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.groupGames(game.groupId) }),
  ]);
}

type StartInput = {
  groupId: string;
  kitId: string;
  name: string;
  draft: TournamentDraft;
  playerIds: string[];
  maxSeats: number;
  /** Jogador da lista ligado à conta do host (vai para a mesa 1), se ele estiver jogando. */
  hostPlayerId: string | null;
};

/** Cria o torneio (estrutura copiada, buy-ins) e já sorteia as mesas. Devolve o id do jogo. */
export function useStartTournament() {
  return useMutation({
    mutationFn: async (input: StartInput): Promise<string> => {
      const supabase = getSupabase();
      const settings: TournamentGameSettings = {
        ...input.draft.settings,
        players: input.playerIds.length,
        maxSeats: input.maxSeats,
      };
      const { data: gameId, error } = await supabase.rpc('start_tournament', {
        p_group_id: input.groupId,
        p_name: input.name,
        p_settings: settings as unknown as Json,
        p_levels: levelRows(input.draft.levels) as unknown as Json,
        p_kit_id: input.kitId,
        p_player_ids: input.playerIds,
      });
      if (error) throw new Error('Não foi possível criar o torneio.');

      const { data: gamePlayers, error: playersError } = await supabase
        .from('game_players')
        .select('id, player_id')
        .eq('game_id', gameId);
      if (playersError) throw new Error('Torneio criado, mas não foi possível sortear as mesas.');
      const hostGamePlayer = gamePlayers.find((gp) => gp.player_id === input.hostPlayerId)?.id ?? null;
      const tables = drawSeats({
        playerIds: gamePlayers.map((gp) => gp.id),
        hostPlayerId: hostGamePlayer,
        maxSeats: input.maxSeats,
        random: Math.random,
      });
      await setSeating(gameId, tables);
      return gameId;
    },
    onSuccess: (_id, input) => queryClient.invalidateQueries({ queryKey: queryKeys.groupGames(input.groupId) }),
  });
}

/** Troca os lugares de uma vez (sorteio de novo, balanceamento, desfazer mesa, mesa final, dealer). */
export function useSetSeating(game: { id: string; groupId: string }) {
  return useMutation({
    mutationFn: (tables: SeatedTable[]) => setSeating(game.id, tables),
    onSuccess: () => invalidate(game),
  });
}

export type BustedResult = { result: 'rebuy' } | { result: 'eliminated'; position: number };

const BUSTED_ERRORS: [string, string][] = [
  ['Limite de rebuys', 'Esse jogador já fez o máximo de rebuys.'],
  ['período de rebuy', 'O período de rebuy já acabou.'],
  ['já foi eliminado', 'Esse jogador já tinha caído.'],
  ['Só sobrou', 'Só sobrou o campeão.'],
  ['Só o host ou o dealer', 'Só o host ou o dealer da mesa desse jogador.'],
];

/** "Caiu": rebuy (no período de rebuy) ou eliminação. Host ou dealer da mesa do jogador. */
export function usePlayerBusted(game: { id: string; groupId: string }) {
  return useMutation({
    mutationFn: async ({ gamePlayerId, rebuy }: { gamePlayerId: string; rebuy: boolean }): Promise<BustedResult> => {
      const { data, error } = await getSupabase().rpc('player_busted', {
        p_game_player_id: gamePlayerId,
        p_rebuy: rebuy,
      });
      if (error) {
        const known = BUSTED_ERRORS.find(([needle]) => error.message.includes(needle));
        throw new Error(known ? known[1] : 'Não foi possível registrar. Tente de novo.');
      }
      return data as unknown as BustedResult;
    },
    onSuccess: () => invalidate(game),
  });
}

/** Desfaz a última eliminação e senta o jogador de volta (lugares já calculados pela tela). */
export function useUndoElimination(game: { id: string; groupId: string }) {
  return useMutation({
    mutationFn: async ({ gamePlayerId, tables }: { gamePlayerId: string; tables: SeatedTable[] }) => {
      const { error } = await getSupabase().rpc('undo_elimination', { p_game_player_id: gamePlayerId });
      if (error) throw new Error('Só dá para desfazer a última eliminação.');
      await setSeating(game.id, tables);
    },
    onSuccess: () => invalidate(game),
  });
}

/** Jogadores no formato de `src/lib/chipCount` (fichas que entraram + última contagem). */
export function toChipPlayers(players: TournamentPlayer[]): ChipPlayer[] {
  return players.map((p) => ({
    id: p.id,
    name: p.name,
    entries: p.buyins.map((b) => ({ chips: b.chips, createdAt: b.createdAt })),
    count: p.chipCount,
  }));
}

/** Total arrecadado (buy-ins, rebuys e add-ons de todos): é o total dos prêmios. */
export function prizePool(game: Pick<TournamentGame, 'players'>): Cents {
  return game.players.reduce((sum, p) => sum + spentCents(p), 0);
}

/** Jogadores no formato de `src/lib/tournamentResult`. */
export function resultPlayers(game: Pick<TournamentGame, 'players'>): ResultPlayer[] {
  return game.players.map((p) => ({
    id: p.id,
    playerId: p.playerId,
    name: p.name,
    spentCents: spentCents(p),
    eliminatedPosition: p.eliminatedPosition,
  }));
}

/** Quanto o jogador já gastou no torneio (buy-in + rebuys + add-on): é o que ele deve ao host. */
export function spentCents(player: Pick<TournamentPlayer, 'buyins'>): Cents {
  return player.buyins.reduce((sum, b) => sum + b.amountCents, 0);
}

/** "Começar torneio": o host confirma as mesas; o nível 1 começa agora (o relógio da 5c conta a partir daqui). */
export function useBeginTournament(game: { id: string; groupId: string }) {
  return useMutation({
    mutationFn: async () => {
      const now = new Date().toISOString();
      const { data, error } = await getSupabase()
        .from('games')
        .update({ status: 'live', started_at: now, current_level: 1, level_started_at: now, paused_at: null })
        .eq('id', game.id)
        .eq('status', 'setup')
        .select('id');
      if (error || !data?.length) throw new Error('Não foi possível começar. Só o host começa o torneio.');
    },
    onSuccess: () => invalidate(game),
  });
}

type ClockAction =
  | { kind: 'pause' }
  | { kind: 'resume' }
  /** Vai para a posição `position` da lista (pular, voltar), começando agora. */
  | { kind: 'goto'; position: number }
  /** Grava a posição que o relógio já calculou (o tempo acabou e passou para o próximo). */
  | { kind: 'sync'; position: number; startedAt: number };

/** Controles do relógio dos níveis (só o host). O relógio é sempre calculado a partir do que fica no banco. */
export function useClockControl(game: Pick<TournamentGame, 'id' | 'groupId' | 'pausedAt' | 'levelStartedAt'>) {
  return useMutation({
    mutationFn: async (action: ClockAction) => {
      const now = Date.now();
      let changes: { current_level?: number; level_started_at?: string; paused_at?: string | null };
      if (action.kind === 'pause') {
        changes = { paused_at: new Date(now).toISOString() };
      } else if (action.kind === 'resume') {
        // O tempo parado não conta: o começo do nível anda para frente o quanto ficou pausado.
        const pausedFor = game.pausedAt ? now - Date.parse(game.pausedAt) : 0;
        const started = game.levelStartedAt ? Date.parse(game.levelStartedAt) + pausedFor : now;
        changes = { paused_at: null, level_started_at: new Date(started).toISOString() };
      } else if (action.kind === 'goto') {
        changes = {
          current_level: action.position,
          level_started_at: new Date(now).toISOString(),
          paused_at: game.pausedAt ? new Date(now).toISOString() : null,
        };
      } else {
        changes = { current_level: action.position, level_started_at: new Date(action.startedAt).toISOString() };
      }
      const { data, error } = await getSupabase().from('games').update(changes).eq('id', game.id).select('id');
      if (error || !data?.length) throw new Error('Só o host mexe no relógio.');
    },
    onSuccess: () => invalidate(game),
  });
}

/** Add-on (só no intervalo do add-on, um por pessoa). Host ou dealer da mesa do jogador. */
export function useRegisterAddon(game: { id: string; groupId: string }) {
  return useMutation({
    mutationFn: async (gamePlayerId: string) => {
      const { error } = await getSupabase().rpc('register_addon', { p_game_player_id: gamePlayerId });
      if (error) {
        if (error.message.includes('já fez o add-on')) throw new Error('Esse jogador já fez o add-on.');
        if (error.message.includes('intervalo do add-on')) throw new Error('O add-on é só no intervalo do add-on.');
        throw new Error('Não foi possível registrar o add-on.');
      }
    },
    onSuccess: () => invalidate(game),
  });
}

export type LatePlayerInput = ({ playerId: string } | { name: string } | { profileId: string }) & {
  /** Mesa escolhida pelo host; null = a com menos gente. */
  tableNumber: number | null;
};

/**
 * Atrasado: alguém da lista do grupo (playerId), quem entrou pelo convite e ainda não tem nome (profileId: o nome
 * é criado com o nome da conta, já ligado a ela) ou um nome novo (name). Senta na mesa escolhida pelo host.
 */
export function useAddLatePlayer(game: TournamentGame) {
  return useMutation({
    mutationFn: async (who: LatePlayerInput) => {
      // Confere a mesa antes de cobrar o buy-in.
      const check = seatAt(toSeatedTables(game), 'novo', who.tableNumber, game.settings.maxSeats);
      if ('error' in check) throw new Error(check.error);
      const args =
        'playerId' in who
          ? { p_game_id: game.id, p_player_id: who.playerId }
          : 'profileId' in who
            ? { p_game_id: game.id, p_profile_id: who.profileId }
            : { p_game_id: game.id, p_name: who.name };
      const { data: gamePlayerId, error } = await getSupabase().rpc('add_late_player', args);
      if (error) {
        if (error.message.includes('Não entra mais'))
          throw new Error('O período de rebuy acabou: não entra mais ninguém.');
        if (error.message.includes('já está no torneio')) throw new Error('Esse jogador já está no torneio.');
        throw new Error('Não foi possível adicionar o jogador.');
      }
      const seated = seatAt(toSeatedTables(game), gamePlayerId, who.tableNumber, game.settings.maxSeats);
      if ('error' in seated) throw new Error(`Jogador adicionado, mas ${seated.error.toLowerCase()}`);
      await setSeating(game.id, seated.tables);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.players(game.groupId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.members(game.groupId) });
      return invalidate(game);
    },
  });
}

/** Muda as porcentagens da premiação durante o torneio (só o host). */
export function useUpdatePrizePercents(game: TournamentGame) {
  return useMutation({
    mutationFn: async (prizePercents: number[]) => {
      const settings = { ...game.settings, prizePercents } as unknown as Json;
      const { data, error } = await getSupabase().from('games').update({ settings }).eq('id', game.id).select('id');
      if (error || !data?.length) throw new Error('Só o host muda a premiação.');
    },
    onSuccess: () => invalidate(game),
  });
}

/** Lança a contagem de fichas de um jogador (ele mesmo, o dealer da mesa dele ou o host). */
export function useReportChips(game: { id: string; groupId: string }) {
  return useMutation({
    mutationFn: async ({
      gamePlayerId,
      chips,
      byColor,
    }: {
      gamePlayerId: string;
      chips: number;
      byColor: { color: string; value: number; count: number }[] | null;
    }) => {
      const { error } = await getSupabase().rpc('report_chips', {
        p_game_player_id: gamePlayerId,
        p_chips: chips,
        ...(byColor ? { p_by_color: byColor as unknown as Json } : {}),
      });
      if (error) {
        if (error.message.includes('desligada')) throw new Error('A contagem de fichas está desligada.');
        if (error.message.includes('já caiu')) throw new Error('Esse jogador já caiu.');
        if (error.message.includes('inválida')) throw new Error('Confira a quantidade de fichas.');
        throw new Error('Só o próprio jogador, o dealer da mesa dele ou o host lança a contagem.');
      }
    },
    onSuccess: () => invalidate(game),
  });
}

/**
 * Celular do host: abre (ou fecha) a rodada de contagem quando o nível chega nela. Os outros celulares só leem.
 * started = agora; rodada 0 = nenhuma aberta.
 */
export function useSyncChipRound(game: { id: string; groupId: string }) {
  return useMutation({
    mutationFn: async (round: number) => {
      const { error } = await getSupabase()
        .from('games')
        .update({ chip_round: round, chip_round_started_at: round > 0 ? new Date().toISOString() : null })
        .eq('id', game.id);
      if (error) throw new Error('Não foi possível abrir a contagem de fichas.');
    },
    onSuccess: () => invalidate(game),
  });
}

/** Host liga, desliga ou muda "contar a cada X níveis" no meio do torneio. */
export function useUpdateChipCountSettings(game: TournamentGame) {
  return useMutation({
    mutationFn: async (chipCount: ChipCountSettings) => {
      const settings = { ...game.settings, chipCount } as unknown as Json;
      const { data, error } = await getSupabase().from('games').update({ settings }).eq('id', game.id).select('id');
      if (error || !data?.length) throw new Error('Só o host muda a contagem de fichas.');
    },
    onSuccess: () => invalidate(game),
  });
}

/**
 * Encerra o torneio (só o host). `alive` = quem ainda está no torneio, com posição e prêmio: sem acordo é só o
 * campeão. O banco confere os prêmios e grava o acerto via host.
 */
export function useFinishTournament(game: { id: string; groupId: string }) {
  return useMutation({
    mutationFn: async (alive: { gamePlayerId: string; position: number; prizeCents: Cents }[]) => {
      const { error } = await getSupabase().rpc('finish_tournament', {
        p_game_id: game.id,
        p_alive: alive.map((a) => ({
          game_player_id: a.gamePlayerId,
          position: a.position,
          prize_cents: a.prizeCents,
        })) as unknown as Json,
      });
      if (error) {
        if (error.message.includes('soma dos prêmios'))
          throw new Error('A soma dos prêmios precisa ser igual ao total arrecadado.');
        if (error.message.includes('todos os jogadores'))
          throw new Error('Alguém caiu ou voltou enquanto isso. Confira e tente de novo.');
        if (error.message.includes('Só o host')) throw new Error('Só o host encerra o torneio.');
        throw new Error('Não foi possível encerrar o torneio.');
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.game(game.id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.groupSettlements(game.groupId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.players(game.groupId) });
      queryClient.invalidateQueries({ queryKey: ['my-history'] });
      return invalidate(game);
    },
  });
}

/** Reabre o torneio (só o host, enquanto ninguém marcou pagamento). */
export function useReopenTournament(game: { id: string; groupId: string }) {
  return useMutation({
    mutationFn: async () => {
      const { error } = await getSupabase().rpc('reopen_tournament', { p_game_id: game.id });
      if (error) {
        if (error.message.includes('pagamento')) throw new Error('Alguém já marcou pagamento: não dá para reabrir.');
        throw new Error('Só o host reabre o torneio.');
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.game(game.id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.groupSettlements(game.groupId) });
      queryClient.invalidateQueries({ queryKey: ['my-history'] });
      return invalidate(game);
    },
  });
}
