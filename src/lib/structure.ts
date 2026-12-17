/**
 * Gerador da estrutura do torneio: stack inicial (quantas fichas de cada cor), níveis de blinds,
 * intervalos, troca de fichas pequenas (color up) e avisos sobre o kit.
 * Tudo em PONTOS (as fichas do kit do torneio), nunca em reais.
 */

export type KitChip = { color: string; value: number; quantity: number };

export type StackChip = { color: string; value: number; count: number };

export type StructureLevel =
  | { kind: 'level'; smallBlind: number; bigBlind: number; ante: number; minutes: number }
  | {
      kind: 'break';
      minutes: number;
      colorUp: string | null;
      addon: boolean;
      /** Intervalo criado sozinho pelo app para o add-on (some se o período de rebuy mudar). */
      addedForAddon?: boolean;
    };

export type StructureInput = {
  players: number;
  kit: KitChip[];
  /** Minutos de cada nível (ex.: 20). O torneio dura o que precisar: não existe duração desejada. */
  levelMinutes: number;
  /** De quanto em quanto tempo tem intervalo (padrão 60 min; null = sem intervalo) e quanto dura (padrão 10 min). */
  breakEveryMinutes?: number | null;
  breakMinutes?: number;
  rebuy: { enabled: boolean; maxPerPlayer: number | null };
  addon: { enabled: boolean };
};

export type Structure = {
  startingStack: number;
  stack: StackChip[];
  levels: StructureLevel[];
  /** Último nível com rebuy e entrada de atrasado (o add-on é no intervalo logo depois). null = sem rebuy. */
  rebuyUntilLevel: number | null;
  /** Total de fichas que o app espera em jogo (stacks + rebuys + add-ons previstos). */
  expectedChipsInPlay: number;
  /** Minutos de cada nível. */
  levelMinutes: number;
  warnings: string[];
};

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

export function sortChips<T extends { value: number }>(chips: T[]): T[] {
  return [...chips].sort((a, b) => a.value - b.value);
}

/** Quantos stacks iguais a este o kit consegue montar. */
export function stacksAvailable(kit: KitChip[], stack: StackChip[]): number {
  let result = Infinity;
  for (const chip of stack) {
    if (chip.count === 0) continue;
    const inKit = kit.find((k) => k.value === chip.value && k.color === chip.color)?.quantity ?? 0;
    result = Math.min(result, Math.floor(inKit / chip.count));
  }
  return result === Infinity ? 0 : result;
}

export function stackTotal(stack: StackChip[]): number {
  return stack.reduce((sum, chip) => sum + chip.value * chip.count, 0);
}

/**
 * Monta um stack de `total` pontos sem passar de `caps[i]` fichas de cada cor.
 * Exige pelo menos 4 da menor e 2 da segunda cor, prefere cerca de 10 e 8 (troco), e poucas grandes.
 * Devolve null se não dá para fechar o valor exato.
 */
export function distributeStack(chips: KitChip[], caps: number[], total: number): StackChip[] | null {
  const sorted = sortChips(chips);
  const unit = sorted.reduce((g, c) => gcd(g, c.value), 0);
  if (unit === 0 || total % unit !== 0) return null;
  const target = total / unit;
  const wanted = sorted.map((_, i) => (i === 0 ? 10 : i === 1 ? 8 : Math.max(2, 6 - i)));
  // Nenhuma ficha vale mais que 1/3 do stack: ninguém começa com uma ficha só de 5.000.
  const limits = sorted.map((chip, i) => (chip.value * 3 > total ? 0 : caps[i]));
  // Precisa de fichas pequenas para pagar os primeiros blinds e dar troco.
  const minimums = sorted.map((_, i) => (i === 0 ? 4 : i === 1 ? 2 : 0));

  // Programação dinâmica: menor "custo" (distância das quantidades desejadas) para cada soma.
  type Cell = { cost: number; counts: number[] } | null;
  let best: Cell[] = Array.from({ length: target + 1 }, () => null);
  best[0] = { cost: 0, counts: [] };
  sorted.forEach((chip, i) => {
    const step = chip.value / unit;
    const next: Cell[] = Array.from({ length: target + 1 }, () => null);
    for (let sum = 0; sum <= target; sum++) {
      const cell = best[sum];
      if (!cell) continue;
      for (let count = minimums[i]; count <= limits[i] && sum + count * step <= target; count++) {
        const cost = cell.cost + Math.abs(count - wanted[i]);
        const at = sum + count * step;
        const current = next[at];
        if (!current || cost < current.cost) next[at] = { cost, counts: [...cell.counts, count] };
      }
    }
    best = next;
  });

  const found = best[target];
  if (!found) return null;
  return sorted.map((chip, i) => ({ color: chip.color, value: chip.value, count: found.counts[i] }));
}

