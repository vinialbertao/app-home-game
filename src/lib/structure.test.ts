import { describe, expect, it } from '@jest/globals';

import {
  checkStructure,
  resizeLevels,
  distributeStack,
  generateStructure,
  levelNumbers,
  placeBreaks,
  stackTotal,
  kitShortage,
  colorUpText,
  formatShortage,
  type StructureInput,
  type StructureLevel,
  stackRows,
} from './structure';

const kit300 = [
  { color: 'Branca', value: 25, quantity: 100 },
  { color: 'Vermelha', value: 100, quantity: 100 },
  { color: 'Verde', value: 500, quantity: 50 },
  { color: 'Preta', value: 1000, quantity: 50 },
];

const kit500 = [
  { color: 'Branca', value: 25, quantity: 100 },
  { color: 'Vermelha', value: 100, quantity: 150 },
  { color: 'Verde', value: 500, quantity: 100 },
  { color: 'Preta', value: 1000, quantity: 100 },
  { color: 'Azul', value: 5000, quantity: 50 },
];

const base: StructureInput = {
  players: 8,
  kit: kit300,
  levelMinutes: 20,
  rebuy: { enabled: true, maxPerPlayer: null },
  addon: { enabled: true },
};

const blindsOnly = (levels: StructureLevel[]) =>
  levels.filter((l): l is Extract<StructureLevel, { kind: 'level' }> => l.kind === 'level');

describe('distributeStack', () => {
  it('fecha o valor exato sem passar do limite de cada cor', () => {
    const stack = distributeStack(kit300, [5, 5, 2, 2], 3000);
    expect(stack).not.toBeNull();
    expect(stackTotal(stack!)).toBe(3000);
    stack!.forEach((chip, i) => expect(chip.count).toBeLessThanOrEqual([5, 5, 2, 2][i]));
  });
  it('exige fichas pequenas para os primeiros blinds', () => {
    expect(distributeStack(kit300, [2, 2, 2, 2], 3000)).toBeNull();
  });
  it('não usa ficha que vale mais que 1/3 do stack', () => {
    const stack = distributeStack(kit500, [10, 10, 10, 10, 10], 5000);
    expect(stack?.find((c) => c.value === 5000)?.count).toBe(0);
  });
});

describe('generateStructure', () => {
  it('8 jogadores, kit de 300: stack que o kit monta para todos', () => {
    const s = generateStructure(base);
    expect(s.startingStack).toBe(stackTotal(s.stack));
    // O add-on de 4x o stack ocupa boa parte do kit de 300 fichas: o stack fica em ~60 big blinds.
    expect(s.startingStack).toBeGreaterThanOrEqual(1500);
    // Stacks + metade de rebuys + todos com add-on cabem no kit, cor por cor.
    expect(
      kitShortage(kit300, [
        { stack: s.stack, times: 8 },
        { stack: s.rebuyStack, times: 4 },
        { stack: s.addonStack, times: 8 },
      ]),
    ).toEqual([]);
    expect(stackTotal(s.rebuyStack)).toBe(s.startingStack);
    expect(s.addonChips).toBe(4 * s.startingStack);
    expect(stackTotal(s.addonStack)).toBe(s.addonChips);
    expect(s.warnings).toEqual([]);
  });

  it('começa com a menor ficha de small blind e os blinds só sobem', () => {
    const levels = blindsOnly(generateStructure(base).levels);
    expect(levels[0]).toMatchObject({ smallBlind: 25, bigBlind: 50 });
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i].bigBlind).toBeGreaterThan(levels[i - 1].bigBlind);
      expect(levels[i].bigBlind).toBe(levels[i].smallBlind * 2);
    }
  });

  it('o small blind sempre dá para pagar com as fichas que ainda estão em jogo', () => {
    const s = generateStructure({ ...base, kit: kit500, players: 10 });
    let smallest = 25;
    for (const level of s.levels) {
      if (level.kind === 'break' && level.colorUp) {
        smallest = Number(/por \D+\((\d+)\)/.exec(level.colorUp)![1]);
      }
      if (level.kind === 'level') expect(level.smallBlind % smallest).toBe(0);
    }
  });

  it('blinds sobem até ~1/25 das fichas em jogo, mais 3 níveis de reserva', () => {
    const s = generateStructure(base);
    const bbs = blindsOnly(s.levels).map((l) => l.bigBlind);
    const target = s.expectedChipsInPlay / 25;
    expect(bbs.filter((bb) => bb >= target)).toHaveLength(4);
    expect(bbs[bbs.length - 1]).toBeLessThanOrEqual(s.expectedChipsInPlay * 2);
  });

  it('o tempo do nível não muda os blinds, só a duração', () => {
    const noBreaks = { ...base, breakEveryMinutes: null, addon: { enabled: false } };
    const fast = generateStructure({ ...noBreaks, levelMinutes: 10 });
    const slow = generateStructure({ ...noBreaks, levelMinutes: 30 });
    expect(blindsOnly(fast.levels).map((l) => l.bigBlind)).toEqual(blindsOnly(slow.levels).map((l) => l.bigBlind));
    expect(blindsOnly(fast.levels).every((l) => l.minutes === 10)).toBe(true);
  });

  it('intervalo do add-on logo depois do último nível de rebuy', () => {
    const s = generateStructure(base);
    expect(s.rebuyUntilLevel).toBe(3);
    const numbers = levelNumbers(s.levels);
    const at = numbers.indexOf(3);
    expect(s.levels[at + 1]).toMatchObject({ kind: 'break', addon: true });
  });

  it('sem rebuy e sem add-on, não tem período de rebuy', () => {
    const s = generateStructure({ ...base, rebuy: { enabled: false, maxPerPlayer: null }, addon: { enabled: false } });
    expect(s.rebuyUntilLevel).toBeNull();
    expect(s.levels.some((l) => l.kind === 'break' && l.addon)).toBe(false);
  });

  it('troca as fichas pequenas (color up) e sempre sobram pelo menos 2 cores', () => {
    const s = generateStructure({ ...base, kit: kit500, players: 10 });
    const colorUps = s.levels.filter((l) => l.kind === 'break' && l.colorUp);
    expect(colorUps.length).toBeGreaterThan(0);
    expect(colorUps.length).toBeLessThanOrEqual(kit500.length - 2);
  });

  it('avisa quando o kit não dá com rebuys e add-on', () => {
    const s = generateStructure({ ...base, kit: kit300, players: 14 });
    expect(s.startingStack).toBeGreaterThan(0);
    expect(s.warnings.join(' ')).toMatch(/faltam/);
  });

  it('avisa quando o kit não dá nem para os jogadores', () => {
    const s = generateStructure({ ...base, players: 40 });
    expect(s.levels).toEqual([]);
    expect(s.warnings).toEqual(['O kit não tem fichas suficientes para 40 jogadores.']);
  });
});

