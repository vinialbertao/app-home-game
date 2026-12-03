import { describe, expect, it } from '@jest/globals';

import { serverOffset, shotClockOn, shotRemainingMs, shotSeconds, type ShotClock } from './shotClock';
import { DEFAULT_SHOT_CLOCK } from './tournament';

const t0 = Date.UTC(2026, 11, 3, 21, 0, 0);
const running: ShotClock = {
  tableId: 't',
  gamePlayerId: 'p',
  street: 'preflop',
  startedAt: t0,
  baseSeconds: 20,
  extraSeconds: 0,
};

describe('shotRemainingMs', () => {
  it('parado → null', () => {
    expect(shotRemainingMs({ ...running, gamePlayerId: null }, t0)).toBeNull();
    expect(shotRemainingMs(undefined, t0)).toBeNull();
  });
  it('conta os 20 s', () => expect(shotRemainingMs(running, t0 + 5_000)).toBe(15_000));
  it('time bank soma 30 s', () => expect(shotRemainingMs({ ...running, extraSeconds: 30 }, t0 + 25_000)).toBe(25_000));
  it('não fica negativo', () => expect(shotRemainingMs(running, t0 + 60_000)).toBe(0));
});

describe('shotClockOn', () => {
  it('ligado desde o nível 1', () => expect(shotClockOn(DEFAULT_SHOT_CLOCK, 1)).toBe(true));
  it('intervalo não tem relógio', () => expect(shotClockOn(DEFAULT_SHOT_CLOCK, null)).toBe(false));
  it('só a partir do nível escolhido', () => {
    expect(shotClockOn({ ...DEFAULT_SHOT_CLOCK, fromLevel: 5 }, 4)).toBe(false);
    expect(shotClockOn({ ...DEFAULT_SHOT_CLOCK, fromLevel: 5 }, 5)).toBe(true);
  });
  it('desligado', () => expect(shotClockOn({ ...DEFAULT_SHOT_CLOCK, enabled: false }, 3)).toBe(false));
});

describe('shotSeconds e serverOffset', () => {
  it('arredonda para cima', () => {
    expect(shotSeconds(14_200)).toBe(15);
    expect(shotSeconds(0)).toBe(0);
  });
  it('celular 2 s atrasado → soma 2 s', () => {
    expect(serverOffset(t0 + 2_000, t0 - 100, t0 + 100)).toBe(2_000);
  });
});
