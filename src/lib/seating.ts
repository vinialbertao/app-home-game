/**
 * Mesas do torneio: sorteio dos lugares, balanceamento, desfazer mesa e mesa final.
 * Funções puras: o sorteio recebe a função `random` (Math.random no app, uma fixa nos testes).
 */

export type Seat = { seat: number; playerId: string };

/** Uma mesa em jogo. `dealerId` = jogador que é o dealer (na mesa 1 é sempre o host, então fica null). */
export type SeatedTable = { number: number; seats: Seat[]; dealerId: string | null };

export type Random = () => number;

export const DEFAULT_MAX_SEATS = 9;

/** Tamanho de cada mesa: o mínimo de mesas que cabe, dividindo por igual (17 → [9, 8]; 16 → [8, 8]). */
export function tableSizes(players: number, maxSeats = DEFAULT_MAX_SEATS): number[] {
  if (players <= 0) return [];
  const tables = Math.ceil(players / maxSeats);
  const base = Math.floor(players / tables);
  const extra = players % tables;
  return Array.from({ length: tables }, (_, i) => base + (i < extra ? 1 : 0));
}

/** Embaralha (Fisher–Yates) sem mexer na lista original. */
export function shuffle<T>(items: readonly T[], random: Random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Sorteia os lugares. O host (se estiver jogando) vai para a mesa 1, que é a dele.
 * Cada mesa recebe os lugares 1, 2, 3... em ordem sorteada.
 */
export function drawSeats({
  playerIds,
  hostPlayerId,
  maxSeats = DEFAULT_MAX_SEATS,
  random,
}: {
  playerIds: string[];
  hostPlayerId: string | null;
  maxSeats?: number;
  random: Random;
}): SeatedTable[] {
  const sizes = tableSizes(playerIds.length, maxSeats);
  const hostPlays = hostPlayerId !== null && playerIds.includes(hostPlayerId);
  const others = shuffle(
    playerIds.filter((id) => !(hostPlays && id === hostPlayerId)),
    random,
  );
  let next = 0;
  return sizes.map((size, i) => {
    const members =
      i === 0 && hostPlays ? [hostPlayerId, ...others.slice(next, next + size - 1)] : others.slice(next, next + size);
    next += i === 0 && hostPlays ? size - 1 : size;
    const order = shuffle(members, random);
    return { number: i + 1, seats: order.map((playerId, s) => ({ seat: s + 1, playerId })), dealerId: null };
  });
}

/** Menor lugar livre da mesa (até `maxSeats`), ou null se está cheia. */
export function freeSeat(table: SeatedTable, maxSeats = DEFAULT_MAX_SEATS): number | null {
  const taken = new Set(table.seats.map((s) => s.seat));
  for (let seat = 1; seat <= maxSeats; seat++) if (!taken.has(seat)) return seat;
  return null;
}

export type Move = { playerId: string; fromTable: number; toTable: number; toSeat: number };

/** Quem pode trocar de mesa: ninguém que seja dealer nem o host. */
function movable(table: SeatedTable, hostPlayerId: string | null): string[] {
  return table.seats.map((s) => s.playerId).filter((id) => id !== table.dealerId && id !== hostPlayerId);
}

/**
 * Balanceamento: se a maior mesa tem 2 ou mais jogadores a mais que a menor, sorteia alguém da maior
 * (nunca o dealer nem o host) para o menor lugar livre da menor. null = está equilibrado.
 */
export function planBalance(
  tables: SeatedTable[],
  {
    hostPlayerId = null,
    maxSeats = DEFAULT_MAX_SEATS,
    random,
  }: { hostPlayerId?: string | null; maxSeats?: number; random: Random },
): Move | null {
  if (tables.length < 2) return null;
  const bySize = [...tables].sort((a, b) => a.seats.length - b.seats.length || a.number - b.number);
  const smallest = bySize[0];
  const largest = bySize[bySize.length - 1];
  if (largest.seats.length - smallest.seats.length < 2) return null;
  const candidates = movable(largest, hostPlayerId);
  const toSeat = freeSeat(smallest, maxSeats);
  if (candidates.length === 0 || toSeat === null) return null;
  const playerId = candidates[Math.floor(random() * candidates.length)];
  return { playerId, fromTable: largest.number, toTable: smallest.number, toSeat };
}

export type TableChange =
  | { kind: 'none' }
  /** Todos cabem numa mesa: junta e sorteia de novo na mesa 1. */
  | { kind: 'final' }
  /** Dá para ter uma mesa a menos: desfaz a mesa `table` e manda cada um para um lugar livre das outras. */
  | { kind: 'break'; table: number; moves: Move[] };

/**
 * Quando quem sobrou cabe em menos mesas, desfaz uma: a de número mais alto (a mesa 1 é a do host).
 * Os jogadores dela vão para as mesas com menos gente, um por vez, em ordem sorteada.
 */
export function planTableChange(
  tables: SeatedTable[],
  { maxSeats = DEFAULT_MAX_SEATS, random }: { maxSeats?: number; random: Random },
): TableChange {
  const remaining = tables.reduce((sum, t) => sum + t.seats.length, 0);
  if (tables.length < 2 || remaining > (tables.length - 1) * maxSeats) return { kind: 'none' };
  if (tables.length === 2 || remaining <= maxSeats) return { kind: 'final' };

  const broken = tables.reduce((a, b) => (b.number > a.number ? b : a));
  const others = tables.filter((t) => t.number !== broken.number).map((t) => ({ ...t, seats: [...t.seats] }));
  const moves: Move[] = [];
  for (const playerId of shuffle(
    broken.seats.map((s) => s.playerId),
    random,
  )) {
    const target = others.reduce((a, b) => (b.seats.length < a.seats.length ? b : a));
    const toSeat = freeSeat(target, maxSeats);
    if (toSeat === null) return { kind: 'none' };
    target.seats.push({ seat: toSeat, playerId });
    moves.push({ playerId, fromTable: broken.number, toTable: target.number, toSeat });
  }
  return { kind: 'break', table: broken.number, moves };
}

/** Mesa final: todos os que sobraram na mesa 1, lugares sorteados de novo. */
export function drawFinalTable(playerIds: string[], random: Random): SeatedTable {
  return {
    number: 1,
    seats: shuffle(playerIds, random).map((playerId, i) => ({ seat: i + 1, playerId })),
    dealerId: null,
  };
}

/** Gerador pseudoaleatório com semente (para testes e para repetir um sorteio). */
export function seededRandom(seed: number): Random {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 1_000_000) / 1_000_000;
  };
}

