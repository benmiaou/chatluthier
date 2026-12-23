import { useEffect } from 'react';

/**
 * Shared load lifecycle for sound-list hooks: load once on mount (or when the
 * loader identity changes) and reload whenever a `soundsUpdated` window event
 * fires (dispatched after admin/user edits).
 */
export function useAutoLoadSounds(loadSounds: () => Promise<void>): void {
  useEffect(() => {
    const load = async () => {
      await loadSounds();
    };
    load().catch(() => {});
  }, [loadSounds]);

  useEffect(() => {
    const handler = () => {
      loadSounds().catch(() => {});
    };
    window.addEventListener('soundsUpdated', handler);
    return () => window.removeEventListener('soundsUpdated', handler);
  }, [loadSounds]);
}
