import { describe, expect, it } from '@jest/globals';

import {
  buildResult,
  buildTournamentSummary,
  championPrizes,
  checkResult,
  hostTransfers,
  poolForAlive,
  splitByChips,
  splitEqual,
  type ResultPlayer,
} from './tournamentResult';

// 6 jogadores, buy-in R$ 50; Bia fez 1 rebuy; Caio fez add-on de R$ 30. Total: 300 + 50 + 30 = R$ 380.
// Premiação 50/30/20.
const percents = [50, 30, 20];
const pool = 38000;
const p = (id: string, name: string, spent: number, out: number | null): ResultPlayer => ({
  id,
  playerId: `pl-${id}`,
  name,
  spentCents: spent,
  eliminatedPosition: out,
});
const finished = [
  p('a', 'Ana', 5000, null),
  p('b', 'Bia', 10000, 2),
  p('c', 'Caio', 8000, 3),
  p('d', 'Dani', 5000, 4),
  p('e', 'Edu', 5000, 5),
  p('f', 'Fábio', 5000, 6),
];

describe('sem acordo: o campeão leva o resto', () => {
  const rows = buildResult(finished, pool, percents, championPrizes(finished, pool, percents));
  it('prêmios pelas porcentagens (reais inteiros, sobra no 1º)', () => {
    expect(rows.map((r) => [r.position, r.name, r.prizeCents])).toEqual([
      [1, 'Ana', 19000],
      [2, 'Bia', 11400],
      [3, 'Caio', 7600],
      [4, 'Dani', 0],
      [5, 'Edu', 0],
      [6, 'Fábio', 0],
    ]);
    expect(checkResult(rows, pool)).toBeNull();
  });
  it('saldo = prêmio − gasto', () => {
    expect(rows.map((r) => r.netCents)).toEqual([14000, 1400, -400, -5000, -5000, -5000]);
  });
  it('acerto via host (Ana é a host): negativos mandam para ela, ela manda para os positivos', () => {
    expect(hostTransfers(rows, 'pl-a')).toEqual([
      { fromPlayerId: 'pl-a', toPlayerId: 'pl-b', amountCents: 1400 },
      { fromPlayerId: 'pl-c', toPlayerId: 'pl-a', amountCents: 400 },
      { fromPlayerId: 'pl-d', toPlayerId: 'pl-a', amountCents: 5000 },
      { fromPlayerId: 'pl-e', toPlayerId: 'pl-a', amountCents: 5000 },
      { fromPlayerId: 'pl-f', toPlayerId: 'pl-a', amountCents: 5000 },
    ]);
  });
  it('host que não jogou: todo mundo acerta com ele, e a conta fecha em zero', () => {
    const transfers = hostTransfers(rows, 'pl-host');
    expect(transfers).toHaveLength(6);
    const toHost = transfers.filter((t) => t.toPlayerId === 'pl-host').reduce((s, t) => s + t.amountCents, 0);
    const fromHost = transfers.filter((t) => t.fromPlayerId === 'pl-host').reduce((s, t) => s + t.amountCents, 0);
    expect(toHost).toBe(fromHost);
  });
});

describe('acordo na mesa final', () => {
  const atFinal = [p('a', 'Ana', 5000, null), p('b', 'Bia', 10000, null), ...finished.slice(2)];
  it('o que fica para os vivos = total − prêmios de quem já caiu', () => {
    expect(poolForAlive(pool, percents, atFinal)).toBe(38000 - 7600);
  });
  it('dividir igual e classificar pelo prêmio', () => {
    const [x, y] = splitEqual(30400, 2);
    expect([x, y]).toEqual([15200, 15200]);
    const rows = buildResult(
      atFinal,
      pool,
      percents,
      new Map([
        ['a', x],
        ['b', y],
      ]),
    );
    expect(rows.slice(0, 2).map((r) => r.name)).toEqual(['Ana', 'Bia']);
    expect(checkResult(rows, pool)).toBeNull();
  });
  it('proporcional às fichas, reais inteiros, sobra para o chip leader', () => {
    expect(splitByChips(30400, [20000, 10000])).toEqual([20300, 10100]);
    expect(splitByChips(30400, [0, 0])).toEqual([15200, 15200]);
  });
  it('quem leva mais fica em 1º', () => {
    const rows = buildResult(
      atFinal,
      pool,
      percents,
      new Map([
        ['a', 10000],
        ['b', 20400],
      ]),
    );
    expect(rows[0]).toMatchObject({ name: 'Bia', position: 1, prizeCents: 20400 });
  });
  it('soma errada é recusada', () => {
    const rows = buildResult(
      atFinal,
      pool,
      percents,
      new Map([
        ['a', 10000],
        ['b', 10000],
      ]),
    );
    expect(checkResult(rows, pool)).toMatch(/precisa ser igual ao total/);
  });
});

describe('splitEqual', () => {
  it('sobra vai para o primeiro', () => {
    expect(splitEqual(10050, 3)).toEqual([3450, 3300, 3300]);
  });
});

describe('resumo para o WhatsApp', () => {
  it('classificação e acerto com o host', () => {
    const rows = buildResult(finished, pool, percents, championPrizes(finished, pool, percents));
    const transfers = hostTransfers(rows, 'pl-a');
    const text = buildTournamentSummary({
      groupName: 'Poker de sexta',
      dateLabel: '05/12',
      rows,
      transfers,
      hostName: 'Ana',
      nameOf: (id) => finished.find((f) => f.playerId === id)?.name ?? '?',
      deal: false,
    });
    expect(text).toContain('🏆 1º Ana — prêmio R$ 190,00 (+R$ 140,00)');
    expect(text).toContain('• Dani → Ana: R$ 50,00');
    expect(text).toContain('Acerto com o host (Ana):');
  });
});
