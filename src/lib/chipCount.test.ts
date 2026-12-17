import { describe, expect, it } from '@jest/globals';

import type { StructureLevel } from './structure';

import {
  averageStack,
  bigBlinds,
  checkChipCount,
  checkCount,
  chipRound,
  currentBigBlind,
  playedLevelNumber,
  estimateStacks,
  formatStack,
  rankStacks,
  sumByColor,
  totalChips,
  type ChipPlayer,
  countedThisRound,
} from './chipCount';

const on = { enabled: true, everyLevels: 2 };

describe('chipRound', () => {
  it('a cada 2 níveis: 1–2 → 0, 3–4 → 1, 5 → 2', () => {
    expect([1, 2, 3, 4, 5].map((n) => chipRound(on, n))).toEqual([0, 0, 1, 1, 2]);
  });
  it('a cada 1 nível: toda subida de blind abre uma rodada', () => {
    expect([1, 2, 3].map((n) => chipRound({ enabled: true, everyLevels: 1 }, n))).toEqual([0, 1, 2]);
  });
  it('desligada ou sem nível: sempre 0', () => {
    expect(chipRound({ enabled: false, everyLevels: 1 }, 9)).toBe(0);
    expect(chipRound(undefined, 9)).toBe(0);
    expect(chipRound(on, null)).toBe(0);
  });
});

const at = (minute: number) => new Date(Date.UTC(2026, 11, 5, 20, minute)).toISOString();

const players: ChipPlayer[] = [
  // Contou 9.000 aos 40 min e fez rebuy de 5.000 aos 50 min.
  {
    id: 'a',
    name: 'Ana',
    entries: [
      { chips: 5000, createdAt: at(0) },
      { chips: 5000, createdAt: at(50) },
    ],
    count: { chips: 9000, countedAt: at(40) },
  },
  // Contou antes da rodada atual (aos 10 min).
  { id: 'b', name: 'Bia', entries: [{ chips: 5000, createdAt: at(0) }], count: { chips: 4000, countedAt: at(10) } },
  // Nunca contou: fica com o que recebeu.
  { id: 'c', name: 'Caio', entries: [{ chips: 5000, createdAt: at(0) }], count: null },
];

describe('estimateStacks', () => {
  const stacks = estimateStacks(players, at(30));
  it('última contagem + o que entrou depois dela', () => {
    expect(stacks[0]).toEqual({ id: 'a', name: 'Ana', chips: 14000, status: 'fresh' });
  });
  it('contagem de rodada anterior fica desatualizada', () => {
    expect(stacks[1]).toMatchObject({ chips: 4000, status: 'stale' });
  });
  it('quem nunca contou fica com tudo o que recebeu', () => {
    expect(stacks[2]).toMatchObject({ chips: 5000, status: 'never' });
  });
  it('sem rodada aberta, quem contou está em dia', () => {
    expect(estimateStacks(players, null)[1].status).toBe('fresh');
  });
});

describe('rankStacks', () => {
  it('do maior para o menor, empate em ordem alfabética', () => {
    const ranked = rankStacks([
      { id: '1', name: 'Zé', chips: 5000, status: 'fresh' },
      { id: '2', name: 'Ana', chips: 5000, status: 'fresh' },
      { id: '3', name: 'Bia', chips: 9000, status: 'fresh' },
    ]);
    expect(ranked.map((r) => r.name)).toEqual(['Bia', 'Ana', 'Zé']);
  });
});

describe('totais, stack médio e big blinds', () => {
  it('total de fichas e stack médio', () => {
    const total = totalChips(players.flatMap((p) => p.entries));
    expect(total).toBe(20000);
    expect(averageStack(total, 3)).toBe(6667);
    expect(averageStack(total, 0)).toBe(0);
  });
  it('big blinds: inteiro a partir de 10, uma casa abaixo', () => {
    expect(bigBlinds(15000, 500)).toBe(30);
    expect(bigBlinds(3750, 500)).toBe(7.5);
    expect(bigBlinds(1000, 0)).toBeNull();
  });
  it('formato "15.000 (30 BB)"', () => {
    expect(formatStack(15000, 500)).toBe('15.000 (30 BB)');
    expect(formatStack(3750, 500)).toBe('3.750 (7,5 BB)');
    expect(formatStack(3750, null)).toBe('3.750');
  });
});

describe('checkCount', () => {
  it('falta gente: diz quantos', () => {
    expect(checkCount(estimateStacks(players, at(30)), 20000)).toEqual({ complete: false, counted: 1, missing: 2 });
  });
  it('todos contaram: compara com o total', () => {
    const fresh = [
      { id: 'a', name: 'Ana', chips: 12000, status: 'fresh' as const },
      { id: 'b', name: 'Bia', chips: 8000, status: 'fresh' as const },
    ];
    expect(checkCount(fresh, 20000)).toEqual({ complete: true, counted: 2, difference: 0 });
    expect(checkCount(fresh, 22500)).toEqual({ complete: true, counted: 2, difference: -2500 });
  });
});

describe('sumByColor e checkChipCount', () => {
  it('soma quantidade × valor', () => {
    expect(
      sumByColor([
        { value: 25, count: 8 },
        { value: 100, count: 10 },
        { value: 500, count: 0 },
      ]),
    ).toBe(1200);
  });
  it('campo vazio ou inválido: null', () => {
    expect(sumByColor([{ value: 25, count: null }])).toBeNull();
    expect(sumByColor([{ value: 25, count: -1 }])).toBeNull();
  });
  it('configuração', () => {
    expect(checkChipCount(on)).toBeNull();
    expect(checkChipCount({ enabled: true, everyLevels: 0 })).toBe('A contagem de fichas é a cada 1 nível ou mais.');
    expect(checkChipCount({ enabled: false, everyLevels: 0 })).toBeNull();
  });
});

describe('playedLevelNumber e currentBigBlind', () => {
  const lv = (bb: number): StructureLevel => ({
    kind: 'level',
    smallBlind: bb / 2,
    bigBlind: bb,
    ante: 0,
    minutes: 20,
  });
  const pause: StructureLevel = { kind: 'break', minutes: 10, colorUp: null, addon: false };
  const levels = [lv(50), lv(100), pause, lv(200)];
  it('no intervalo conta o último nível jogado', () => {
    expect([1, 2, 3, 4].map((p) => playedLevelNumber(levels, p))).toEqual([1, 2, 2, 3]);
    expect(playedLevelNumber(levels, null)).toBeNull();
  });
  it('big blind: o do nível; no intervalo, o do próximo', () => {
    expect([1, 2, 3, 4].map((p) => currentBigBlind(levels, p))).toEqual([50, 100, 200, 200]);
    expect(currentBigBlind([lv(50), pause], 2)).toBe(50);
  });
});

describe('countedThisRound', () => {
  it('vale quando contou depois do começo da rodada', () => {
    expect(countedThisRound('2026-12-05T20:10:00Z', '2026-12-05T20:00:00Z')).toBe(true);
    expect(countedThisRound('2026-12-05T19:50:00Z', '2026-12-05T20:00:00Z')).toBe(false);
  });
  it('sem rodada aberta, qualquer contagem vale; sem contagem, não', () => {
    expect(countedThisRound('2026-12-05T19:50:00Z', null)).toBe(true);
    expect(countedThisRound(null, null)).toBe(false);
  });
});
