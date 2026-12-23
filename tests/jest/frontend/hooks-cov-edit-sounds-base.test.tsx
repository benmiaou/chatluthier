/**
 * Coverage tests for src/hooks/useEditSoundsBase.ts
 * Real hook (with the real useAudioPlayer inside), mocked global Audio,
 * fetch per buildFetchUrl, mocked notifications and @sentry/react.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useEditSoundsBase } from '../../../src/hooks/useEditSoundsBase';
import type { SoundEdit } from '../../../src/components/modals/editSoundsShared';
import type { SoundCategory } from '../../../src/types/sound';

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn(), clean: jest.fn() },
}));

jest.mock('@sentry/react', () => ({
  captureException: jest.fn(),
}));

import { notifications } from '@mantine/notifications';

// ── Mock Audio (used by the real AudioPlayer inside the hook) ───────────────

let mockAudioInstances: Array<{
  src: string;
  volume: number;
  currentTime: number;
  play: jest.Mock<Promise<void>, []>;
  pause: jest.Mock<void, []>;
}> = [];
let mockPlayImpl: () => Promise<void> = () => Promise.resolve(undefined);

class MockAudio {
  src = '';
  volume = 1;
  currentTime = 0;
  paused = true;
  onended: null | (() => void) = null;
  onerror: null | (() => void) = null;
  play: jest.Mock<Promise<void>, []>;
  pause: jest.Mock<void, []>;
  addEventListener = jest.fn();
  removeEventListener = jest.fn();

  constructor() {
    this.play = jest.fn(() => mockPlayImpl());
    this.pause = jest.fn();
    mockAudioInstances.push(this as never);
  }
}

// ── fetch ───────────────────────────────────────────────────────────────────

const RAW_SOUNDS = [
  { id: 1, filename: 'a.mp3', display_name: 'Alpha' },
  { id: 2, filename: 'b.mp3', name: 'Beta' },
  { id: 3, filename: 'c.mp3', isEnabled: false, credit: 'cc' },
];

const buildFetchUrl = (category: SoundCategory) => `/sounds/${category}`;

function mockFetchOk() {
  (globalThis.fetch as jest.Mock).mockImplementation((url: string) => {
    if (String(url).startsWith('/sounds/')) {
      return Promise.resolve({ ok: true, json: async () => RAW_SOUNDS });
    }
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAudioInstances = [];
  mockPlayImpl = () => Promise.resolve(undefined);
  (globalThis as unknown as { Audio: unknown }).Audio = MockAudio;
  mockFetchOk();
});

function setup(options: { opened?: boolean; onSoundsLoaded?: jest.Mock } = {}) {
  return renderHook(() =>
    useEditSoundsBase({
      opened: options.opened ?? true,
      initialCategory: 'soundboard',
      buildFetchUrl,
      onSoundsLoaded: options.onSoundsLoaded,
    })
  );
}

describe('useEditSoundsBase — loading effect', () => {
  it('does nothing while opened=false', async () => {
    const { result } = setup({ opened: false });
    await act(async () => {
      await Promise.resolve();
    });
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.sounds).toEqual([]);
  });

  it('fetches, maps and loads sounds when opened; toggles loading; calls onSoundsLoaded', async () => {
    const onSoundsLoaded = jest.fn();
    const { result } = setup({ onSoundsLoaded });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/sounds/soundboard',
      expect.objectContaining({ credentials: 'include' })
    );
    expect(result.current.sounds.map((s) => s.name)).toEqual(['Alpha', 'Beta', 'c.mp3']);
    expect(result.current.sounds[0].category).toBe('soundboard');
    expect(onSoundsLoaded).toHaveBeenCalledTimes(1);
    expect(onSoundsLoaded.mock.calls[0][0]).toHaveLength(3);
    expect(onSoundsLoaded.mock.calls[0][1]).toEqual(RAW_SOUNDS);
  });

  it('works without an onSoundsLoaded callback', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.sounds).toHaveLength(3));
  });

  it('refetches when the selected category changes', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.sounds).toHaveLength(3));
    act(() => {
      result.current.setSelectedCategory('ambiance');
    });
    await waitFor(() => expect(result.current.sounds[0]?.category).toBe('ambiance'));
    expect((globalThis.fetch as jest.Mock).mock.calls.map((c) => String(c[0]))).toContain(
      '/sounds/ambiance'
    );
  });

  it('shows a notification with the error message when loading fails (Error)', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'server boom',
    });
    const { result } = setup();
    await waitFor(() => expect(notifications.show).toHaveBeenCalled());
    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({ color: 'red', message: expect.stringContaining('server boom') })
    );
    expect(result.current.loading).toBe(false);
  });

  it('shows "Unknown error" when the rejection is not an Error', async () => {
    (globalThis.fetch as jest.Mock).mockRejectedValue('plain string');
    setup();
    await waitFor(() => expect(notifications.show).toHaveBeenCalled());
    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Failed to load sounds: Unknown error' })
    );
  });
});

describe('useEditSoundsBase — filteredSounds', () => {
  it('filters out external sounds and null filenames, and searches by name or filename', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.sounds).toHaveLength(3));

    act(() => {
      result.current.setSounds([
        { id: 'e', name: 'Ext', filename: 'e.mp3', category: 'soundboard', isExternal: true },
        { id: 'n', name: 'NoFile', filename: null, category: 'soundboard' },
        { id: 's', name: 'Blade', filename: 'sword.mp3', category: 'soundboard' },
        { id: 't', name: 'Torch', filename: 'torch.mp3', category: 'soundboard' },
      ] as SoundEdit[]);
    });
    // external + null filename excluded
    expect(result.current.filteredSounds.map((s) => s.filename)).toEqual([
      'sword.mp3',
      'torch.mp3',
    ]);

    act(() => {
      result.current.setSearchTerm('sword'); // matches filename only
    });
    expect(result.current.filteredSounds.map((s) => s.filename)).toEqual(['sword.mp3']);

    act(() => {
      result.current.setSearchTerm('tor'); // matches name only
    });
    expect(result.current.filteredSounds.map((s) => s.filename)).toEqual(['torch.mp3']);

    act(() => {
      result.current.setSearchTerm('zzz');
    });
    expect(result.current.filteredSounds).toEqual([]);
  });
});

describe('useEditSoundsBase — edit dispatchers', () => {
  it('handleToggle / handleContextChange / setEditingSoundId update the reducer state', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.sounds).toHaveLength(3));

    act(() => {
      result.current.handleToggle('a.mp3', false);
    });
    expect(result.current.edits).toEqual({ 'a.mp3': false });

    act(() => {
      result.current.handleContextChange('a.mp3', ['tavern', 'night']);
    });
    expect(result.current.contextEdits).toEqual({ 'a.mp3': ['tavern', 'night'] });

    act(() => {
      result.current.setEditingSoundId('a.mp3');
    });
    expect(result.current.editingSoundId).toBe('a.mp3');
    act(() => {
      result.current.setEditingSoundId(null);
    });
    expect(result.current.editingSoundId).toBeNull();
  });

  it('dispatch with an unknown action hits the reducer default case', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.sounds).toHaveLength(3));
    const before = result.current.edits;
    act(() => {
      result.current.dispatch({ type: 'NOPE' } as never);
    });
    expect(result.current.edits).toBe(before);
  });

  it('setCreditEdits dispatches only changed entries', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.sounds).toHaveLength(3));

    act(() => {
      result.current.setCreditEdits((prev) => ({ ...prev, 'a.mp3': 'me' }));
    });
    expect(result.current.creditEdits).toEqual({ 'a.mp3': 'me' });

    // unchanged value → no dispatch (state reference stays)
    const before = result.current.creditEdits;
    act(() => {
      result.current.setCreditEdits((prev) => ({ ...prev, 'a.mp3': 'me' }));
    });
    expect(result.current.creditEdits).toBe(before);
  });
});

describe('useEditSoundsBase — playback handlers', () => {
  it('handlePlayPause plays a sound, pauses on second call, stops the previous one on switch', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.sounds).toHaveLength(3));

    // play a.mp3
    await act(async () => {
      await result.current.handlePlayPause('a.mp3');
    });
    expect(result.current.currentlyPlaying).toBe('a.mp3');
    expect(result.current.isPlaying).toBe(true);
    expect(mockAudioInstances[0].src).toBe('/assets/soundboard/a.mp3');
    expect(mockAudioInstances[0].volume).toBeCloseTo(0.5);
    expect(mockAudioInstances[0].play).toHaveBeenCalledTimes(1);

    // second call on the same file → pause
    await act(async () => {
      await result.current.handlePlayPause('a.mp3');
    });
    expect(result.current.isPlaying).toBe(false);
    expect(mockAudioInstances[0].pause).toHaveBeenCalledTimes(1);
    expect(result.current.currentlyPlaying).toBe('a.mp3'); // still the current one

    // switch to b.mp3 → stop() the old player then play the new one
    await act(async () => {
      await result.current.handlePlayPause('b.mp3');
    });
    expect(mockAudioInstances[0].pause).toHaveBeenCalledTimes(2); // stop() pauses
    expect(mockAudioInstances[0].currentTime).toBe(0); // stop() rewinds
    expect(result.current.currentlyPlaying).toBe('b.mp3');
    expect(result.current.isPlaying).toBe(true);
  });

  it('handlePlayPause shows a notification when play fails (Error / non-Error)', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.sounds).toHaveLength(3));

    mockPlayImpl = () => Promise.reject(new Error('nope'));
    await act(async () => {
      await result.current.handlePlayPause('a.mp3');
    });
    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({ color: 'red', message: 'Failed to play sound: nope' })
    );
    expect(result.current.isPlaying).toBe(false);

    (notifications.show as jest.Mock).mockClear();
    mockPlayImpl = () => Promise.reject('string failure');
    await act(async () => {
      await result.current.handlePlayPause('a.mp3');
    });
    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Failed to play sound: Unknown error' })
    );
  });

  it('handleStop stops only the currently playing sound', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.sounds).toHaveLength(3));

    await act(async () => {
      await result.current.handlePlayPause('a.mp3');
    });
    // non-matching filename → no-op
    act(() => {
      result.current.handleStop('b.mp3');
    });
    expect(result.current.currentlyPlaying).toBe('a.mp3');
    expect(result.current.isPlaying).toBe(true);

    act(() => {
      result.current.handleStop('a.mp3');
    });
    expect(result.current.currentlyPlaying).toBeNull();
    expect(result.current.isPlaying).toBe(false);
    expect(mockAudioInstances[0].pause).toHaveBeenCalled();
  });
});
