import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { useEffect, useRef, useState } from 'react';

/**
 * Alertas do torneio no celular: voz, vibração e tela sempre ligada.
 * A voz sai por padrão só no celular do host; cada um liga ou desliga no próprio celular (fica guardado nele).
 */

const VOICE_KEY = 'mesafinal.voice';

function readVoice(): 'on' | 'off' | null {
  try {
    const value = globalThis.localStorage?.getItem(VOICE_KEY);
    return value === 'on' || value === 'off' ? value : null;
  } catch {
    return null;
  }
}

function writeVoice(value: 'on' | 'off') {
  try {
    globalThis.localStorage?.setItem(VOICE_KEY, value);
  } catch {
    // sem armazenamento: vale só enquanto a tela estiver aberta
  }
}

/** Voz ligada neste celular? Padrão: ligada só para o host. */
export function useVoiceSetting(isHost: boolean): [boolean, (on: boolean) => void] {
  const [saved, setSaved] = useState(readVoice);
  const enabled = saved === null ? isHost : saved === 'on';
  return [
    enabled,
    (on: boolean) => {
      const value = on ? 'on' : 'off';
      writeVoice(value);
      setSaved(value);
    },
  ];
}

export function speak(text: string) {
  Speech.stop();
  Speech.speak(text, { language: 'pt-BR', rate: 1.0 });
}

export function vibrate(kind: 'level' | 'warning' = 'level') {
  void Haptics.notificationAsync(
    kind === 'level' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning,
  ).catch(() => undefined);
}

/** Relógio da tela: o "agora" atualiza a cada `ms` (padrão 1 s). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** Tela sempre ligada enquanto `on` for true (host e dealers durante o torneio). */
export function useKeepScreenOn(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const tag = 'mesafinal-tournament';
    void activateKeepAwakeAsync(tag).catch(() => undefined);
    return () => {
      void deactivateKeepAwake(tag).catch(() => undefined);
    };
  }, [on]);
}

/**
 * Chama `onChange(atual)` quando o valor muda (não na primeira vez que a tela abre).
 * Usado para falar e vibrar quando o nível muda ou alguém faz rebuy.
 */
export function useOnChange<T>(value: T, onChange: (value: T, previous: T) => void) {
  const previous = useRef(value);
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  });
  useEffect(() => {
    if (previous.current !== value) {
      const before = previous.current;
      previous.current = value;
      callback.current(value, before);
    }
  }, [value]);
}
