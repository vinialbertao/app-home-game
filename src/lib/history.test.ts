import { describe, expect, it } from '@jest/globals';

import { historyNet } from './history';

describe('historyNet', () => {
  it('recebido − pago, por jogo', () => {
    const net = historyNet(
      [
        { gameId: 'g1', fromPlayerId: 'eu', toPlayerId: 'ana', amountCents: 3000 },
        { gameId: 'g1', fromPlayerId: 'bia', toPlayerId: 'eu', amountCents: 1000 },
        { gameId: 'g2', fromPlayerId: 'caio', toPlayerId: 'eu', amountCents: 5000 },
        { gameId: 'g2', fromPlayerId: 'eu', toPlayerId: 'dani', amountCents: 2000 },
        { gameId: 'g3', fromPlayerId: 'x', toPlayerId: 'y', amountCents: 9999 },
      ],
      new Set(['eu']),
    );
    expect(net.get('g1')).toBe(-2000);
    expect(net.get('g2')).toBe(3000);
    expect(net.get('g3')).toBe(0);
  });
  it('a mesma pessoa em dois grupos (dois nomes) soma os dois', () => {
    const net = historyNet(
      [{ gameId: 'g', fromPlayerId: 'eu2', toPlayerId: 'eu1', amountCents: 500 }],
      new Set(['eu1', 'eu2']),
    );
    expect(net.get('g')).toBe(0);
  });
});