/** Aplica uma mudança de mesa (balanceamento ou desfazer mesa). */
export function applyMoves(tables: SeatedTable[], moves: Move[]): SeatedTable[] {
  let result = tables.map((t) => ({ ...t, seats: [...t.seats] }));
  for (const move of moves) {
    result = result.map((t) => {
      if (t.number === move.fromTable) return { ...t, seats: t.seats.filter((s) => s.playerId !== move.playerId) };
      if (t.number === move.toTable)
        return { ...t, seats: [...t.seats, { seat: move.toSeat, playerId: move.playerId }] };
      return t;
    });
  }
  return result
    .filter((t) => t.seats.length > 0)
    .map((t) => ({
      ...t,
      dealerId: t.seats.some((s) => s.playerId === t.dealerId) ? t.dealerId : null,
      seats: [...t.seats].sort((a, b) => a.seat - b.seat),
    }));
}

/** As mesas com menos gente, empatadas (o host escolhe entre elas se houver mais de uma). */
export function smallestTables(tables: SeatedTable[]): number[] {
  if (tables.length === 0) return [];
  const least = Math.min(...tables.map((t) => t.seats.length));
  return tables.filter((t) => t.seats.length === least).map((t) => t.number);
}

/**
 * Senta alguém na mesa escolhida (atrasado), no menor lugar livre. Sem mesa escolhida, vai para a com menos
 * gente. Devolve um erro em português se a mesa não existe ou está cheia.
 */
export function seatAt(
  tables: SeatedTable[],
  playerId: string,
  tableNumber: number | null,
  maxSeats = DEFAULT_MAX_SEATS,
): { tables: SeatedTable[] } | { error: string } {
  if (tableNumber === null) return { tables: seatBack(tables, playerId, maxSeats) };
  const target = tables.find((t) => t.number === tableNumber);
  if (!target) return { error: `A mesa ${tableNumber} não está em jogo.` };
  const seat = freeSeat(target, maxSeats);
  if (seat === null) return { error: `A mesa ${tableNumber} está cheia (${maxSeats} lugares).` };
  return {
    tables: tables.map((t) =>
      t.number === tableNumber ? { ...t, seats: [...t.seats, { seat, playerId }].sort((a, b) => a.seat - b.seat) } : t,
    ),
  };
}

/**
 * O host troca alguém de mesa à mão: vai para o menor lugar livre da mesa escolhida. O host fica na mesa 1 e o
 * dealer fica na mesa dele (troque o dealer antes). Uma mesa que fica vazia sai.
 */
export function movePlayer(
  tables: SeatedTable[],
  playerId: string,
  toTable: number,
  { hostPlayerId, maxSeats = DEFAULT_MAX_SEATS }: { hostPlayerId: string | null; maxSeats?: number },
): { tables: SeatedTable[]; move: Move } | { error: string } {
  const from = tables.find((t) => t.seats.some((s) => s.playerId === playerId));
  if (!from) return { error: 'Esse jogador não está em nenhuma mesa.' };
  if (from.number === toTable) return { error: `Ele já está na mesa ${toTable}.` };
  if (playerId === hostPlayerId) return { error: 'O host fica na mesa 1.' };
  if (from.dealerId === playerId) return { error: 'Ele é o dealer desta mesa: escolha outro dealer antes.' };
  const target = tables.find((t) => t.number === toTable);
  if (!target) return { error: `A mesa ${toTable} não está em jogo.` };
  const seat = freeSeat(target, maxSeats);
  if (seat === null) return { error: `A mesa ${toTable} está cheia (${maxSeats} lugares).` };
  const move: Move = { playerId, fromTable: from.number, toTable, toSeat: seat };
  return { tables: applyMoves(tables, [move]), move };
}

/** Senta de volta quem teve a eliminação desfeita: no menor lugar livre da mesa com menos gente. */
export function seatBack(tables: SeatedTable[], playerId: string, maxSeats = DEFAULT_MAX_SEATS): SeatedTable[] {
  if (tables.length === 0) return [{ number: 1, seats: [{ seat: 1, playerId }], dealerId: null }];
  const target = tables.reduce((a, b) => (b.seats.length < a.seats.length ? b : a));
  const seat = freeSeat(target, maxSeats) ?? target.seats.length + 1;
  return tables.map((t) =>
    t.number === target.number ? { ...t, seats: [...t.seats, { seat, playerId }].sort((a, b) => a.seat - b.seat) } : t,
  );
}

/** Tira um jogador das mesas (quem caiu). */
export function removeFromTables(tables: SeatedTable[], playerId: string): SeatedTable[] {
  return tables.map((t) => ({
    ...t,
    seats: t.seats.filter((s) => s.playerId !== playerId),
    dealerId: t.dealerId === playerId ? null : t.dealerId,
  }));
}
