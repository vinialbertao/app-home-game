import { describe, expect, it } from '@jest/globals';

import { blindsText, clockState, formatClock, isAddonBreak, levelAnnouncement, levelTimeline } from './clock';
import type { StructureLevel } from './structure';

const MIN = 60_000;
const level = (bb: number, minutes = 20, ante = 0): StructureLevel => ({
  kind: 'level',
  smallBlind: bb / 2,
  bigBlind: bb,
  ante,
  minutes,
});
const pause = (addon = false): StructureLevel => ({ kind: 'break', minutes: 10, colorUp: null, addon });
const levels = [level(50), level(100), pause(true), level(200), level(400)];
const t0 = Date.UTC(2026, 11, 3, 20, 0, 0);

describe('clockState', () => {
  it('antes de começar não tem relógio', () => {
    expect(clockState({ levels, currentLevel: null, levelStartedAt: null, pausedAt: null, now: t0 })).toBeNull();
  });
  it('no meio do nível 1', () => {
    const s = clockState({ levels, currentLevel: 1, levelStartedAt: t0, pausedAt: null, now: t0 + 5 * MIN })!;
    expect(s).toMatchObject({ position: 1, levelNumber: 1, remainingMs: 15 * MIN, paused: false, ended: false });
    expect(s.nextLevel).toMatchObject({ bigBlind: 100 });
  });
  it('anda sozinho para o próximo nível quando o tempo acaba', () => {
    const s = clockState({ levels, currentLevel: 1, levelStartedAt: t0, pausedAt: null, now: t0 + 25 * MIN })!;
    expect(s).toMatchObject({ position: 2, levelNumber: 2, remainingMs: 15 * MIN, startedAt: t0 + 20 * MIN });
  });
  it('anda vários níveis de uma vez (ninguém abriu o app) e entra no intervalo do add-on', () => {
    const s = clockState({ levels, currentLevel: 1, levelStartedAt: t0, pausedAt: null, now: t0 + 43 * MIN })!;
    expect(s).toMatchObject({ position: 3, levelNumber: null, remainingMs: 7 * MIN });
    expect(isAddonBreak(s)).toBe(true);
    expect(s.nextLevel).toMatchObject({ bigBlind: 200 });
  });
  it('pausado: o tempo para no momento da pausa', () => {
    const s = clockState({
      levels,
      currentLevel: 1,
      levelStartedAt: t0,
      pausedAt: t0 + 5 * MIN,
      now: t0 + 60 * MIN,
    })!;
    expect(s).toMatchObject({ position: 1, remainingMs: 15 * MIN, paused: true });
  });
  it('no último nível o relógio para em zero e marca o fim da estrutura', () => {
    const s = clockState({ levels, currentLevel: 5, levelStartedAt: t0, pausedAt: null, now: t0 + 90 * MIN })!;
    expect(s).toMatchObject({ position: 5, remainingMs: 0, ended: true, nextLevel: null });
  });
});

describe('formatClock', () => {
  it.each([
    [754_000, '12:34'],
    [59_100, '01:00'],
    [0, '00:00'],
    [3_754_000, '1:02:34'],
  ])('%i ms → %s', (ms, text) => expect(formatClock(ms)).toBe(text));
});

describe('textos', () => {
  it('blinds com ante', () => expect(blindsText(level(400, 20, 50) as never)).toBe('200 / 400 · ante 50'));
  it('fala a subida de blind e o último nível de rebuy', () => {
    expect(levelAnnouncement(level(200), 2, 2)).toBe('Nível 2. Blinds subindo para 100 e 200. Último nível de rebuy.');
  });
  it('fala o intervalo do add-on e a troca de fichas', () => {
    expect(
      levelAnnouncement(
        { kind: 'break', minutes: 10, colorUp: 'Trocar as fichas Branca (25) por Vermelha (100)', addon: true },
        null,
        2,
      ),
    ).toBe('Intervalo de 10 minutos. Hora do add-on. Trocar as fichas Branca (25) por Vermelha (100).');
  });
});

describe('levelTimeline', () => {
  const list: StructureLevel[] = [
    { kind: 'level', smallBlind: 25, bigBlind: 50, ante: 0, minutes: 20 },
    { kind: 'break', minutes: 10, colorUp: null, addon: true },
    { kind: 'level', smallBlind: 50, bigBlind: 100, ante: 0, minutes: 20 },
  ];

  it('marca o que passou, o atual e os próximos, numerando só os níveis', () => {
    const rows = levelTimeline(list, 2);
    expect(rows.map((r) => r.status)).toEqual(['past', 'current', 'next']);
    expect(rows.map((r) => r.levelNumber)).toEqual([1, null, 2]);
    expect(rows.map((r) => r.position)).toEqual([1, 2, 3]);
  });

  it('antes de começar, tudo é próximo', () => {
    expect(levelTimeline(list, null).every((r) => r.status === 'next')).toBe(true);
  });
});
