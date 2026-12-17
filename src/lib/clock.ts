import { formatChipValue } from './kit';
import { levelNumbers, type StructureLevel } from './structure';

/**
 * Relógio dos níveis do torneio. Tudo vem do banco: posição atual (`currentLevel`, 1 = primeiro item da lista,
 * contando intervalos), quando ela começou (`levelStartedAt`) e se está pausado (`pausedAt`).
 * Cada celular calcula o mesmo relógio. Se o tempo do nível já passou, o relógio "anda" sozinho pelos próximos
 * níveis (mesmo que ninguém tenha gravado ainda); o celular do host grava a nova posição.
 */

export type ClockInput = {
  levels: StructureLevel[];
  currentLevel: number | null;
  /** ms desde 1970 (Date.parse do banco) */
  levelStartedAt: number | null;
  pausedAt: number | null;
  now: number;
};

export type ClockState = {
  /** Posição do item atual (1 = primeiro). */
  position: number;
  level: StructureLevel;
  /** Número do nível (1, 2, 3...) ou null se é intervalo. */
  levelNumber: number | null;
  /** Quando começou o item atual (ms). */
  startedAt: number;
  remainingMs: number;
  paused: boolean;
  /** Próximo nível de jogo (pula intervalos), se houver. */
  nextLevel: Extract<StructureLevel, { kind: 'level' }> | null;
  /** Próximo item da lista (nível ou intervalo), se houver. */
  next: StructureLevel | null;
  /** Acabou a estrutura: está no último item e o tempo zerou. */
  ended: boolean;
};

const MINUTE = 60_000;

export function clockState({ levels, currentLevel, levelStartedAt, pausedAt, now }: ClockInput): ClockState | null {
  if (levels.length === 0 || currentLevel === null || levelStartedAt === null) return null;
  let position = Math.min(Math.max(currentLevel, 1), levels.length);
  let startedAt = levelStartedAt;
  const reference = pausedAt ?? now;

  // Anda pelos níveis cujo tempo já acabou.
  while (position < levels.length && reference - startedAt >= levels[position - 1].minutes * MINUTE) {
    startedAt += levels[position - 1].minutes * MINUTE;
    position++;
  }

  const level = levels[position - 1];
  const remainingMs = Math.max(0, level.minutes * MINUTE - (reference - startedAt));
  const numbers = levelNumbers(levels);
  const following = levels.slice(position);
  const nextLevel = (following.find((l) => l.kind === 'level') as ClockState['nextLevel']) ?? null;

  return {
    position,
    level,
    levelNumber: numbers[position - 1],
    startedAt,
    remainingMs,
    paused: pausedAt !== null,
    nextLevel,
    next: following[0] ?? null,
    ended: position === levels.length && remainingMs === 0,
  };
}

/** 754000 → "12:34"; acima de 1 hora → "1:02:34". */
export function formatClock(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function blindsText(level: Extract<StructureLevel, { kind: 'level' }>): string {
  const blinds = `${formatChipValue(level.smallBlind)} / ${formatChipValue(level.bigBlind)}`;
  return level.ante ? `${blinds} · ante ${formatChipValue(level.ante)}` : blinds;
}

/**
 * O que o app fala quando entra num novo item: "Blinds subindo para 200 / 400", "Intervalo de 10 minutos.
 * Hora do add-on." e o aviso de último nível de rebuy.
 */
export function levelAnnouncement(
  level: StructureLevel,
  levelNumber: number | null,
  rebuyUntilLevel: number | null,
): string {
  if (level.kind === 'break') {
    const parts = [`Intervalo de ${level.minutes} minutos.`];
    if (level.addon) parts.push('Hora do add-on.');
    if (level.colorUp) parts.push(`${level.colorUp}.`);
    return parts.join(' ');
  }
  const speech = `Nível ${levelNumber}. Blinds subindo para ${level.smallBlind} e ${level.bigBlind}.`;
  const ante = level.ante ? ` Ante de ${level.ante}.` : '';
  const lastRebuy = rebuyUntilLevel !== null && levelNumber === rebuyUntilLevel ? ' Último nível de rebuy.' : '';
  return speech + ante + lastRebuy;
}

/** O intervalo atual é o do add-on? (só nele dá para fazer add-on) */
export function isAddonBreak(state: ClockState | null): boolean {
  return state !== null && state.level.kind === 'break' && state.level.addon;
}

export type TimelineRow = {
  /** Posição na lista (1 = primeiro item, contando intervalos). */
  position: number;
  level: StructureLevel;
  /** Número do nível (1, 2, 3...) ou null se é intervalo. */
  levelNumber: number | null;
  status: 'past' | 'current' | 'next';
};

/**
 * Lista de níveis e intervalos para mostrar no torneio em jogo: o que já passou, o atual e os próximos.
 * `position` null = o torneio ainda não começou (tudo é "próximo").
 */
export function levelTimeline(levels: StructureLevel[], position: number | null): TimelineRow[] {
  const numbers = levelNumbers(levels);
  return levels.map((level, i) => {
    const at = i + 1;
    const status = position === null || at > position ? 'next' : at === position ? 'current' : 'past';
    return { position: at, level, levelNumber: numbers[i], status };
  });
}
