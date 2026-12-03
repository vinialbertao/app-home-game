import type { ShotClockSettings } from './tournament';

/** Relógio da jogada de uma mesa, como vem do banco (ms desde 1970 em `startedAt`). */
export type ShotClock = {
  tableId: string;
  gamePlayerId: string | null;
  street: 'preflop' | 'postflop';
  startedAt: number | null;
  baseSeconds: number;
  extraSeconds: number;
};

/** Quanto falta (ms) para quem está com a vez. null = relógio parado. */
export function shotRemainingMs(clock: ShotClock | undefined, now: number): number | null {
  if (!clock || clock.gamePlayerId === null || clock.startedAt === null) return null;
  return Math.max(0, clock.startedAt + (clock.baseSeconds + clock.extraSeconds) * 1000 - now);
}

/** O relógio da jogada vale neste nível? (ligado e a partir do nível escolhido; intervalo não tem relógio) */
export function shotClockOn(settings: ShotClockSettings, levelNumber: number | null): boolean {
  return settings.enabled && levelNumber !== null && levelNumber >= settings.fromLevel;
}

/** Segundos que aparecem na tela: arredonda para cima (mostra 1 até zerar). */
export function shotSeconds(remainingMs: number): number {
  return Math.ceil(remainingMs / 1000);
}

/**
 * Diferença entre o relógio do servidor e o do celular (ms). Cada celular soma isso ao seu "agora", para todos
 * contarem igual mesmo com o relógio do aparelho um pouco errado. `sentAt`/`receivedAt` são do celular.
 */
export function serverOffset(serverNow: number, sentAt: number, receivedAt: number): number {
  return Math.round(serverNow - (sentAt + receivedAt) / 2);
}
