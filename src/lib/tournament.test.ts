import { describe, expect, it } from '@jest/globals';

import type { StructureLevel } from './structure';
import {
  canRebuyMore,
  checkKit,
  checkSettings,
  DEFAULT_SHOT_CLOCK,
  estimatedPool,
  markAddonBreak,
  addonBreakMinutes,
  rebuyOpen,
  type TournamentSettings,
  checkEntryStacks,
  entryStacks,
  recomputeEntries,
} from './tournament';
import { stackTotal } from './structure';

const level = (bb: number): StructureLevel => ({
  kind: 'level',
  smallBlind: bb / 2,
  bigBlind: bb,
  ante: 0,
  minutes: 20,
});
const pause: StructureLevel = { kind: 'break', minutes: 10, colorUp: null, addon: false };

const settings: TournamentSettings = {
  players: 8,
  buyinCents: 5000,
  rebuy: { enabled: true, maxPerPlayer: null, untilLevel: 3 },
  addon: { enabled: true, cents: 5000, chips: 3000 },
  startingStack: 3000,
  stack: [],
  levelMinutes: 20,
  targetMinutes: 240,
  shotClock: DEFAULT_SHOT_CLOCK,
  prizePercents: [50, 30, 20],
};

describe('markAddonBreak', () => {
  const levels = [level(50), pause, level(100), level(200), level(300), pause, level(400), pause];
  const addonFlags = (l: StructureLevel[]) => l.map((x) => x.kind === 'break' && x.addon);

  it('marca o intervalo logo depois do último nível de rebuy', () => {
    expect(addonFlags(markAddonBreak(levels, 4, true))).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
      false,
      false,
    ]);
  });
  it('sem intervalo logo depois, cria um de 10 minutos (com insert)', () => {
    const marked = markAddonBreak(levels, 2, true, { insert: true });
    expect(marked).toHaveLength(levels.length + 1);
    expect(marked[3]).toMatchObject({ kind: 'break', minutes: 10, addon: true });
  });
  it('mudando o período, o intervalo criado sai do lugar antigo', () => {
    const first = markAddonBreak(levels, 2, true, { insert: true });
    const moved = markAddonBreak(first, 4, true, { insert: true });
    expect(moved).toHaveLength(levels.length);
    expect(addonFlags(moved)).toEqual([false, false, false, false, false, true, false, false]);
  });
  it('sem insert (estrutura salva), não cria intervalo', () => {
    expect(markAddonBreak(levels, 2, true)).toHaveLength(levels.length);
  });
  it('o intervalo criado guarda os minutos que o host mudou', () => {
    const first = markAddonBreak(levels, 2, true, { insert: true });
    const edited = first.map((l, i) => (i === 3 && l.kind === 'break' ? { ...l, minutes: 2 } : l));
    const again = markAddonBreak(edited, 2, true, { insert: true });
    expect(again[3]).toMatchObject({ kind: 'break', minutes: 2, addon: true });
    expect(again).toHaveLength(levels.length + 1);
    const moved = markAddonBreak(again, 3, true, { insert: true });
    expect(moved[4]).toMatchObject({ kind: 'break', minutes: 2, addon: true });
  });
  it('sem intervalos normais, o intervalo do add-on muda de lugar e não sobra no antigo', () => {
    const saved: StructureLevel[] = [
      level(50),
      level(100),
      level(200),
      { ...pause, minutes: 15, addon: true },
      level(400),
    ];
    const moved = markAddonBreak(saved, 1, true, { insert: true, moveExisting: true });
    expect(moved.filter((l) => l.kind === 'break')).toHaveLength(1);
    expect(moved[1]).toMatchObject({ kind: 'break', addon: true, minutes: 15 });
  });
  it('sem intervalo do add-on antes, usa os minutos pedidos', () => {
    const plain = [level(50), level(100), level(200)];
    expect(markAddonBreak(plain, 1, true, { insert: true, minutes: 15 })[1]).toMatchObject({ minutes: 15 });
    expect(addonBreakMinutes(markAddonBreak(plain, 1, true, { insert: true, minutes: 15 }))).toBe(15);
  });
  it('sem add-on, nenhum intervalo é do add-on', () => {
    expect(addonFlags(markAddonBreak(levels, 4, false)).some(Boolean)).toBe(false);
  });
});

describe('estimatedPool', () => {
  it('jogadores × buy-in', () => {
    expect(estimatedPool({ players: 8, buyinCents: 5000 })).toBe(40000);
  });
});

describe('checkSettings', () => {
  it('aceita a configuração padrão', () => {
    expect(checkSettings(settings, 12)).toEqual([]);
  });
  it('recusa período de rebuy fora da estrutura', () => {
    expect(checkSettings({ ...settings, rebuy: { ...settings.rebuy, untilLevel: 20 } }, 12)).toEqual([
      'O período de rebuy precisa terminar entre o nível 1 e o 12.',
    ]);
  });
  it('recusa add-on sem valor', () => {
    expect(checkSettings({ ...settings, addon: { enabled: true, cents: 0, chips: 3000 } }, 12)).toEqual([
      'Digite o valor e as fichas do add-on.',
    ]);
  });
});

