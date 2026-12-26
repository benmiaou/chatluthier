import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { notifications } from '@mantine/notifications';
import { apiFetch } from '../services/api';
import { EP, withQuery } from '../services/endpoints';
import { handleError } from '../utils/logger';
import { ignoreRejection } from '../utils/ignoreRejection';

interface UseSoundOrderOptions<T> {
  /** backend soundType: 'ambianceSounds' | 'soundboard' | 'backgroundMusic' */
  soundType: string;
  userId: string | null;
  /** items currently displayed (order is filtered against their filenames) */
  items: T[];
  getFilename: (item: T) => string | null;
  /** logger context prefix, e.g. 'AmbianceSounds' */
  context: string;
}

interface UseSoundOrderResult<T> {
  soundOrder: string[];
  /** items sorted according to soundOrder (unknown filenames go last) */
  orderedItems: T[];
  /** optimistic local reorder (used during drag hover) */
  moveItem: (fromIndex: number, toIndex: number) => void;
  /** final drop handler: reorders + persists to the server */
  handleDragEnd: (fromIndex: number, toIndex: number) => void;
  loadSoundOrder: () => Promise<void>;
  saveSoundOrder: (newOrder: string[]) => Promise<void>;
}

/**
 * Shared drag-and-drop ordering for sound lists (ambiance, soundboard, ...).
 * Loads the user's saved order from /get-sound-order on login and persists
 * changes to /save-sound-order. Without a userId the order stays local.
 */
export function useSoundOrder<T>({
  soundType,
  userId,
  items,
  getFilename,
  context,
}: UseSoundOrderOptions<T>): UseSoundOrderResult<T> {
  const filenames = useMemo(
    () => items.map(getFilename).filter((f): f is string => Boolean(f)),
    [items, getFilename]
  );

  const [soundOrder, setSoundOrder] = useState<string[]>(filenames);

  // Callers pass inline `getFilename` closures and freshly filtered `items` arrays
  // whose identity changes on every render. Keying the load effect on those
  // identities would re-fetch the order on every render and wipe the optimistic
  // drag reordering, so the effect keys on the filenames *content* and the
  // callbacks read the latest filenames through a ref.
  const filenamesKey = filenames.join('\u0000');
  const filenamesRef = useRef(filenames);
  useEffect(() => {
    filenamesRef.current = filenames;
  });

  const loadSoundOrder = useCallback(async () => {
    if (!userId) {
      return;
    }
    const currentFilenames = filenamesRef.current;
    try {
      const data = await apiFetch<{ order?: string[] }>(
        withQuery(EP.getSoundOrder, { userId, soundType })
      );
      const loadedOrder = data.order || [];
      // keep only filenames that still exist, fallback to current order
      const validOrder = loadedOrder.filter((filename) => currentFilenames.includes(filename));
      setSoundOrder(validOrder.length > 0 ? validOrder : currentFilenames);
    } catch (error) {
      handleError(error, `${context}.loadSoundOrder`);
      setSoundOrder(currentFilenames);
    }
  }, [userId, soundType, context]);

  useEffect(() => {
    if (userId) {
      queueMicrotask(() => {
        loadSoundOrder().catch(ignoreRejection);
      });
    }
  }, [userId, loadSoundOrder, filenamesKey]);

  const saveSoundOrder = useCallback(
    async (newOrder: string[]) => {
      if (!userId) {
        setSoundOrder(newOrder);
        return;
      }
      try {
        await apiFetch(EP.saveSoundOrder, {
          method: 'POST',
          body: JSON.stringify({ userId, soundType, order: newOrder }),
        });
        // Only apply locally once the server confirmed the save
        setSoundOrder(newOrder);
      } catch (error) {
        handleError(error, `${context}.saveSoundOrder`);
        notifications.show({
          color: 'red',
          title: 'Save failed',
          message: 'Could not save the sound order to the server.',
        });
      }
    },
    [userId, soundType, context]
  );

  const moveItem = useCallback((fromIndex: number, toIndex: number) => {
    setSoundOrder((prevOrder) => {
      const newOrder = [...prevOrder];
      const [movedItem] = newOrder.splice(fromIndex, 1);
      newOrder.splice(toIndex, 0, movedItem);
      return newOrder;
    });
  }, []);

  const handleDragEnd = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (!userId) {
        return;
      }
      setSoundOrder((prevOrder) => {
        const newOrder = [...prevOrder];
        const [movedItem] = newOrder.splice(fromIndex, 1);
        newOrder.splice(toIndex, 0, movedItem);
        // persist the final order once the server is involved
        saveSoundOrder(newOrder).catch(ignoreRejection);
        return newOrder;
      });
    },
    [userId, saveSoundOrder]
  );

  const orderedItems = useMemo(() => {
    if (soundOrder.length === 0 || items.length === 0) {
      return items;
    }
    const orderMap = new Map(soundOrder.map((filename, index) => [filename, index]));
    return [...items].sort((a, b) => {
      const aIndex = orderMap.get(getFilename(a) ?? '') ?? Infinity;
      const bIndex = orderMap.get(getFilename(b) ?? '') ?? Infinity;
      return aIndex - bIndex;
    });
  }, [items, soundOrder, getFilename]);

  return { soundOrder, orderedItems, moveItem, handleDragEnd, loadSoundOrder, saveSoundOrder };
}
