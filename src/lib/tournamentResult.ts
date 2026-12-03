import { formatBRL, type Cents } from './money';
import { prizeAmounts } from './prizes';

/**
 * Resultado do torneio (5d): posições, prêmios, saldo de cada um e o acerto via host.
 * Regra do grupo: cada um gastou buy-in + rebuys + add-on; quem fica negativo manda para o host e o host manda
 * para quem fica positivo. O host não aparece nas transferências (o saldo dele fica com ele).
 */

export type ResultPlayer = {
  /** game_players.id */
  id: string;
  /** players.id (é quem aparece nas transferências) */
  playerId: string;
  name: string;
  spentCents: Cents;
  /** Posição de quem já caiu (null = ainda está no torneio). */
  eliminatedPosition: number | null;
};

export type ResultRow = {
  id: string;
  playerId: string;
  name: string;
  position: number;
  prizeCents: Cents;
  spentCents: Cents;
  /** prêmio − gasto */
  netCents: Cents;
};

export type HostTransfer = { fromPlayerId: string; toPlayerId: string; amountCents: Cents };

/** Prêmio padrão de cada posição (1º, 2º...), pelas porcentagens; quem fica fora da premiação leva 0. */
export function prizeForPosition(poolCents: Cents, percents: number[], position: number): Cents {
  return prizeAmounts(poolCents, percents)[position - 1] ?? 0;
}

/** Total que vai para quem ainda está no torneio: o total menos os prêmios de quem já caiu. */
export function poolForAlive(poolCents: Cents, percents: number[], players: ResultPlayer[]): Cents {
  const paidOut = players
    .filter((p) => p.eliminatedPosition !== null)
    .reduce((sum, p) => sum + prizeForPosition(poolCents, percents, p.eliminatedPosition!), 0);
  return poolCents - paidOut;
}

/**
 * Monta a classificação. `alivePrizes` = prêmio de cada jogador que ainda está no torneio (id → centavos):
 * sem acordo é só o campeão com o que sobrou; com acordo, o que o host digitou. Quem ficou vivo é classificado
 * pelo prêmio (maior primeiro); empate em ordem alfabética.
 */
export function buildResult(
  players: ResultPlayer[],
  poolCents: Cents,
  percents: number[],
  alivePrizes: Map<string, Cents>,
): ResultRow[] {
  const alive = players
    .filter((p) => p.eliminatedPosition === null)
    .sort(
      (a, b) => (alivePrizes.get(b.id) ?? 0) - (alivePrizes.get(a.id) ?? 0) || a.name.localeCompare(b.name, 'pt-BR'),
    );
  const rows: ResultRow[] = [
    ...alive.map((p, i) => ({ player: p, position: i + 1, prize: alivePrizes.get(p.id) ?? 0 })),
    ...players
      .filter((p) => p.eliminatedPosition !== null)
      .map((p) => ({
        player: p,
        position: p.eliminatedPosition!,
        prize: prizeForPosition(poolCents, percents, p.eliminatedPosition!),
      })),
  ].map(({ player, position, prize }) => ({
    id: player.id,
    playerId: player.playerId,
    name: player.name,
    position,
    prizeCents: prize,
    spentCents: player.spentCents,
    netCents: prize - player.spentCents,
  }));
  return rows.sort((a, b) => a.position - b.position);
}

/** Sem acordo: só sobrou um, e ele leva tudo o que não foi para quem já caiu. */
export function championPrizes(players: ResultPlayer[], poolCents: Cents, percents: number[]): Map<string, Cents> {
  const alive = players.filter((p) => p.eliminatedPosition === null);
  if (alive.length !== 1) return new Map();
  return new Map([[alive[0].id, poolForAlive(poolCents, percents, players)]]);
}

/**
 * Confere a classificação antes de salvar: posições 1..n sem repetir e soma dos prêmios = total arrecadado.
 * Devolve o problema em português, ou null.
 */
