import type { Cents } from './money';

/**
 * Histórico (Meus dados): o saldo de cada jogo sai das transferências do acerto — o que a pessoa recebeu menos o que
 * pagou. Vale para o cash e para o torneio (inclusive para o host, que no torneio não tem transferência com ele
 * mesmo: o que entra e sai dele é exatamente o saldo dele).
 */
export type HistoryTransfer = { gameId: string; fromPlayerId: string; toPlayerId: string; amountCents: Cents };

export function historyNet(transfers: HistoryTransfer[], myPlayerIds: Set<string>): Map<string, Cents> {
  const net = new Map<string, Cents>();
  for (const t of transfers) {
    const add =
      (myPlayerIds.has(t.toPlayerId) ? t.amountCents : 0) - (myPlayerIds.has(t.fromPlayerId) ? t.amountCents : 0);
    net.set(t.gameId, (net.get(t.gameId) ?? 0) + add);
  }
  return net;
}