/** Rebuys previstos para planejar as fichas: metade dos jogadores (limitado pelo máximo por pessoa). */
export function expectedRebuys(players: number, rebuy: StructureInput['rebuy']): number {
  if (!rebuy.enabled) return 0;
  const perPlayer = rebuy.maxPerPlayer === null ? 1 : Math.min(rebuy.maxPerPlayer, 1);
  return Math.ceil(players * 0.5 * perPlayer);
}

/** Valores de big blind possíveis, em ordem: 2, 4, 6, 8, 10, 12, 16, 20, 24, 30... vezes a menor ficha / 2. */
function bigBlindLadder(smallestChip: number, max: number): number[] {
  // Valores "redondos" de big blind (1, 1,2, 1,5, 2, 2,5, 3, 4, 5, 6, 8 × 10ⁿ). Quem filtra pela ficha em jogo é
  // pickBigBlind, então depois de uma troca de cor continuam existindo degraus como 800 e 1.200.
  const multipliers = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8];
  const values = new Set<number>();
  for (let exp = 0; exp < 10; exp++) {
    for (const m of multipliers) {
      const value = Math.round(m * 10 ** exp);
      if (value >= 2 * smallestChip && value <= max && value % 2 === 0) values.add(value);
    }
  }
  return [...values].sort((a, b) => a - b);
}

/**
 * Escolhe o próximo big blind: maior que o anterior, small blind múltiplo da menor ficha em jogo.
 * null = a escada acabou (o big blind já passaria do dobro das fichas em jogo): a estrutura termina ali.
 */
function pickBigBlind(ladder: number[], previous: number, target: number, minChip: number): number | null {
  const options = ladder.filter((bb) => bb > previous && (bb / 2) % minChip === 0);
  if (options.length === 0) return null;
  return options.reduce((best, bb) =>
    Math.abs(Math.log(bb / target)) < Math.abs(Math.log(best / target)) ? bb : best,
  );
}

