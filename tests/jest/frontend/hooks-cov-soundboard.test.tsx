/**
 * Coverage tests for src/hooks/useSoundboard.ts
 * Real hook, mocked global Audio + fetch per endpoint.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useSoundboard } from '../../../src/hooks/useSoundboard';
import type { Sound } from '../../../src/types/sound';

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn(), clean: jest.fn() },
}));

jest.mock('../../../src/utils/logger', () => ({
  handleError: jest.fn(),
  logWarning: jest.fn(),
  logInfo: jest.fn(),
}));

import { handleError } from '../../../src/utils/logger';

// ── Mock Audio ──────────────────────────────────────────────────────────────

interface MockAudioInstance {
  src: string;
  volume: number;
  paused: boolean;
  currentTime: number;
  loop: boolean;
  onended: null | (() => void);
  play: jest.Mock<Promise<void>, []>;
  pause: jest.Mock<void, []>;
}

let mockAudioInstances: MockAudioInstance[];
let mockPlayImpl: () => Promise<void> = () => Promise.resolve(undefined);

class MockAudio {
  src: string;
  volume = 1;
  paused = true;
  currentTime = 0;
  loop = false;
  onended: null | (() => void) = null;
  play: jest.Mock<Promise<void>, []>;
  pause: jest.Mock<void, []>;

  constructor(src = '') {
    this.src = src;
    this.play = jest.fn(() => mockPlayImpl());
    this.pause = jest.fn().mockImplementation(() => {
      this.paused = true;
    });
    mockAudioInstances.push(this as unknown as MockAudioInstance);
  }
}

// ── fetch helpers ───────────────────────────────────────────────────────────

const MAIN_SOUNDS = [
  { id: '1', name: 'Alpha', filename: 'alpha.mp3', category: 'soundboard', contexts: ['tavern'] },
  { id: '2', filename: 'beta.mp3', category: 'soundboard', display_name: 'Beta DN' }, // name fallback chain
  { id: '3', filename: 'gamma.mp3', category: 'soundboard', isEnabled: false }, // filtered out
] as unknown as Sound[];

const USER_SOUNDS = [
  { id: '1', name: 'Alpha (user)', filename: 'alpha.mp3', category: 'soundboard' }, // merge hit
] as unknown as Sound[];

function mockFetchOk() {
  (globalThis.fetch as jest.Mock).mockImplementation((url: string) => {
    if (String(url).includes('/soundboard?userId=')) {
      return Promise.resolve({ ok: true, json: async () => USER_SOUNDS });
    }
    if (String(url).includes('/soundboard')) {
      return Promise.resolve({ ok: true, json: async () => MAIN_SOUNDS });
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

describe('useSoundboard — loadSounds', () => {
  it('loads main sounds only when userId is null (no user fetch)', async () => {
    const { result } = renderHook(() => useSoundboard(null));
    await waitFor(() => expect(result.current.allSounds).toHaveLength(2)); // gamma filtered (isEnabled false)

    const urls = (globalThis.fetch as jest.Mock).mock.calls.map((c) => String(c[0]));
    expect(urls).toEqual(['/soundboard']);
    expect(result.current.allSounds.map((s) => s.name)).toEqual(['Alpha', 'Beta DN']);
    // name fallback: no name & no display_name → filename
    expect(result.current.allSounds[1].filename).toBe('beta.mp3');
  });

  it('merges user sounds over main sounds when userId is set', async () => {
    const { result } = renderHook(() => useSoundboard('u1'));
    await waitFor(() => expect(result.current.allSounds).toHaveLength(2));

    const urls = (globalThis.fetch as jest.Mock).mock.calls.map((c) => String(c[0]));
    expect(urls).toEqual(['/soundboard', '/soundboard?userId=u1']);
    // user sound overrode the name for alpha.mp3
    expect(result.current.allSounds.find((s) => s.filename === 'alpha.mp3')?.name).toBe(
      'Alpha (user)'
    );
  });

  it('falls back to filename when neither name nor display_name exist', async () => {
    (globalThis.fetch as jest.Mock).mockImplementation((url: string) => {
      if (String(url).includes('/soundboard')) {
        return Promise.resolve({
          ok: true,
          json: async () => [{ id: '9', filename: 'noname.mp3', category: 'soundboard' }],
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });
    const { result } = renderHook(() => useSoundboard(null));
    await waitFor(() => expect(result.current.allSounds).toHaveLength(1));
    expect(result.current.allSounds[0].name).toBe('noname.mp3');
  });

  it('calls handleError when the fetch fails', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'boom',
    });
    const { result } = renderHook(() => useSoundboard(null));
    await waitFor(() => expect(handleError).toHaveBeenCalled());
    expect(handleError).toHaveBeenCalledWith(expect.any(Error), 'useSoundboard.loadSounds');
    expect(result.current.allSounds).toEqual([]);
  });

  it('reloads when the soundsUpdated window event fires', async () => {
    const { result } = renderHook(() => useSoundboard(null));
    await waitFor(() => expect(result.current.allSounds).toHaveLength(2));
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      window.dispatchEvent(new Event('soundsUpdated'));
    });
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(2));
  });

  it('swallows loadSounds rejections inside the soundsUpdated handler (logger throwing)', async () => {
    const { result } = renderHook(() => useSoundboard(null));
    await waitFor(() => expect(result.current.allSounds).toHaveLength(2));

    // Make the reload fail AND handleError throw so loadSounds itself rejects;
    // the event handler's .catch(() => {}) must swallow it.
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'boom',
    });
    (handleError as jest.Mock).mockImplementation(() => {
      throw new Error('logger down');
    });
    await act(async () => {
      window.dispatchEvent(new Event('soundsUpdated'));
      await Promise.resolve();
    });
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(2));
    expect(result.current.allSounds).toHaveLength(2); // state unchanged
  });

  it('removes the soundsUpdated listener on unmount', async () => {
    const removeSpy = jest.spyOn(window, 'removeEventListener');
    const { unmount } = renderHook(() => useSoundboard(null));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    unmount();
    expect(removeSpy).toHaveBeenCalledWith('soundsUpdated', expect.any(Function));
    removeSpy.mockRestore();
  });
});

describe('useSoundboard — playback & context filtering', () => {
  it('playSound creates an Audio, sets volume, plays it, and removes it from active list on ended', async () => {
    const { result } = renderHook(() => useSoundboard(null));
    await waitFor(() => expect(result.current.allSounds).toHaveLength(2));

    act(() => {
      result.current.setVolume(0.8);
    });
    expect(result.current.volume).toBe(0.8);

    const sound = result.current.allSounds[0];
    act(() => {
      result.current.playSound(sound);
    });

    expect(mockAudioInstances).toHaveLength(1);
    const audio = mockAudioInstances[0];
    expect(audio.src).toBe('/assets/soundboard/alpha.mp3');
    expect(audio.volume).toBe(0.8);
    expect(audio.play).toHaveBeenCalledTimes(1);

    // onended removes the audio from the active list
    act(() => {
      audio.onended?.();
    });
    act(() => {
      result.current.stopAll();
    });
    // stopAll on empty list is a no-op (already removed by onended)
    expect(audio.pause).not.toHaveBeenCalled();
  });

  it('swallows play() rejections', async () => {
    const { result } = renderHook(() => useSoundboard(null));
    await waitFor(() => expect(result.current.allSounds).toHaveLength(2));
    mockPlayImpl = () => Promise.reject(new Error('autoplay blocked'));
    act(() => {
      result.current.playSound(result.current.allSounds[0]);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockAudioInstances).toHaveLength(1);
    expect(mockAudioInstances[0].play).toHaveBeenCalledTimes(1);
    // rejection was swallowed (no unhandled rejection) — audio stays in active list
    act(() => {
      result.current.stopAll();
    });
    expect(mockAudioInstances[0].pause).toHaveBeenCalledTimes(1);
  });

  it('stopAll pauses every active audio and resets currentTime', async () => {
    const { result } = renderHook(() => useSoundboard(null));
    await waitFor(() => expect(result.current.allSounds).toHaveLength(2));

    act(() => {
      result.current.playSound(result.current.allSounds[0]);
      result.current.playSound(result.current.allSounds[1]);
    });
    expect(mockAudioInstances).toHaveLength(2);
    mockAudioInstances.forEach((a) => {
      a.paused = false;
      a.currentTime = 12;
    });

    act(() => {
      result.current.stopAll();
    });
    mockAudioInstances.forEach((a) => {
      expect(a.pause).toHaveBeenCalledTimes(1);
      expect(a.currentTime).toBe(0);
    });

    // list cleared: a second stopAll does nothing
    act(() => {
      result.current.stopAll();
    });
    mockAudioInstances.forEach((a) => {
      expect(a.pause).toHaveBeenCalledTimes(1);
    });
  });

  it('filters sounds by context when context !== All', async () => {
    const { result } = renderHook(() => useSoundboard(null));
    await waitFor(() => expect(result.current.allSounds).toHaveLength(2));

    // default context 'All' → everything
    expect(result.current.sounds).toHaveLength(2);

    act(() => {
      result.current.setContext('tavern');
    });
    // alpha has contexts ['tavern'], beta has none → filtered out (?? false branch)
    expect(result.current.sounds.map((s) => s.filename)).toEqual(['alpha.mp3']);

    act(() => {
      result.current.setContext('nowhere');
    });
    expect(result.current.sounds).toHaveLength(0);
  });
});
