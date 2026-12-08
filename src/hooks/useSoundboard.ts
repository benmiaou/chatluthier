import { useCallback, useEffect, useRef, useState } from 'react';
import type { Sound } from '../types/sound';
import { handleError } from '../utils/logger';

const ASSET_PREFIX = '/assets/soundboard/';

export function useSoundboard(userId: string | null): {
  sounds: Sound[];
  allSounds: Sound[];
  volume: number;
  setVolume: (volume: number) => void;
  context: string;
  setContext: (context: string) => void;
  loadSounds: () => Promise<void>;
  playSound: (sound: Sound) => void;
  stopAll: () => void;
} {
  const [sounds, setSounds] = useState<Sound[]>([]);
  const [volume, setVolume] = useState(0.5);
  const [context, setContext] = useState('All');
  // Track live Audio elements so stopAll can actually stop them
  const activeAudiosRef = useRef<HTMLAudioElement[]>([]);

  const loadSounds = useCallback(async () => {
    try {
      const main: Sound[] = await fetch('/soundboard', { credentials: 'include' }).then((r) =>
        r.json()
      );
      let userSounds: Sound[] = [];
      if (userId) {
        userSounds = await fetch(`/soundboard?userId=${userId}`, {
          credentials: 'include',
        }).then((r) => r.json());
      }
      const merged = main.map((s) => {
        const u = userSounds.find((us) => us.filename === s.filename);
        const base = u ? { ...s, ...u } : s;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return { ...base, name: base.name ?? (base as any).display_name ?? base.filename };
      });
      setSounds(merged.filter((s) => s.isEnabled !== false));
    } catch (err) {
      handleError(err, 'useSoundboard.loadSounds');
    }
  }, [userId]);

  useEffect(() => {
    const load = async () => {
      await loadSounds();
    };
    load();
  }, [loadSounds]);

  useEffect(() => {
    const handler = () => {
      loadSounds().catch(() => {});
    };
    window.addEventListener('soundsUpdated', handler);
    return () => window.removeEventListener('soundsUpdated', handler);
  }, [loadSounds]);

  const playSound = useCallback(
    (sound: Sound): void => {
      const audio = new Audio(`${ASSET_PREFIX}${sound.filename}`);
      audio.volume = volume;
      activeAudiosRef.current.push(audio);
      audio.onended = () => {
        activeAudiosRef.current = activeAudiosRef.current.filter((a) => a !== audio);
      };
      audio.play().catch(() => {});
    },
    [volume]
  );

  const handleSetVolume = useCallback((v: number) => {
    setVolume(v);
  }, []);

  const stopAll = useCallback(() => {
    activeAudiosRef.current.forEach((audio) => {
      audio.pause();
      audio.currentTime = 0;
    });
    activeAudiosRef.current = [];
  }, []);

  return {
    sounds:
      context === 'All' ? sounds : sounds.filter((s) => s.contexts?.includes(context) ?? false),
    allSounds: sounds,
    volume,
    context,
    setContext,
    loadSounds,
    playSound,
    setVolume: handleSetVolume,
    stopAll,
  };
}
