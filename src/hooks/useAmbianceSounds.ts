import { useCallback, useEffect, useRef, useState } from 'react';
import { notifications } from '@mantine/notifications';
import type { Sound } from '../types/sound';
import { handleError } from '../utils/logger';
import { apiFetch } from '../services/api';
import { EP, withQuery } from '../services/endpoints';
import { fetchMergedSounds } from '../services/sounds';
import { useAutoLoadSounds } from './useAutoLoadSounds';
import { ignoreRejection } from '../utils/ignoreRejection';

const ASSET_PREFIX = '/assets/ambiance/';

export interface AmbianceBar {
  sound: Sound;
  volume: number; // 0–1
  audio: HTMLAudioElement;
}

interface AmbianceSoundsHook {
  bars: AmbianceBar[];
  allBars: AmbianceBar[];
  presets: Record<string, Record<string, number>>;
  context: string;
  setContext: (context: string) => void;
  loadSounds: () => Promise<void>;
  setBarVolume: (filename: string, volume: number) => void;
  reset: () => void;
  getStatus: () => Record<string, number>;
  applyStatus: (status: Record<string, number>) => void;
  loadPresets: () => Promise<void>;
  savePreset: (name: string) => Promise<void>;
  deletePreset: (name: string) => Promise<void>;
  applyPreset: (name: string) => void;
}

export function useAmbianceSounds(userId: string | null): AmbianceSoundsHook {
  const [bars, setBars] = useState<AmbianceBar[]>([]);
  const [presets, setPresets] = useState<Record<string, Record<string, number>>>({});
  const [context, setContext] = useState('All');
  const barsRef = useRef<AmbianceBar[]>([]);

  // ─── Load sounds ──────────────────────────────────────────────────────────

  const loadSounds = useCallback(async () => {
    try {
      const merged = await fetchMergedSounds(userId, EP.ambianceSounds);
      const newBars: AmbianceBar[] = merged.map((sound) => {
        const audio = new Audio(`${ASSET_PREFIX}${sound.filename}`);
        audio.loop = true;
        audio.volume = 0;
        return { sound, volume: 0, audio };
      });

      barsRef.current = newBars;
      setBars(newBars);
    } catch (err) {
      handleError(err, 'useAmbianceSounds.loadSounds');
    }
  }, [userId]);

  useAutoLoadSounds(loadSounds);

  // ─── Volume control ───────────────────────────────────────────────────────

  const updateBarAudio = useCallback((bar: AmbianceBar, volume: number) => {
    bar.audio.volume = volume;
    if (volume > 0 && bar.audio.paused) {
      bar.audio.play().catch((error) => {
        // Failed to play audio, try again if autoplay was blocked
        // Try to play again after a small delay if autoplay was blocked
        if (error.name === 'NotAllowedError') {
          setTimeout(() => {
            if (bar.audio.paused && bar.audio.volume > 0) {
              bar.audio.play().catch(ignoreRejection);
            }
          }, 100);
        }
      });
    } else if (volume === 0) {
      bar.audio.pause();
    }
  }, []);

  const setBarVolume = useCallback(
    (filename: string, volume: number) => {
      setBars((prev) => {
        const shouldUpdateBar = (bar: AmbianceBar) => bar.sound.filename === filename;
        return prev.map((b) => {
          if (!shouldUpdateBar(b)) {
            return b;
          }
          updateBarAudio(b, volume);
          return { ...b, volume };
        });
      });
    },
    [updateBarAudio]
  );

  const reset = useCallback(() => {
    setBars((prev) =>
      prev.map((b) => {
        b.audio.pause();
        b.audio.volume = 0;
        return { ...b, volume: 0 };
      })
    );
  }, []);

  // ─── Get / apply status (for socket sync) ────────────────────────────────

  const getStatus = useCallback(() => {
    return Object.fromEntries(barsRef.current.map((b) => [b.sound.filename, b.volume]));
  }, []);

  const applyStatus = useCallback(
    (status: Record<string, number>) => {
      setBars((prev) => {
        const getVolumeForBar = (bar: AmbianceBar) => status[bar.sound.filename ?? ''] ?? 0;
        return prev.map((b) => {
          const vol = getVolumeForBar(b);
          // Only update audio if volume actually changed
          if (vol !== b.volume) {
            updateBarAudio(b, vol);
          }
          return { ...b, volume: vol };
        });
      });
    },
    [updateBarAudio]
  );

  // Keep barsRef in sync
  useEffect(() => {
    barsRef.current = bars;
  }, [bars]);

  // ─── Presets ──────────────────────────────────────────────────────────────

  const loadPresets = useCallback(async () => {
    if (!userId) {
      return;
    }
    try {
      const data = await apiFetch<{ presets?: Record<string, Record<string, number>> }>(
        withQuery(EP.loadPresets, { userId })
      );
      setPresets(data?.presets ?? {});
    } catch {
      /* ignore */
    }
  }, [userId]);

  const savePreset = useCallback(
    async (name: string) => {
      if (!userId) {
        return;
      }
      const status = getStatus();
      try {
        await apiFetch(EP.savePreset, {
          method: 'POST',
          body: JSON.stringify({ userId, presetName: name, presetData: status }),
        });
        // Only apply locally once the server confirmed the save
        setPresets((prev) => ({ ...prev, [name]: status }));
      } catch (err) {
        handleError(err, 'useAmbianceSounds.savePreset');
        notifications.show({
          color: 'red',
          title: 'Save failed',
          message: `Could not save preset "${name}" to the server.`,
        });
      }
    },
    [userId, getStatus]
  );

  const applyPreset = useCallback(
    (name: string) => {
      const preset = presets[name];
      if (preset) {
        applyStatus(preset);
      }
    },
    [presets, applyStatus]
  );

  const deletePreset = useCallback(
    async (name: string) => {
      if (!userId) {
        return;
      }
      try {
        await apiFetch(EP.deletePreset, {
          method: 'POST',
          body: JSON.stringify({ userId, presetName: name }),
        });
        // Only apply locally once the server confirmed the deletion
        setPresets((prev) => {
          const newPresets = { ...prev };
          delete newPresets[name];
          return newPresets;
        });
      } catch (err) {
        handleError(err, 'useAmbianceSounds.deletePreset');
        notifications.show({
          color: 'red',
          title: 'Delete failed',
          message: `Could not delete preset "${name}" on the server.`,
        });
      }
    },
    [userId]
  );

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      barsRef.current.forEach((b) => {
        b.audio.pause();
        b.audio.src = '';
      });
    };
  }, []);

  return {
    bars:
      context === 'All' ? bars : bars.filter((b) => b.sound.contexts?.includes(context) ?? false),
    allBars: bars,
    presets,
    context,
    setContext,
    loadSounds,
    setBarVolume,
    reset,
    getStatus,
    applyStatus,
    loadPresets,
    savePreset,
    deletePreset,
    applyPreset,
  };
}