export function checkResult(rows: ResultRow[], poolCents: Cents): string | null {
  const positions = rows.map((r) => r.position).sort((a, b) => a - b);
  if (positions.some((p, i) => p !== i + 1)) return 'As posições precisam ir de 1 até o último, sem repetir.';
  if (rows.some((r) => !Number.isInteger(r.prizeCents) || r.prizeCents < 0))
    return 'Os prêmios não podem ser negativos.';
  const sum = rows.reduce((s, r) => s + r.prizeCents, 0);
  if (sum !== poolCents)
    return `A soma dos prêmios (${formatBRL(sum)}) precisa ser igual ao total (${formatBRL(poolCents)}).`;
  return null;
}

/**
 * Acerto via host: quem ficou negativo manda para o host o que deve; o host manda para quem ficou positivo.
 * O host (hostPlayerId) fica de fora. Mesma regra do banco (finish_tournament).
 */
export function hostTransfers(rows: ResultRow[], hostPlayerId: string): HostTransfer[] {
  const transfers: HostTransfer[] = [];
  for (const row of rows) {
    if (row.playerId === hostPlayerId || row.netCents === 0) continue;
    transfers.push(
      row.netCents < 0
        ? { fromPlayerId: row.playerId, toPlayerId: hostPlayerId, amountCents: -row.netCents }
        : { fromPlayerId: hostPlayerId, toPlayerId: row.playerId, amountCents: row.netCents },
    );
  }
  return transfers;
}

/** Acordo "dividir igual": reais inteiros para cada um; a sobra (inclusive centavos) vai para o primeiro. */
export function splitEqual(totalCents: Cents, count: number): Cents[] {
  if (count <= 0) return [];
  const each = Math.floor(totalCents / count / 100) * 100;
  const values = Array.from({ length: count }, () => each);
  values[0] += totalCents - each * count;
  return values;
}

/**
 * Acordo "proporcional às fichas" (chip chop): cada um leva a parte do total igual à parte das fichas, em reais
 * inteiros; a sobra vai para quem tem mais fichas. Sem fichas (tudo zero), divide igual.
 */
export function splitByChips(totalCents: Cents, chips: number[]): Cents[] {
  const sumChips = chips.reduce((a, b) => a + b, 0);
  if (chips.length === 0) return [];
  if (sumChips <= 0) return splitEqual(totalCents, chips.length);
  const values = chips.map((c) => Math.floor((totalCents * c) / sumChips / 100) * 100);
  const leader = chips.indexOf(Math.max(...chips));
  values[leader] += totalCents - values.reduce((a, b) => a + b, 0);
  return values;
}

function signed(cents: number): string {
  if (cents > 0) return `+${formatBRL(cents)}`;
  if (cents < 0) return `-${formatBRL(-cents)}`;
  return formatBRL(0);
}

/** Texto do resultado para mandar no WhatsApp. */
export function buildTournamentSummary(input: {
  groupName: string;
  dateLabel: string;
  rows: ResultRow[];
  transfers: HostTransfer[];
  hostName: string;
  nameOf: (playerId: string) => string;
  deal: boolean;
}): string {
  const medal = (position: number) => (position === 1 ? '🏆' : position === 2 ? '🥈' : position === 3 ? '🥉' : '•');
  const lines = [
    `♠️ Torneio — ${input.groupName} (${input.dateLabel})`,
    '',
    input.deal ? 'Classificação (com acordo na mesa final):' : 'Classificação:',
    ...input.rows.map(
      (r) =>
        `${medal(r.position)} ${r.position}º ${r.name}${r.prizeCents > 0 ? ` — prêmio ${formatBRL(r.prizeCents)}` : ''} (${signed(r.netCents)})`,
    ),
    '',
  ];
  if (input.transfers.length === 0) {
    lines.push('Ninguém deve nada. 🤝');
  } else {
    lines.push(`Acerto com o host (${input.hostName}):`);
    lines.push(
      ...input.transfers.map(
        (t) => `• ${input.nameOf(t.fromPlayerId)} → ${input.nameOf(t.toPlayerId)}: ${formatBRL(t.amountCents)}`,
      ),
    );
    lines.push('', 'O QR code de cada Pix está no app.');
  }
  return lines.join('\n');
}