describe('checkStructure', () => {
  it('aceita a estrutura gerada', () => {
    expect(checkStructure(generateStructure(base).levels)).toEqual([]);
  });
  it('acha os problemas de uma estrutura editada', () => {
    const levels: StructureLevel[] = [
      { kind: 'level', smallBlind: 100, bigBlind: 50, ante: 0, minutes: 20 },
      { kind: 'break', minutes: 0, colorUp: null, addon: false },
    ];
    expect(checkStructure(levels)).toEqual([
      'Nível 1: o big blind não pode ser menor que o small.',
      'Intervalo: a duração precisa ser de 1 a 240 minutos.',
    ]);
  });
});

describe('placeBreaks', () => {
  const lvl = (bb: number, minutes = 20): StructureLevel => ({
    kind: 'level',
    smallBlind: bb / 2,
    bigBlind: bb,
    ante: 0,
    minutes,
  });
  const levels = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => lvl(n * 100));
  const breakAfter = (l: StructureLevel[]) => {
    const numbers = levelNumbers(l);
    return l.flatMap((x, i) => (x.kind === 'break' ? [numbers[i - 1]] : []));
  };

  it('intervalo a cada 1h com níveis de 20 min: depois dos níveis 3, 6 e 9', () => {
    expect(breakAfter(placeBreaks(levels, 60, 10))).toEqual([3, 6, 9]);
  });
  it('a cada 2h: depois dos níveis 6; a cada 1h30: depois do 5 (100 min) e do 9 (180 min)', () => {
    expect(breakAfter(placeBreaks(levels, 120, 10))).toEqual([6]);
    expect(breakAfter(placeBreaks(levels, 90, 10))).toEqual([5, 9]);
  });
  it('troca os intervalos antigos, com a duração nova', () => {
    const old: StructureLevel[] = [lvl(100), { kind: 'break', minutes: 5, colorUp: null, addon: false }, ...levels];
    const result = placeBreaks(old, 60, 15);
    expect(breakAfter(result)).toEqual([3, 6, 9]);
    expect(result.filter((x) => x.kind === 'break').every((x) => x.minutes === 15)).toBe(true);
    expect(result.filter((x) => x.kind === 'level')).toHaveLength(11);
  });
  it('sem intervalo: só os níveis', () => {
    expect(placeBreaks(levels, null, 10)).toEqual(levels);
  });
  it('a troca de fichas vai para o primeiro intervalo novo depois do mesmo nível', () => {
    const old: StructureLevel[] = [
      ...levels.slice(0, 3),
      { kind: 'break', minutes: 10, colorUp: 'Trocar as brancas', addon: false },
      ...levels.slice(3),
    ];
    const result = placeBreaks(old, 120, 10);
    const breaks = result.filter((x) => x.kind === 'break');
    expect(breaks).toEqual([{ kind: 'break', minutes: 10, colorUp: 'Trocar as brancas', addon: false }]);
  });
  it('o gerador respeita o intervalo escolhido (sem intervalo, só o do add-on na 1ª hora)', () => {
    const every2h = generateStructure({ ...base, breakEveryMinutes: 120 });
    expect(breakAfter(every2h.levels).slice(0, 2)).toEqual([6, 12]); // rebuy e add-on até o 1º intervalo
    const none = generateStructure({ ...base, breakEveryMinutes: null });
    expect(breakAfter(none.levels)).toEqual([3]);
  });
});