export function generateStructure(input: StructureInput): Structure {
  const warnings: string[] = [];
  const kit = sortChips(input.kit.filter((c) => c.quantity > 0 && c.value > 0));
  const players = Math.max(2, Math.round(input.players));
  const breakEvery = input.breakEveryMinutes === undefined ? 60 : input.breakEveryMinutes;
  const breakMinutes = input.breakMinutes ?? 10;

  if (kit.length < 2) {
    return {
      startingStack: 0,
      stack: [],
      levels: [],
      rebuyUntilLevel: null,
      expectedChipsInPlay: 0,
      levelMinutes: input.levelMinutes,
      warnings: ['Cadastre o kit do torneio com pelo menos 2 cores de ficha.'],
    };
  }

  // ---------- Stack inicial ----------
  const rebuys = expectedRebuys(players, input.rebuy);
  const addons = input.addon.enabled ? players : 0;
  const planned = players + rebuys + addons;
  const smallest = kit[0].value;

  const tryStacks = (entries: number): StackChip[] | null => {
    const caps = kit.map((c) => Math.min(20, Math.floor(c.quantity / entries)));
    const maxStack = kit.reduce((sum, c, i) => sum + c.value * caps[i], 0);
    // (o limite de 1/3 por ficha é aplicado dentro de distributeStack)
    const target = Math.min(200 * smallest, maxStack);
    for (const step of [40, 20, 10, 4, 1].map((m) => m * smallest)) {
      for (let total = Math.floor(target / step) * step; total >= target * 0.6 && total > 0; total -= step) {
        const stack = distributeStack(kit, caps, total);
        if (stack) return stack;
      }
    }
    return null;
  };

  let stack = tryStacks(planned);
  if (!stack) {
    stack = tryStacks(players);
    if (stack) {
      warnings.push(
        `Com rebuys e add-on o kit pode não dar: ele monta ${stacksAvailable(kit, stack)} stacks e podem ser precisos ${planned}.`,
      );
    }
  }
  if (!stack) {
    return {
      startingStack: 0,
      stack: [],
      levels: [],
      rebuyUntilLevel: null,
      expectedChipsInPlay: 0,
      levelMinutes: input.levelMinutes,
      warnings: [`O kit não tem fichas suficientes para ${players} jogadores.`],
    };
  }
  const startingStack = stackTotal(stack);
  if (startingStack < 40 * smallest) {
    warnings.push(`O stack ficou pequeno (${startingStack}): o torneio vai ser rápido. Um kit maior ajuda.`);
  }
  const available = stacksAvailable(kit, stack);
  if (available < planned && !warnings.length) {
    warnings.push(`O kit monta ${available} stacks e, com rebuys e add-on, podem ser precisos ${planned}.`);
  }

  // ---------- Níveis ----------
  // O torneio dura o que precisar: a escada de blinds sobe um degrau por nível (50, 100, 150, 200, 250, 300, 400…)
  // até o big blind chegar a ~1/25 das fichas em jogo, e depois vêm 3 níveis de reserva.
  const levelMinutes = Math.max(1, Math.round(input.levelMinutes));
  const expectedChipsInPlay = startingStack * (players + rebuys) + startingStack * Math.round(addons * 0.75);
  const firstBigBlind = 2 * smallest;
  const lastBigBlind = Math.max(firstBigBlind * 4, expectedChipsInPlay / 25);
  const ladder = bigBlindLadder(smallest, expectedChipsInPlay * 2);
  // O período de rebuy é a primeira hora (ou até o primeiro intervalo), contada em níveis.
  const levelsPerBreak = Math.max(1, Math.round((breakEvery ?? 60) / levelMinutes));
  const RESERVE = 3;
  const MAX_LEVELS = 60;

  const levels: StructureLevel[] = [];
  let minChipIndex = 0;
  let bigBlind: number | null = firstBigBlind;
  let reserveLeft = RESERVE;
  const rebuyLevel = input.rebuy.enabled || input.addon.enabled ? levelsPerBreak : null;
  for (let i = 1; bigBlind !== null && i <= MAX_LEVELS; i++) {
    levels.push({ kind: 'level', smallBlind: bigBlind / 2, bigBlind, ante: 0, minutes: levelMinutes });
    if (bigBlind >= lastBigBlind) reserveLeft--;
    const next: number | null =
      reserveLeft < 0 ? null : pickBigBlind(ladder, bigBlind, bigBlind, kit[minChipIndex].value);
    if (next === null) break;

    // Intervalo do add-on: só quando tem add-on. Se ele não coincide com um intervalo normal, fica marcado como
    // "criado para o add-on" e anda junto quando o host muda até que nível vai o rebuy.
    const addonBreak = input.addon.enabled && rebuyLevel !== null && i === rebuyLevel;
    const regularBreak = breakEvery !== null && i % levelsPerBreak === 0;
    if (addonBreak || regularBreak) {
      // Color up: some a menor ficha quando o próximo small blind já vale 2 fichas da próxima cor
      // (e pelo menos 4 da menor). Sempre sobram pelo menos 2 cores.
      let colorUp: string | null = null;
      const current = kit[minChipIndex];
      const nextChip = kit[minChipIndex + 1];
      if (nextChip && minChipIndex < kit.length - 2 && next / 2 >= Math.max(2 * nextChip.value, 4 * current.value)) {
        colorUp = `Trocar as fichas ${current.color} (${current.value}) por ${nextChip.color} (${nextChip.value})`;
        minChipIndex++;
      }
      levels.push({
        kind: 'break',
        minutes: breakMinutes,
        colorUp,
        addon: addonBreak,
        ...(addonBreak && !regularBreak ? { addedForAddon: true } : {}),
      });
    }
    // Depois de um color up o small blind precisa ser múltiplo da nova menor ficha.
    bigBlind = pickBigBlind(ladder, bigBlind, bigBlind, kit[minChipIndex].value);
  }

  while (levels.length > 0 && levels[levels.length - 1].kind === 'break') levels.pop();
  const generated = levels.filter((l) => l.kind === 'level').length;
  const until = rebuyLevel === null ? null : Math.min(rebuyLevel, Math.max(1, generated - 1));
  return { startingStack, stack, levels, rebuyUntilLevel: until, expectedChipsInPlay, levelMinutes, warnings };
}

