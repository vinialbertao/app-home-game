import { formatChipValue } from './kit';
import type { StructureLevel } from './structure';

/**
 * Contagem de fichas do torneio (5c+). De tempos em tempos (a cada X níveis) cada jogador conta as próprias
 * fichas; entre uma contagem e outra o app estima (última contagem + rebuys e add-on depois dela). Com isso sai o
 * ranking, o stack médio e a conferência com o total de fichas do torneio.
 */

export type ChipCountSettings = {
  enabled: boolean;
  /** Abre uma rodada de contagem a cada quantos níveis de blind (1 ou mais). */
  everyLevels: number;
};

export const DEFAULT_CHIP_COUNT: ChipCountSettings = { enabled: false, everyLevels: 2 };

/**
 * Rodada de contagem do nível `levelNumber` (no intervalo, use o último nível jogado). A rodada 0 é o começo: todo
 * mundo tem o stack inicial e ninguém conta. Com X = 2: níveis 1–2 → 0, 3–4 → 1, 5–6 → 2...
 */
export function chipRound(settings: ChipCountSettings | undefined, levelNumber: number | null): number {
  if (!settings?.enabled || levelNumber === null || levelNumber < 1) return 0;
  const every = Math.max(1, Math.floor(settings.everyLevels));
  return Math.floor((levelNumber - 1) / every);
}

/** Número do nível jogado na posição `position` (1 = primeiro item): no intervalo, o último nível antes dele. */
export function playedLevelNumber(levels: StructureLevel[], position: number | null): number | null {
  if (position === null) return null;
  let number = 0;
  levels.slice(0, Math.max(0, position)).forEach((level) => {
    if (level.kind === 'level') number++;
  });
  return number > 0 ? number : null;
}

/** Big blind que vale agora: o do nível atual; no intervalo, o do próximo nível (ou o último, no fim). */
export function currentBigBlind(levels: StructureLevel[], position: number | null): number | null {
  if (position === null || levels.length === 0) return null;
  const at = Math.min(Math.max(position, 1), levels.length) - 1;
  const here = levels[at];
  if (here.kind === 'level') return here.bigBlind;
  const next = levels.slice(at + 1).find((l) => l.kind === 'level');
  const before = [...levels.slice(0, at)].reverse().find((l) => l.kind === 'level');
  const pick = next ?? before;
  return pick && pick.kind === 'level' ? pick.bigBlind : null;
}

/** Fichas que entraram para o jogador: buy-in, rebuys e add-on (com o horário de cada uma). */
export type ChipEntry = { chips: number; createdAt: string };

export type ChipCount = { chips: number; countedAt: string };

export type ChipPlayer = {
  id: string;
  name: string;
  entries: ChipEntry[];
  /** Última contagem (null = nunca contou). */
  count: ChipCount | null;
};

/** fresh = contou nesta rodada; stale = contou numa rodada anterior; never = nunca contou. */
export type CountStatus = 'fresh' | 'stale' | 'never';

export type StackEstimate = { id: string; name: string; chips: number; status: CountStatus };

/**
 * Fichas de cada jogador agora: a última contagem mais o que entrou depois dela (rebuy, add-on). Quem nunca contou
 * fica com tudo o que recebeu. `roundStartedAt` = quando começou a rodada de contagem atual (null = nenhuma aberta).
 */
export function estimateStacks(players: ChipPlayer[], roundStartedAt: string | null): StackEstimate[] {
  const roundStart = roundStartedAt ? Date.parse(roundStartedAt) : null;
  return players.map((player) => {
    if (!player.count) {
      return {
        id: player.id,
        name: player.name,
        chips: player.entries.reduce((sum, e) => sum + e.chips, 0),
        status: 'never',
      };
    }
    const countedAt = Date.parse(player.count.countedAt);
    const after = player.entries.filter((e) => Date.parse(e.createdAt) > countedAt).reduce((s, e) => s + e.chips, 0);
    const fresh = roundStart === null || countedAt >= roundStart;
    return { id: player.id, name: player.name, chips: player.count.chips + after, status: fresh ? 'fresh' : 'stale' };
  });
}

/** Ranking: do chip leader ao último (empate: ordem alfabética). */
export function rankStacks(estimates: StackEstimate[]): StackEstimate[] {
  return [...estimates].sort((a, b) => b.chips - a.chips || a.name.localeCompare(b.name, 'pt-BR'));
}

/** Total de fichas do torneio: tudo o que entrou (de todos, inclusive quem já caiu). */
export function totalChips(entries: ChipEntry[]): number {
  return entries.reduce((sum, e) => sum + e.chips, 0);
}

/** Stack médio: total de fichas ÷ jogadores vivos (arredondado). */
export function averageStack(total: number, alive: number): number {
  return alive > 0 ? Math.round(total / alive) : 0;
}

/** Quantos big blinds: inteiro a partir de 10, com uma casa abaixo disso (7,5 BB). */
export function bigBlinds(chips: number, bigBlind: number): number | null {
  if (bigBlind <= 0) return null;
  const bb = chips / bigBlind;
  return bb >= 10 ? Math.round(bb) : Math.round(bb * 10) / 10;
}

/** "15.000 (30 BB)". Sem big blind (intervalo antes do primeiro nível), só as fichas. */
export function formatStack(chips: number, bigBlind: number | null): string {
  const bb = bigBlind ? bigBlinds(chips, bigBlind) : null;
  const text = formatChipValue(chips);
  return bb === null ? text : `${text} (${String(bb).replace('.', ',')} BB)`;
}

export type CountCheck =
  { complete: false; counted: number; missing: number } | { complete: true; counted: number; difference: number };

/**
 * Conferência da rodada: quando todos os vivos contaram nesta rodada, compara a soma com o total de fichas do
 * torneio. `difference` > 0 = sobram fichas na contagem; < 0 = faltam. O app só avisa: quem decide é o host.
 */
export function checkCount(estimates: StackEstimate[], total: number): CountCheck {
  const counted = estimates.filter((e) => e.status === 'fresh').length;
  if (counted < estimates.length) return { complete: false, counted, missing: estimates.length - counted };
  const sum = estimates.reduce((s, e) => s + e.chips, 0);
  return { complete: true, counted, difference: sum - total };
}

/** Soma da contagem por cor (quantidade × valor de cada cor). null se algum campo não é um número inteiro ≥ 0. */
export function sumByColor(rows: { value: number; count: number | null }[]): number | null {
  let sum = 0;
  for (const row of rows) {
    if (row.count === null || !Number.isInteger(row.count) || row.count < 0) return null;
    sum += row.count * row.value;
  }
  return sum;
}

/** Confere as configurações da contagem (na estrutura e no meio do torneio). */
export function checkChipCount(settings: ChipCountSettings | undefined): string | null {
  if (!settings?.enabled) return null;
  if (!Number.isInteger(settings.everyLevels) || settings.everyLevels < 1)
    return 'A contagem de fichas é a cada 1 nível ou mais.';
  return null;
}

/** A contagem (`countedAt`) vale para a rodada aberta? Mesma regra do "fresh" do ranking. Sem contagem = não. */
export function countedThisRound(countedAt: string | null | undefined, roundStartedAt: string | null): boolean {
  if (!countedAt) return false;
  return roundStartedAt === null || Date.parse(countedAt) >= Date.parse(roundStartedAt);
}
