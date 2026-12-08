/**
 * useSoundOrder tests — shared drag-and-drop ordering hook:
 * load/filter/save via API, local-only without userId, drag handlers.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useSoundOrder } from '../../../src/hooks/useSoundOrder';

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn() },
}));

const ITEMS = [{ filename: 'a.mp3' }, { filename: 'b.mp3' }, { filename: 'c.mp3' }];
const getFilename = (item: { filename: string }) => item.filename;

function setup(userId: string | null, items = ITEMS) {
  return renderHook(() =>
    useSoundOrder({ soundType: 'ambianceSounds', userId, items, getFilename, context: 'Test' })
  );
}

describe('useSoundOrder', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock).mockReset().mockResolvedValue({
      ok: true,
      json: async () => ({ order: [] }),
    });
  });

  it('initializes order from items and sorts orderedItems accordingly', () => {
    const { result } = setup(null);
    expect(result.current.soundOrder).toEqual(['a.mp3', 'b.mp3', 'c.mp3']);
    expect(result.current.orderedItems.map((i) => i.filename)).toEqual(['a.mp3', 'b.mp3', 'c.mp3']);
  });

  it('moveItem reorders locally without calling the server', () => {
    const { result } = setup(null);
    act(() => result.current.moveItem(0, 2));
    expect(result.current.soundOrder).toEqual(['b.mp3', 'c.mp3', 'a.mp3']);
    expect(result.current.orderedItems.map((i) => i.filename)).toEqual(['b.mp3', 'c.mp3', 'a.mp3']);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('handleDragEnd is a no-op without userId', () => {
    const { result } = setup(null);
    act(() => result.current.handleDragEnd(0, 2));
    expect(result.current.soundOrder).toEqual(['a.mp3', 'b.mp3', 'c.mp3']);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('loads the saved order on login, filtering unknown filenames, via credentials fetch', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ order: ['c.mp3', 'ghost.mp3', 'a.mp3'] }),
    });
    const { result } = setup('u1');
    await waitFor(() => expect(result.current.soundOrder).toEqual(['c.mp3', 'a.mp3']));

    const [url, init] = (globalThis.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('/get-sound-order?userId=u1&soundType=ambianceSounds');
    expect(init.credentials).toBe('include');
    // ghost.mp3 filtered out; unknown-to-order items sort last
    expect(result.current.orderedItems.map((i) => i.filename)).toEqual(['c.mp3', 'a.mp3', 'b.mp3']);
  });

  it('falls back to current order when the saved order has no valid filenames', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ order: ['ghost.mp3'] }),
    });
    const { result } = setup('u1');
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(result.current.soundOrder).toEqual(['a.mp3', 'b.mp3', 'c.mp3']);
  });

  it('falls back to current order when loading fails', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
    });
    const { result } = setup('u1');
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(result.current.soundOrder).toEqual(['a.mp3', 'b.mp3', 'c.mp3']);
  });

  it('handleDragEnd persists the new order via /save-sound-order with credentials', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({}) });
    const { result } = setup('u1');
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1)); // load

    act(() => result.current.handleDragEnd(0, 2));
    expect(result.current.soundOrder).toEqual(['b.mp3', 'c.mp3', 'a.mp3']);

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(2));
    const [url, init] = (globalThis.fetch as jest.Mock).mock.calls[1];
    expect(url).toBe('/save-sound-order');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(JSON.parse(init.body as string)).toEqual({
      userId: 'u1',
      soundType: 'ambianceSounds',
      order: ['b.mp3', 'c.mp3', 'a.mp3'],
    });
  });

  it('saveSoundOrder applies locally immediately when logged out', async () => {
    const { result } = setup(null);
    await act(async () => {
      await result.current.saveSoundOrder(['c.mp3', 'b.mp3', 'a.mp3']);
    });
    expect(result.current.soundOrder).toEqual(['c.mp3', 'b.mp3', 'a.mp3']);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('shows an error notification when saving fails', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
    });
    const { result } = setup('u1');
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1));
    const { notifications } = await import('@mantine/notifications');
    await act(async () => {
      await result.current.saveSoundOrder(['b.mp3', 'a.mp3', 'c.mp3']);
    });
    expect(notifications.show).toHaveBeenCalledWith(expect.objectContaining({ color: 'red' }));
    // local order unchanged on failure
    expect(result.current.soundOrder).toEqual(['a.mp3', 'b.mp3', 'c.mp3']);
  });
});