describe('intervalo do add-on sem intervalos normais', () => {
  it('com add-on: um intervalo só, marcado para andar junto com o fim do rebuy', () => {
    const s = generateStructure({ ...base, breakEveryMinutes: null, addon: { enabled: true } });
    const breaks = s.levels.filter((l) => l.kind === 'break');
    expect(breaks).toHaveLength(1);
    expect(breaks[0]).toMatchObject({ addon: true, addedForAddon: true });
  });
  it('sem add-on: nenhum intervalo', () => {
    const s = generateStructure({ ...base, breakEveryMinutes: null, addon: { enabled: false } });
    expect(s.levels.some((l) => l.kind === 'break')).toBe(false);
  });
});

describe('checkStructure: limite do banco', () => {
  it('recusa blind acima do máximo', () => {
    expect(
      checkStructure([{ kind: 'level', smallBlind: 2_048_000_000, bigBlind: 4_096_000_000, ante: 0, minutes: 5 }]),
    ).toEqual(['Nível 1: os blinds passam do máximo (1.000.000.000).']);
  });
});

describe('resizeLevels', () => {
  it('muda só os níveis', () => {
    const resized = resizeLevels(
      [
        { kind: 'level', smallBlind: 25, bigBlind: 50, ante: 0, minutes: 20 },
        { kind: 'break', minutes: 10, colorUp: null, addon: false },
      ],
      15,
    );
    expect(resized.map((l) => l.minutes)).toEqual([15, 10]);
  });
});

describe('stackRows', () => {
  it('multiplica quantidade por valor, pula cores zeradas e soma', () => {
    const { rows, total } = stackRows([
      { color: 'Branca', value: 25, count: 8 },
      { color: 'Vermelha', value: 100, count: 0 },
      { color: 'Verde', value: 500, count: 3 },
    ]);
    expect(rows).toEqual([
      { color: 'Branca', value: 25, count: 8, total: 200 },
      { color: 'Verde', value: 500, count: 3, total: 1500 },
    ]);
    expect(total).toBe(1700);
  });
});

describe('fichas pequenas e kit cor por cor', () => {
  const kitDono = [
    { color: 'Branca', value: 10, quantity: 100 },
    { color: 'Vermelha', value: 50, quantity: 50 },
    { color: 'Verde', value: 250, quantity: 50 },
    { color: 'Azul', value: 500, quantity: 50 },
    { color: 'Preta', value: 1000, quantity: 50 },
  ];

  it('distributeStack respeita o mínimo em fichas pequenas', () => {
    const stack = distributeStack(kitDono, [20, 20, 20, 20, 20], 2000, {
      minimums: [8, 3],
      maxShare: 4,
      minSmallValue: 300,
    });
    expect(stack).not.toBeNull();
    expect(stack![0].count * 10 + stack![1].count * 50).toBeGreaterThanOrEqual(300);
    expect(stack!.find((c) => c.value === 1000)?.count).toBe(0);
  });

  it('5 jogadores com o kit do dono: fichas pequenas para os primeiros blinds e tudo cabe no kit', () => {
    const s = generateStructure({ ...base, players: 5, kit: kitDono, rebuy: { enabled: true, maxPerPlayer: 1 } });
    const blinds = blindsOnly(s.levels);
    // Até o primeiro intervalo os blinds vão a 30/60: as brancas e vermelhas pagam pelo menos 5 big blinds disso.
    expect(s.stack[0].count * 10 + s.stack[1].count * 50).toBeGreaterThanOrEqual(5 * blinds[2].bigBlind);
    expect(s.addonChips).toBe(4 * s.startingStack);
    expect(s.warnings).toEqual([]);
    expect(
      kitShortage(kitDono, [
        { stack: s.stack, times: 5 },
        { stack: s.rebuyStack, times: 3 },
        { stack: s.addonStack, times: 5 },
      ]),
    ).toEqual([]);
  });

  it('kitShortage e formatShortage dizem o que falta de cada cor', () => {
    const stack = [
      { color: 'Branca', value: 10, count: 10 },
      { color: 'Vermelha', value: 50, count: 8 },
    ];
    const shortage = kitShortage(kitDono, [{ stack, times: 12 }]);
    expect(shortage).toEqual([
      { color: 'Branca', value: 10, missing: 20 },
      { color: 'Vermelha', value: 50, missing: 46 },
    ]);
    expect(formatShortage(shortage)).toBe('20 Branca (10) e 46 Vermelha (50)');
  });

  it('o texto da troca de cor explica a conta', () => {
    expect(colorUpText({ color: 'Branca', value: 10 }, { color: 'Vermelha', value: 50 })).toBe(
      'Trocar as fichas Branca (10) por Vermelha (50): cada 5 Branca = 1 Vermelha',
    );
  });
});
