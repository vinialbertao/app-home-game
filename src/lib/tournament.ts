import { checkChipCount, DEFAULT_CHIP_COUNT, type ChipCountSettings } from './chipCount';
import type { Cents } from './money';
import { defaultPrizePercents, defaultPrizePlaces } from './prizes';
import {
  ADDON_MULTIPLIER,
  addonStackFor,
  expectedRebuys,
  formatShortage,
  kitLeft,
  kitShortage,
  levelNumbers,
  rebuyStackFor,
  stackTotal,
  type KitChip,
  type StackChip,
  type StructureLevel,
} from './structure';

/** Relógio da jogada (shot clock). Padrão da WSOP: 20 s antes do flop, 30 s depois, 6 time banks de 30 s. */
export type ShotClockSettings = {
  enabled: boolean;
  preflopSeconds: number;
  postflopSeconds: number;
  timeBanks: number;
  timeBankSeconds: number;
  fromLevel: number;
};

export const DEFAULT_SHOT_CLOCK: ShotClockSettings = {
  enabled: true,
  preflopSeconds: 20,
  postflopSeconds: 30,
  timeBanks: 6,
  timeBankSeconds: 30,
  fromLevel: 1,
};

/** Tudo que o torneio precisa além dos níveis. Fica em `structures.settings` (e é copiado para o jogo). */
export type TournamentSettings = {
  players: number;
  buyinCents: Cents;
  /** Rebuy = mesmo valor e mesmas fichas do buy-in. untilLevel = último nível com rebuy e entrada de atrasado. */
  rebuy: { enabled: boolean; maxPerPlayer: number | null; untilLevel: number | null };
  addon: { enabled: boolean; cents: Cents; chips: number };
  startingStack: number;
  stack: StackChip[];
  /** Fichas do rebuy (somam `startingStack`). Estruturas antigas não têm: o rebuy é igual ao stack inicial. */
  rebuyStack?: StackChip[];
  /** Fichas do add-on (somam `addon.chips`). Estruturas antigas não têm. */
  addonStack?: StackChip[];
  levelMinutes: number;
  /** Duração desejada (estruturas antigas). Não é mais usada: o torneio dura o que precisar. */
  targetMinutes?: number;
  /** Intervalo a cada quantos minutos de jogo (null = sem intervalo) e quanto dura. Estruturas antigas não têm. */
  breaks?: BreakSettings;
  shotClock: ShotClockSettings;
  /** Contagem de fichas e ranking (5c+). Estruturas antigas não têm (= desligada). */
  chipCount?: ChipCountSettings;
  prizePercents: number[];
};

export type BreakSettings = { everyMinutes: number | null; minutes: number };

export const DEFAULT_BREAKS: BreakSettings = { everyMinutes: 60, minutes: 10 };

/** Estrutura completa em edição: configurações + níveis (com o intervalo do add-on marcado). */
export type TournamentDraft = { settings: TournamentSettings; levels: StructureLevel[] };

export function defaultPrizes(players: number): number[] {
  return defaultPrizePercents(defaultPrizePlaces(players));
}

/**
 * O add-on é no intervalo logo depois do último nível de rebuy (`untilLevel`).
 * Se não há intervalo ali e `insert` for true, cria um. Ele fica com a duração (e a troca de fichas) do intervalo
 * do add-on que já existia, para o host poder mudar os minutos; sem nenhum, usa `minutes` ou 10.
 * Intervalos que o app tinha criado para o add-on num lugar antigo saem. Os outros intervalos nunca são do add-on.
 */
export function markAddonBreak(
  levels: StructureLevel[],
  untilLevel: number | null,
  addonEnabled: boolean,
  {
    insert = false,
    minutes,
    moveExisting = false,
  }: {
    insert?: boolean;
    minutes?: number;
    /** Sem intervalos normais: o intervalo do add-on que já existe (mesmo o salvo) muda de lugar em vez de sobrar. */
    moveExisting?: boolean;
  } = {},
): StructureLevel[] {
  const previous = levels.find((level) => level.kind === 'break' && level.addon);
  const cleaned = levels
    .filter((level) => !(level.kind === 'break' && (level.addedForAddon || (moveExisting && level.addon))))
    .map((level) => (level.kind === 'break' ? { ...level, addon: false } : level));
  if (!addonEnabled || untilLevel === null) return cleaned;

  const at = levelNumbers(cleaned).indexOf(untilLevel);
  if (at < 0) return cleaned;
  const next = cleaned[at + 1];
  if (next?.kind === 'break') {
    return cleaned.map((level, i) => (i === at + 1 ? { ...next, addon: true } : level));
  }
  if (!insert || at === cleaned.length - 1) return cleaned;
  return [
    ...cleaned.slice(0, at + 1),
    {
      kind: 'break',
      minutes: previous?.minutes ?? minutes ?? 10,
      colorUp: previous?.kind === 'break' ? previous.colorUp : null,
      addon: true,
      addedForAddon: true,
    },
    ...cleaned.slice(at + 1),
  ];
}

