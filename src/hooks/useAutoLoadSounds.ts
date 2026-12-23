import { useEffect } from 'react';
import { ignoreRejection } from '../utils/ignoreRejection';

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
    load().catch(ignoreRejection);
  }, [loadSounds]);

  useEffect(() => {
    const handler = () => {
      loadSounds().catch(ignoreRejection);
    };
    window.addEventListener('soundsUpdated', handler);
    return () => window.removeEventListener('soundsUpdated', handler);
  }, [loadSounds]);
}