/**
 * Refaz os intervalos de uma estrutura: um a cada `everyMinutes` de jogo (somando os minutos dos níveis),
 * todos com `breakMinutes`. null = sem intervalos. Nunca põe intervalo depois do último nível.
 * As trocas de fichas (color up) dos intervalos antigos vão para o primeiro intervalo novo depois do mesmo
 * nível (trocar mais tarde não atrapalha; mais cedo poderia faltar ficha pequena para os blinds).
 * O intervalo do add-on é marcado depois, por `markAddonBreak`.
 */
export function placeBreaks(
  levels: StructureLevel[],
  everyMinutes: number | null,
  breakMinutes: number,
): StructureLevel[] {
  const colorUps: { afterLevel: number; text: string }[] = [];
  const plain: StructureLevel[] = [];
  let count = 0;
  for (const level of levels) {
    if (level.kind === 'level') {
      plain.push(level);
      count++;
    } else if (level.colorUp) {
      colorUps.push({ afterLevel: count, text: level.colorUp });
    }
  }

  const result: StructureLevel[] = [];
  let played = 0;
  let pending = 0; // próximo color up ainda não colocado
  plain.forEach((level, i) => {
    result.push(level);
    const before = played;
    played += level.minutes;
    const isLast = i === plain.length - 1;
    if (everyMinutes === null || everyMinutes <= 0 || isLast) return;
    if (Math.floor(played / everyMinutes) <= Math.floor(before / everyMinutes)) return;
    const texts: string[] = [];
    while (pending < colorUps.length && colorUps[pending].afterLevel <= i + 1) {
      texts.push(colorUps[pending].text);
      pending++;
    }
    result.push({
      kind: 'break',
      minutes: breakMinutes,
      colorUp: texts.length ? texts.join('; ') : null,
      addon: false,
    });
  });
  return result;
}

/** Todos os níveis passam a durar `minutes` (os blinds e os intervalos não mudam). */
export function resizeLevels(levels: StructureLevel[], minutes: number): StructureLevel[] {
  return levels.map((level) => (level.kind === 'level' ? { ...level, minutes } : level));
}

/** Minutos totais da estrutura (níveis + intervalos). */
export function structureMinutes(levels: StructureLevel[]): number {
  return levels.reduce((sum, level) => sum + level.minutes, 0);
}

/** Número do nível (1, 2, 3...) de cada posição; intervalos ficam com null. */
export function levelNumbers(levels: StructureLevel[]): (number | null)[] {
  let n = 0;
  return levels.map((level) => (level.kind === 'level' ? ++n : null));
}

/** Confere uma estrutura editada à mão. Devolve a lista de problemas (vazia = tudo certo). */
/** Maior blind que o banco aceita com folga (o limite de um inteiro é ~2,1 bilhões). */
export const MAX_BLIND = 1_000_000_000;

const formatThousands = (n: number) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export function checkStructure(levels: StructureLevel[]): string[] {
  const problems: string[] = [];
  const numbers = levelNumbers(levels);
  if (!levels.some((l) => l.kind === 'level')) problems.push('Precisa ter pelo menos 1 nível.');
  levels.forEach((level, i) => {
    const name = level.kind === 'level' ? `Nível ${numbers[i]}` : 'Intervalo';
    if (!Number.isInteger(level.minutes) || level.minutes < 1 || level.minutes > 240) {
      problems.push(`${name}: a duração precisa ser de 1 a 240 minutos.`);
    }
    if (level.kind === 'level') {
      if (level.smallBlind <= 0 || level.bigBlind <= 0)
        problems.push(`${name}: os blinds precisam ser maiores que zero.`);
      else if (level.bigBlind < level.smallBlind) problems.push(`${name}: o big blind não pode ser menor que o small.`);
      if (level.ante < 0) problems.push(`${name}: o ante não pode ser negativo.`);
      if (Math.max(level.smallBlind, level.bigBlind, level.ante) > MAX_BLIND)
        problems.push(`${name}: os blinds passam do máximo (${formatThousands(MAX_BLIND)}).`);
    }
  });
  return problems;
}

/** Linhas do stack por cor (quantidade × valor = total) e o total, para mostrar a distribuição de fichas. */
export function stackRows(stack: StackChip[]): { rows: (StackChip & { total: number })[]; total: number } {
  const rows = stack.filter((c) => c.count > 0).map((c) => ({ ...c, total: c.count * c.value }));
  return { rows, total: rows.reduce((sum, r) => sum + r.total, 0) };
}