/** Minutos do intervalo do add-on na lista (para não perder o que o host digitou quando a lista é refeita). */
export function addonBreakMinutes(levels: StructureLevel[]): number | undefined {
  return levels.find((level) => level.kind === 'break' && level.addon)?.minutes;
}

/** Fichas de cada entrada: rebuy (padrão = stack inicial) e add-on (estruturas antigas: o stack, se vale o mesmo). */
export function entryStacks(settings: TournamentSettings): { rebuy: StackChip[]; addon: StackChip[] | null } {
  return {
    rebuy: settings.rebuyStack ?? settings.stack,
    addon: settings.addonStack ?? (settings.addon.chips === settings.startingStack ? settings.stack : null),
  };
}

/**
 * Refaz as fichas do rebuy e do add-on depois que o host mexe no stack inicial: o rebuy vale o stack inicial e o
 * add-on vale `ADDON_MULTIPLIER` vezes ele, com fichas tiradas do que sobra no kit.
 */
export function recomputeEntries(kit: KitChip[], settings: TournamentSettings): Partial<TournamentSettings> {
  const rebuys = expectedRebuys(settings.players, settings.rebuy);
  const left = kitLeft(kit, [{ stack: settings.stack, times: settings.players }]);
  const rebuyStack = rebuyStackFor(kit, left, settings.startingStack, rebuys);
  const chips = ADDON_MULTIPLIER * settings.startingStack;
  const addonStack = addonStackFor(kit, kitLeft(left, [{ stack: rebuyStack, times: rebuys }]), chips, settings.players);
  return { rebuyStack, addonStack, addon: { ...settings.addon, chips } };
}

/**
 * Confere se o kit dá conta do torneio, cor por cor, sempre com os números atuais (jogadores, stacks, rebuy, add-on).
 * `blocking`: não dá nem para o stack inicial de todo mundo (não deixa salvar).
 * `warning`: pode faltar ficha se metade pedir rebuy e todos fizerem add-on (pede confirmação).
 */
export function checkKit(
  kit: KitChip[],
  settings: TournamentSettings,
): { blocking: string | null; warning: string | null } {
  if (settings.stack.every((chip) => chip.count === 0)) {
    return { blocking: 'Monte o stack inicial com as fichas do kit.', warning: null };
  }
  const start = kitShortage(kit, [{ stack: settings.stack, times: settings.players }]);
  if (start.length) {
    return {
      blocking: `O kit não dá nem para os stacks iniciais dos ${settings.players} jogadores: faltam ${formatShortage(start)}. Diminua o stack ou os jogadores.`,
      warning: null,
    };
  }
  const { rebuy, addon } = entryStacks(settings);
  const rebuys = expectedRebuys(settings.players, settings.rebuy);
  const addons = settings.addon.enabled ? settings.players : 0;
  const uses = [
    { stack: settings.stack, times: settings.players },
    { stack: rebuy, times: rebuys },
    ...(addon ? [{ stack: addon, times: addons }] : []),
  ];
  const all = kitShortage(kit, uses);
  if (all.length) {
    return {
      blocking: null,
      warning: `Pode faltar ficha: se metade pedir rebuy${addons ? ' e todos fizerem add-on' : ''}, faltam ${formatShortage(all)}.`,
    };
  }
  return { blocking: null, warning: null };
}

/** Confere se as fichas do rebuy e do add-on somam o que devem (stack inicial e fichas do add-on). */
export function checkEntryStacks(settings: TournamentSettings): string[] {
  const problems: string[] = [];
  // Só confere as fichas próprias de rebuy e add-on (estruturas antigas usam o stack inicial, que já confere).
  const rebuy = settings.rebuyStack;
  const addon = settings.addonStack;
  if (settings.rebuy.enabled && rebuy && stackTotal(rebuy) !== settings.startingStack) {
    problems.push(
      `As fichas do rebuy somam ${stackTotal(rebuy)}, mas o rebuy vale o stack inicial (${settings.startingStack}).`,
    );
  }
  if (settings.addon.enabled && addon && stackTotal(addon) !== settings.addon.chips) {
    problems.push(
      `As fichas do add-on somam ${stackTotal(addon)}, diferente das fichas do add-on (${settings.addon.chips}).`,
    );
  }
  return problems;
}

/** Arrecadação prevista só com os buy-ins (para mostrar os prêmios antes do torneio). */
export function estimatedPool(settings: Pick<TournamentSettings, 'players' | 'buyinCents'>): Cents {
  return settings.players * settings.buyinCents;
}

