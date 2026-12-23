/**
 * Additional coverage for src/hooks/useSoundOrder.ts — fills the two gaps
 * left by useSoundOrder.test.ts:
 *  - line 50: loadSoundOrder() early-returns when userId is null (no fetch)
 *  - line 127: orderedItems returns items unchanged when soundOrder is empty
 *    (or items is empty)
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useSoundOrder } from '../../../src/hooks/useSoundOrder';

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn() },
}));

const ITEMS = [{ filename: 'a.mp3' }, { filename: 'b.mp3' }, { filename: 'c.mp3' }];
const getFilename = (item: { filename: string | null }) => item.filename;

function setup(userId: string | null, items = ITEMS) {
  return renderHook(() =>
    useSoundOrder({ soundType: 'soundboard', userId, items, getFilename, context: 'Cov' })
  );
}

describe('useSoundOrder — remaining gaps', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock).mockReset().mockResolvedValue({
      ok: true,
      json: async () => ({ order: [] }),
    });
  });

  it('loadSoundOrder() is a no-op without userId (line 50): no fetch, order unchanged', async () => {
    const { result } = setup(null);
    await act(async () => {
      await result.current.loadSoundOrder();
    });
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(result.current.soundOrder).toEqual(['a.mp3', 'b.mp3', 'c.mp3']);
  });

  it('orderedItems returns items as-is when items is empty (line 127)', () => {
    const { result } = setup(null, []);
    expect(result.current.soundOrder).toEqual([]);
    expect(result.current.orderedItems).toEqual([]);
  });

  it('orderedItems returns items as-is when soundOrder is empty but items are not', async () => {
    const { result } = setup(null);
    // saveSoundOrder without userId applies locally → empty order
    await act(async () => {
      await result.current.saveSoundOrder([]);
    });
    expect(result.current.soundOrder).toEqual([]);
    // orderedItems falls back to the raw items list
    expect(result.current.orderedItems).toEqual(ITEMS);
  });

  it('orderedItems sorts unknown-to-order filenames last (Infinity fallback)', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ order: ['c.mp3'] }),
    });
    const items = [...ITEMS, { filename: 'new.mp3' }];
    const { result } = setup('u1', items);
    await waitFor(() => expect(result.current.soundOrder).toEqual(['c.mp3']));
    // c.mp3 first (index 0), then the rest in stable order (all Infinity)
    expect(result.current.orderedItems.map((i) => i.filename)).toEqual([
      'c.mp3',
      'a.mp3',
      'b.mp3',
      'new.mp3',
    ]);
  });

  it('getFilename returning null is filtered out of the order list', () => {
    const items = [{ filename: 'a.mp3' }, { filename: null }];
    const { result } = setup(null, items);
    expect(result.current.soundOrder).toEqual(['a.mp3']);
  });

  it("sort comparator handles null filenames on both sides (?? '' fallback)", () => {
    const items = [
      { filename: null },
      { filename: 'a.mp3' },
      { filename: null },
      { filename: 'b.mp3' },
      { filename: null },
    ];
    const { result } = setup(null, items);
    // named files keep their relative order (Infinity on both sides), nulls sort stably
    expect(result.current.orderedItems.map((i) => i.filename)).toEqual([
      'a.mp3',
      'b.mp3',
      null,
      null,
      null,
    ]);
  });
});