describe('checkKit', () => {
  const kit = [
    { color: 'Branca', value: 25, quantity: 100 },
    { color: 'Vermelha', value: 100, quantity: 100 },
    { color: 'Verde', value: 500, quantity: 50 },
    { color: 'Preta', value: 1000, quantity: 50 },
  ];
  const stack = [
    { color: 'Branca', value: 25, count: 8 },
    { color: 'Vermelha', value: 100, count: 8 },
    { color: 'Verde', value: 500, count: 4 },
    { color: 'Preta', value: 1000, count: 2 },
  ];
  const withStack = { ...settings, stack, startingStack: 5000, addon: { enabled: true, cents: 5000, chips: 5000 } };

  it('8 jogadores com stack de 5.000: dá para todos, mas pode faltar com rebuys e add-on', () => {
    const result = checkKit(kit, withStack);
    expect(result.blocking).toBeNull();
    expect(result.warning).toBe(
      'Pode faltar ficha: se metade pedir rebuy e todos fizerem add-on, faltam 60 Branca (25), 60 Vermelha (100) e 30 Verde (500).',
    );
  });
  it('14 jogadores: não dá nem para o stack inicial', () => {
    expect(checkKit(kit, { ...withStack, players: 14 }).blocking).toMatch(
      /stacks iniciais dos 14 jogadores: faltam 12 Branca \(25\), 12 Vermelha \(100\) e 6 Verde \(500\)/,
    );
  });
  it('com fichas próprias de rebuy e add-on (grandes), cabe', () => {
    const rebuyStack = [
      { color: 'Branca', value: 25, count: 0 },
      { color: 'Vermelha', value: 100, count: 0 },
      { color: 'Verde', value: 500, count: 4 },
      { color: 'Preta', value: 1000, count: 3 },
    ];
    const addonStack = rebuyStack.map((c) => ({ ...c, count: 0 }));
    const result = checkKit(kit, { ...withStack, rebuyStack, addonStack, addon: { ...withStack.addon, chips: 0 } });
    expect(result).toEqual({ blocking: null, warning: null });
  });
  it('sem rebuy e sem add-on, 8 jogadores cabem sem aviso', () => {
    const result = checkKit(kit, {
      ...withStack,
      rebuy: { enabled: false, maxPerPlayer: null, untilLevel: null },
      addon: { enabled: false, cents: 0, chips: 0 },
    });
    expect(result).toEqual({ blocking: null, warning: null });
  });
});

describe('rebuyOpen', () => {
  const levels = [level(50), level(100), pause, level(200)];
  const s = { rebuy: { enabled: true, maxPerPlayer: null, untilLevel: 2 } };
  it('antes de começar, aberto', () => expect(rebuyOpen(s, levels, null)).toBe(true));
  it('no último nível de rebuy, aberto', () => expect(rebuyOpen(s, levels, 2)).toBe(true));
  it('no intervalo do add-on, ainda aberto', () => expect(rebuyOpen(s, levels, 3)).toBe(true));
  it('no nível seguinte, fechado', () => expect(rebuyOpen(s, levels, 4)).toBe(false));
  it('sem rebuy, sempre fechado', () =>
    expect(rebuyOpen({ rebuy: { enabled: false, maxPerPlayer: null, untilLevel: 2 } }, levels, null)).toBe(false));
});

describe('canRebuyMore', () => {
  it('sem limite', () =>
    expect(canRebuyMore({ rebuy: { enabled: true, maxPerPlayer: null, untilLevel: 2 } }, 5)).toBe(true));
  it('com limite 1', () => {
    const s = { rebuy: { enabled: true, maxPerPlayer: 1, untilLevel: 2 } };
    expect(canRebuyMore(s, 0)).toBe(true);
    expect(canRebuyMore(s, 1)).toBe(false);
  });
});

describe('fichas do rebuy e do add-on', () => {
  const kit = [
    { color: 'Branca', value: 10, quantity: 100 },
    { color: 'Vermelha', value: 50, quantity: 50 },
    { color: 'Verde', value: 250, quantity: 50 },
    { color: 'Azul', value: 500, quantity: 50 },
    { color: 'Preta', value: 1000, quantity: 50 },
  ];
  const stack = [
    { color: 'Branca', value: 10, count: 10 },
    { color: 'Vermelha', value: 50, count: 8 },
    { color: 'Verde', value: 250, count: 4 },
    { color: 'Azul', value: 500, count: 1 },
    { color: 'Preta', value: 1000, count: 0 },
  ];
  const base = { ...settings, players: 5, stack, startingStack: 2000 };

  it('refaz o rebuy com o valor do stack e o add-on com 4 vezes ele', () => {
    const entries = recomputeEntries(kit, base);
    expect(stackTotal(entries.rebuyStack!)).toBe(2000);
    expect(stackTotal(entries.addonStack!)).toBe(8000);
    expect(entries.addon?.chips).toBe(8000);
    expect(checkKit(kit, { ...base, ...entries })).toEqual({ blocking: null, warning: null });
  });
  it('estrutura antiga sem fichas próprias: rebuy = stack, add-on = stack se vale o mesmo', () => {
    expect(entryStacks({ ...base, addon: { ...base.addon, chips: 2000 } })).toEqual({ rebuy: stack, addon: stack });
    expect(entryStacks({ ...base, addon: { ...base.addon, chips: 5000 } }).addon).toBeNull();
  });
  it('confere a soma das fichas do rebuy e do add-on', () => {
    expect(
      checkEntryStacks({
        ...base,
        rebuyStack: stack.map((c) => ({ ...c, count: 0 })),
        addonStack: stack,
        addon: { ...base.addon, chips: 8000 },
      }),
    ).toEqual([
      'As fichas do rebuy somam 0, mas o rebuy vale o stack inicial (2000).',
      'As fichas do add-on somam 2000, diferente das fichas do add-on (8000).',
    ]);
  });
});