/** Problemas nas configurações (vazio = tudo certo). */
export function checkSettings(settings: TournamentSettings, levelCount: number): string[] {
  const problems: string[] = [];
  if (settings.players < 2) problems.push('O torneio precisa de pelo menos 2 jogadores.');
  if (settings.buyinCents <= 0) problems.push('Digite o valor do buy-in.');
  if (settings.startingStack <= 0) problems.push('O stack inicial precisa ser maior que zero.');
  if (settings.rebuy.enabled || settings.addon.enabled) {
    const until = settings.rebuy.untilLevel;
    if (until === null || until < 1 || until > levelCount) {
      problems.push(`O período de rebuy precisa terminar entre o nível 1 e o ${levelCount}.`);
    }
  }
  if (settings.breaks) {
    const { everyMinutes, minutes } = settings.breaks;
    if (everyMinutes !== null && (everyMinutes < 15 || everyMinutes > 600))
      problems.push('O intervalo precisa ser a cada 15 minutos a 10 horas.');
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120)
      problems.push('Cada intervalo dura de 1 a 120 minutos.');
  }
  if (settings.rebuy.maxPerPlayer !== null && settings.rebuy.maxPerPlayer < 1) {
    problems.push('O máximo de rebuys por pessoa precisa ser 1 ou mais (ou sem limite).');
  }
  if (settings.addon.enabled && (settings.addon.cents <= 0 || settings.addon.chips <= 0)) {
    problems.push('Digite o valor e as fichas do add-on.');
  }
  problems.push(...checkEntryStacks(settings));
  const chipProblem = checkChipCount(settings.chipCount);
  if (chipProblem) problems.push(chipProblem);
  const clock = settings.shotClock;
  if (clock.enabled) {
    if (clock.preflopSeconds < 5 || clock.postflopSeconds < 5)
      problems.push('O relógio da jogada precisa de pelo menos 5 segundos.');
    if (clock.timeBanks < 0 || clock.timeBankSeconds < 5)
      problems.push('Confira os time banks (quantidade e segundos).');
    if (clock.fromLevel < 1) problems.push('O relógio da jogada começa no nível 1 ou depois.');
  }
  return problems;
}

export type SetupInput = {
  players: number;
  buyinCents: Cents;
  rebuy: { enabled: boolean; maxPerPlayer: number | null };
  addon: { enabled: boolean; cents: Cents };
  levelMinutes: number;
  breaks?: BreakSettings;
};

/** Junta o que o host digitou com a estrutura gerada, num rascunho pronto para editar. */
export function draftFromGenerated(
  input: SetupInput,
  generated: {
    startingStack: number;
    stack: StackChip[];
    rebuyStack: StackChip[];
    addonChips: number;
    addonStack: StackChip[];
    levels: StructureLevel[];
    rebuyUntilLevel: number | null;
    levelMinutes: number;
  },
): TournamentDraft {
  return {
    levels: generated.levels,
    settings: {
      players: input.players,
      buyinCents: input.buyinCents,
      rebuy: { ...input.rebuy, untilLevel: generated.rebuyUntilLevel },
      addon: {
        enabled: input.addon.enabled,
        cents: input.addon.cents,
        chips: generated.addonChips || ADDON_MULTIPLIER * generated.startingStack,
      },
      startingStack: generated.startingStack,
      stack: generated.stack,
      rebuyStack: generated.rebuyStack,
      ...(generated.addonStack.length ? { addonStack: generated.addonStack } : {}),
      levelMinutes: generated.levelMinutes,
      breaks: input.breaks ?? { ...DEFAULT_BREAKS },
      shotClock: { ...DEFAULT_SHOT_CLOCK },
      chipCount: { ...DEFAULT_CHIP_COUNT },
      prizePercents: defaultPrizes(input.players),
    },
  };
}

/**
 * O período de rebuy está aberto? Igual à regra do banco (`private.rebuy_open`): antes de começar, ou enquanto
 * o nível atual (posição na lista, contando intervalos) não passou do último nível de rebuy. O intervalo do
 * add-on, logo depois, ainda conta como aberto.
 */
export function rebuyOpen(
  settings: Pick<TournamentSettings, 'rebuy'>,
  levels: StructureLevel[],
  currentPosition: number | null,
): boolean {
  if (!settings.rebuy.enabled || settings.rebuy.untilLevel === null) return false;
  if (currentPosition === null) return true;
  const played = levels.slice(0, currentPosition).filter((l) => l.kind === 'level').length;
  return played <= settings.rebuy.untilLevel;
}

/** Ainda pode fazer rebuy? (respeita o máximo por pessoa) */
export function canRebuyMore(settings: Pick<TournamentSettings, 'rebuy'>, rebuysDone: number): boolean {
  return settings.rebuy.maxPerPlayer === null || rebuysDone < settings.rebuy.maxPerPlayer;
}
