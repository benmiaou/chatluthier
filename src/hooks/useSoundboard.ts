import { useCallback, useRef, useState } from 'react';
import type { Sound } from '../types/sound';
import { handleError } from '../utils/logger';
import { EP } from '../services/endpoints';
import { fetchMergedSounds } from '../services/sounds';
import { useAutoLoadSounds } from './useAutoLoadSounds';
import { ignoreRejection } from '../utils/ignoreRejection';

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
      setSounds(await fetchMergedSounds(userId, EP.soundboard));
    } catch (err) {
      handleError(err, 'useSoundboard.loadSounds');
    }
  }, [userId]);

  useAutoLoadSounds(loadSounds);

  const playSound = useCallback(
    (sound: Sound): void => {
      const audio = new Audio(`${ASSET_PREFIX}${sound.filename}`);
      audio.volume = volume;
      activeAudiosRef.current.push(audio);
      audio.onended = () => {
        activeAudiosRef.current = activeAudiosRef.current.filter((a) => a !== audio);
      };
      audio.play().catch(ignoreRejection);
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
