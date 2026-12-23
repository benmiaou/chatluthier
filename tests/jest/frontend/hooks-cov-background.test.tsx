/**
 * Coverage tests for src/hooks/useBackgroundMusic.ts
 * The AudioPlayer module is mocked (AudioPlayer class + precacheAudio);
 * fetch is mocked per endpoint; logger is mocked to assert handleError.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import type { Sound } from '../../../src/types/sound';

// ── Mocked AudioPlayer module ───────────────────────────────────────────────

const mockPlayerElement: {
  src: string;
  volume: number;
  currentTime: number;
  duration: number;
  paused: boolean;
  onended: null | (() => void);
  onerror: null | (() => void);
  play: jest.Mock<Promise<void>, []>;
  pause: jest.Mock<void, []>;
} = {
  src: '',
  volume: 1,
  currentTime: 0,
  duration: 100,
  paused: true,
  onended: null,
  onerror: null,
  play: jest.fn().mockResolvedValue(undefined),
  pause: jest.fn(),
};
const mockPlayerPlay = jest.fn().mockResolvedValue(undefined);
const mockPlayerStop = jest.fn();
const mockPlayerPause = jest.fn();
const mockPlayerSetVolume = jest.fn();
const mockPrecacheAudio = jest.fn().mockResolvedValue(undefined);

jest.mock('../../../src/hooks/useAudioPlayer', () => ({
  AudioPlayer: jest.fn().mockImplementation(() => ({
    play: mockPlayerPlay,
    stop: mockPlayerStop,
    setVolume: mockPlayerSetVolume,
    pause: mockPlayerPause,
    getElement: () => mockPlayerElement,
  })),
  precacheAudio: (...args: unknown[]) => mockPrecacheAudio(...args),
}));

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn(), clean: jest.fn() },
}));

jest.mock('../../../src/utils/logger', () => ({
  handleError: jest.fn(),
  logWarning: jest.fn(),
  logInfo: jest.fn(),
}));

import { useBackgroundMusic } from '../../../src/hooks/useBackgroundMusic';
import { handleError } from '../../../src/utils/logger';

// ── Fixtures ────────────────────────────────────────────────────────────────

const soundA = {
  id: '1',
  name: 'A',
  filename: 'a.mp3',
  category: 'background',
  contexts: [['calm', 'nature']],
} as unknown as Sound;
const soundB = {
  id: '2',
  name: 'B',
  filename: 'b.mp3',
  category: 'background',
  contexts: [['calm', 'nature']],
} as unknown as Sound;
const soundDyn = {
  id: '3',
  name: 'D',
  filename: 'd.mp3',
  category: 'background',
  contexts: [['dynamic', 'battle']],
} as unknown as Sound;

const MAIN_SOUNDS = [
  soundA,
  soundB,
  soundDyn,
  { id: '4', filename: 'noname.mp3', category: 'background', display_name: 'NoName DN' }, // name fallback
  { id: '5', filename: 'bare.mp3', category: 'background' }, // filename fallback
  { id: '6', filename: 'off.mp3', category: 'background', isEnabled: false }, // filtered
  { id: '7', filename: null, category: 'background' }, // precache filename filter
] as unknown as Sound[];

const USER_SOUNDS = [
  { id: '1', name: 'A (user)', filename: 'a.mp3', category: 'background' },
] as unknown as Sound[];

function mockFetchOk() {
  (globalThis.fetch as jest.Mock).mockImplementation((url: string) => {
    const u = String(url);
    if (u.includes('/backgroundMusic?userId=')) {
      return Promise.resolve({ ok: true, json: async () => USER_SOUNDS });
    }
    if (u.includes('/backgroundMusic')) {
      return Promise.resolve({ ok: true, json: async () => MAIN_SOUNDS });
    }
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  (handleError as jest.Mock).mockReset().mockImplementation(() => {});
  mockPlayerPlay.mockResolvedValue(undefined);
  mockPlayerElement.play.mockResolvedValue(undefined);
  mockPlayerElement.src = '';
  mockPlayerElement.volume = 1;
  mockPlayerElement.currentTime = 0;
  mockPlayerElement.duration = 100;
  mockPlayerElement.paused = true;
  mockPlayerElement.onended = null;
  mockPlayerElement.onerror = null;
  mockFetchOk();
});

async function renderLoaded(
  userId: string | null = null,
  onAutoplayBlocked?: () => void,
  onTrackEnded?: () => void,
  sessionId?: string | null
) {
  const rendered = renderHook(() =>
    useBackgroundMusic(userId, onAutoplayBlocked, onTrackEnded, sessionId)
  );
  await waitFor(() => expect(rendered.result.current.sounds.length).toBeGreaterThan(0));
  return rendered;
}

/** Grab the onEnded callback passed to the last player.play call */
function lastOnEnded(): () => void {
  return mockPlayerPlay.mock.calls[mockPlayerPlay.mock.calls.length - 1][2] as () => void;
}

describe('useBackgroundMusic — loadSounds & lifecycle', () => {
  it('loads main sounds only when userId is null, filters disabled, precaches filenames', async () => {
    const { result } = await renderLoaded(null);
    const urls = (globalThis.fetch as jest.Mock).mock.calls.map((c) => String(c[0]));
    expect(urls).toEqual(['/backgroundMusic']);
    // off.mp3 filtered out
    expect(result.current.sounds.map((s) => s.filename)).toEqual([
      'a.mp3',
      'b.mp3',
      'd.mp3',
      'noname.mp3',
      'bare.mp3',
      null,
    ]);
    // name fallbacks
    expect(result.current.sounds[3].name).toBe('NoName DN');
    expect(result.current.sounds[4].name).toBe('bare.mp3');
    // precacheAudio called with /assets/background/<filename> for non-null filenames
    expect(mockPrecacheAudio).toHaveBeenCalledWith([
      '/assets/background/a.mp3',
      '/assets/background/b.mp3',
      '/assets/background/d.mp3',
      '/assets/background/noname.mp3',
      '/assets/background/bare.mp3',
    ]);
  });

  it('fetches and merges user sounds when userId is set', async () => {
    const { result } = await renderLoaded('u1');
    const urls = (globalThis.fetch as jest.Mock).mock.calls.map((c) => String(c[0]));
    expect(urls).toEqual(['/backgroundMusic', '/backgroundMusic?userId=u1']);
    expect(result.current.sounds.find((s) => s.filename === 'a.mp3')?.name).toBe('A (user)');
  });

  it('calls handleError when loading fails', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'boom',
    });
    const { result } = renderHook(() => useBackgroundMusic(null));
    await waitFor(() => expect(handleError).toHaveBeenCalled());
    expect(handleError).toHaveBeenCalledWith(expect.any(Error), 'useBackgroundMusic.loadSounds');
    expect(result.current.sounds).toEqual([]);
  });

  it('reloads on soundsUpdated; swallows rejection when the logger throws', async () => {
    await renderLoaded(null);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    await act(async () => {
      window.dispatchEvent(new Event('soundsUpdated'));
    });
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(2));

    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'x',
    });
    (handleError as jest.Mock).mockImplementation(() => {
      throw new Error('logger down');
    });
    await act(async () => {
      window.dispatchEvent(new Event('soundsUpdated'));
      await Promise.resolve();
    });
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(3));
  });

  it('sets onerror on the element at mount and clears handlers + listener on unmount', async () => {
    const removeSpy = jest.spyOn(window, 'removeEventListener');
    const { unmount } = await renderLoaded(null);
    expect(typeof mockPlayerElement.onerror).toBe('function');
    unmount();
    expect(mockPlayerElement.onended).toBeNull();
    expect(mockPlayerElement.onerror).toBeNull();
    expect(removeSpy).toHaveBeenCalledWith('soundsUpdated', expect.any(Function));
    removeSpy.mockRestore();
  });

  it('invokes the onerror noop assigned at mount', async () => {
    await renderLoaded(null);
    expect(typeof mockPlayerElement.onerror).toBe('function');
    act(() => {
      mockPlayerElement.onerror?.();
    });
  });

  it('updates onTrackEndedRef and sessionIdRef when props change', async () => {
    const onTrackEnded = jest.fn();
    const { result, rerender } = renderHook(
      ({ sid, cb }) => useBackgroundMusic(null, undefined, cb, sid),
      { initialProps: { sid: 's1' as string | null, cb: undefined as (() => void) | undefined } }
    );
    await waitFor(() => expect(result.current.sounds.length).toBeGreaterThan(0));
    rerender({ sid: 's2', cb: onTrackEnded });
    await act(async () => {
      await result.current.playSpecificSound(soundA);
    });
    // trigger ended → new onTrackEnded ref fires, no local advance (session s2)
    await act(async () => {
      lastOnEnded()();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(onTrackEnded).toHaveBeenCalledTimes(1);
    expect(mockPlayerPlay).toHaveBeenCalledTimes(1);
  });
});

describe('useBackgroundMusic — playSpecificSound', () => {
  it('plays a sound, sets state, and starts progress tracking', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(soundA, 42);
    });
    expect(mockPlayerPlay).toHaveBeenCalledWith(
      '/assets/background/a.mp3',
      0.5,
      expect.any(Function),
      42
    );
    expect(result.current.isPlaying).toBe(true);
    expect(result.current.currentSound?.filename).toBe('a.mp3');
    expect(result.current.activeCategory).toBe('calm');
  });

  it('auto-advances to the next sound in the category when the track ends (no session)', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(soundA);
    });
    await act(async () => {
      lastOnEnded()();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(2);
    expect(mockPlayerPlay.mock.calls[1][0]).toBe('/assets/background/b.mp3');
  });

  it('advances to the first filtered sound when the ended sound is not in the list', async () => {
    const outsider = {
      id: '99',
      name: 'Z',
      filename: 'zzz.mp3',
      category: 'background',
      contexts: [['calm', 'nature']],
    } as unknown as Sound;
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(outsider);
    });
    await act(async () => {
      lastOnEnded()();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(2);
    // findIndex(‘zzz.mp3’) = -1 → filtered[0] = a.mp3
    expect(mockPlayerPlay.mock.calls[1][0]).toBe('/assets/background/a.mp3');
  });

  it('swallows a rejection of the auto-advance play (currentIndex >= 0 branch)', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(soundA);
    });
    mockPlayerPlay.mockRejectedValueOnce(new Error('advance failed'));
    await act(async () => {
      lastOnEnded()();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(2); // advance attempted and swallowed
  });

  it('swallows a rejection of the auto-advance play (filtered[0] branch)', async () => {
    const outsider = {
      id: '99',
      name: 'Z',
      filename: 'zzz.mp3',
      category: 'background',
      contexts: [['calm', 'nature']],
    } as unknown as Sound;
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(outsider);
    });
    mockPlayerPlay.mockRejectedValueOnce(new Error('advance failed'));
    await act(async () => {
      lastOnEnded()();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(2);
  });

  it('does not advance when the category ref changed to one with no matching sounds', async () => {
    const intenseOutsider = {
      id: '98',
      name: 'I',
      filename: 'intense.mp3',
      category: 'background',
      contexts: [['intense', 'x']],
    } as unknown as Sound;
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(soundA); // call 1, onEnded captured
    });
    const firstOnEnded = mockPlayerPlay.mock.calls[0][2] as () => void;
    await act(async () => {
      await result.current.playSpecificSound(intenseOutsider); // currentCategoryRef = 'intense'
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(2);
    await act(async () => {
      firstOnEnded(); // filtered by 'intense' → empty → no advance
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(2);
  });

  it('does not auto-advance in a session but notifies via onTrackEnded', async () => {
    const onTrackEnded = jest.fn();
    const { result } = await renderLoaded(null, undefined, onTrackEnded, 'session-1');
    await act(async () => {
      await result.current.playSpecificSound(soundA);
    });
    await act(async () => {
      lastOnEnded()();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(1);
    expect(onTrackEnded).toHaveBeenCalledTimes(1);
  });

  it('calls handleError, resets isPlaying and rethrows when play fails', async () => {
    const { result } = await renderLoaded(null);
    mockPlayerPlay.mockRejectedValueOnce(new Error('play failed'));
    await expect(
      act(async () => {
        await result.current.playSpecificSound(soundA);
      })
    ).rejects.toThrow('play failed');
    expect(handleError).toHaveBeenCalledWith(
      expect.any(Error),
      'useBackgroundMusic.playSpecificSound',
      undefined,
      expect.objectContaining({ soundFilename: 'a.mp3' })
    );
    expect(result.current.isPlaying).toBe(false);
  });
});

describe('useBackgroundMusic — playCategory / next / stop', () => {
  it('playCategory returns early when no sound matches the category', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playCategory('intense');
    });
    expect(mockPlayerPlay).not.toHaveBeenCalled();
    expect(result.current.isPlaying).toBe(false);
  });

  it('playCategory picks a matching sound (Math.random mocked), plays it, auto-advances on end', async () => {
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0); // pick first
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playCategory('calm');
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(1);
    expect(mockPlayerPlay.mock.calls[0][0]).toBe('/assets/background/a.mp3');
    expect(result.current.activeCategory).toBe('calm');
    expect(result.current.isPlaying).toBe(true);

    await act(async () => {
      lastOnEnded()();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(2);
    expect(mockPlayerPlay.mock.calls[1][0]).toBe('/assets/background/b.mp3');
    randomSpy.mockRestore();
  });

  it('playCategory onEnded falls back to filtered[0] when the category changed since the pick', async () => {
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0);
    const { result } = await renderLoaded(null);
    // pick a.mp3 under 'calm'
    await act(async () => {
      await result.current.playCategory('calm');
    });
    const calmOnEnded = mockPlayerPlay.mock.calls[0][2] as () => void;
    // now switch the active category to 'dynamic' via playSpecificSound
    await act(async () => {
      await result.current.playSpecificSound(soundDyn);
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(2);
    // fire the FIRST play's onEnded: currentCategoryRef is now 'dynamic',
    // so filteredSounds = [d.mp3] and a.mp3 is not found → else branch plays filtered[0]
    // the fallback advance rejects → its .catch(() => {}) swallows it
    mockPlayerPlay.mockRejectedValueOnce(new Error('advance failed'));
    await act(async () => {
      calmOnEnded();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(3);
    expect(mockPlayerPlay.mock.calls[2][0]).toBe('/assets/background/d.mp3');
    randomSpy.mockRestore();
  });

  it('playCategory swallows a rejection of the next-sound advance (currentIndex >= 0)', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playCategory('calm');
    });
    mockPlayerPlay.mockRejectedValueOnce(new Error('advance failed'));
    await act(async () => {
      lastOnEnded()();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(2);
    (Math.random as jest.Mock).mockRestore();
  });

  it('playCategory onEnded does not advance when the category ref changed to an empty one', async () => {
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0);
    const intenseOutsider = {
      id: '98',
      name: 'I',
      filename: 'intense.mp3',
      category: 'background',
      contexts: [['intense', 'x']],
    } as unknown as Sound;
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playCategory('calm'); // call 1
    });
    const calmOnEnded = mockPlayerPlay.mock.calls[0][2] as () => void;
    await act(async () => {
      await result.current.playSpecificSound(intenseOutsider); // ref = 'intense', call 2
    });
    await act(async () => {
      calmOnEnded(); // filteredSounds by 'intense' → empty
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(2);
    randomSpy.mockRestore();
  });

  it('playCategory in a session notifies onTrackEnded without local advance', async () => {
    const onTrackEnded = jest.fn();
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const { result } = await renderLoaded(null, undefined, onTrackEnded, 'sess');
    await act(async () => {
      await result.current.playCategory('calm');
    });
    await act(async () => {
      lastOnEnded()();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(1);
    expect(onTrackEnded).toHaveBeenCalledTimes(1);
    (Math.random as jest.Mock).mockRestore();
  });

  it('next() is a no-op without an active category', async () => {
    const { result } = await renderLoaded(null);
    act(() => {
      result.current.next();
    });
    expect(mockPlayerPlay).not.toHaveBeenCalled();
  });

  it('next() is a no-op when the active category has no matching sound in the current context', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(soundDyn); // activeCategory = dynamic
    });
    act(() => {
      result.current.handleSetContext('no-such-scene');
    });
    const calls = mockPlayerPlay.mock.calls.length;
    act(() => {
      result.current.next();
    });
    expect(mockPlayerPlay.mock.calls).toHaveLength(calls);
  });

  it('next() plays the following sound in the active category', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playCategory('calm'); // current = a.mp3
    });
    mockPlayerPlay.mockClear();
    act(() => {
      result.current.next();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(1);
    expect(mockPlayerPlay.mock.calls[0][0]).toBe('/assets/background/b.mp3');
    (Math.random as jest.Mock).mockRestore();
  });

  it('next() swallows a rejection of the next-sound play', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playCategory('calm');
    });
    mockPlayerPlay.mockClear();
    mockPlayerPlay.mockRejectedValueOnce(new Error('next failed'));
    act(() => {
      result.current.next();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(mockPlayerPlay).toHaveBeenCalledTimes(1); // attempted and swallowed
    (Math.random as jest.Mock).mockRestore();
  });

  it('stop() stops the player and progress but keeps the current selection for direct restart', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(soundA);
    });
    expect(result.current.isPlaying).toBe(true);
    act(() => {
      result.current.stop();
    });
    expect(mockPlayerStop).toHaveBeenCalledTimes(1);
    expect(result.current.isPlaying).toBe(false);
    // Selection is kept so playback can be restarted directly after stop
    expect(result.current.currentSound).toEqual(soundA);
    expect(result.current.progress).toBe(0);
  });
});

describe('useBackgroundMusic — volume / seek / context / progress', () => {
  it('setVolume updates state and forwards to the player', async () => {
    const { result } = await renderLoaded(null);
    act(() => {
      result.current.setVolume(0.3);
    });
    expect(result.current.volume).toBe(0.3);
    expect(mockPlayerSetVolume).toHaveBeenCalledWith(0.3);
    act(() => {
      result.current.handleSetVolume(0.9);
    });
    expect(result.current.volume).toBe(0.9);
    expect(mockPlayerSetVolume).toHaveBeenCalledWith(0.9);
  });

  it('seekTo sets currentTime from percentage when duration is known, ignores when not', async () => {
    const { result } = await renderLoaded(null);
    mockPlayerElement.duration = 200;
    act(() => {
      result.current.seekTo(25);
    });
    expect(mockPlayerElement.currentTime).toBe(50);
    mockPlayerElement.duration = 0;
    mockPlayerElement.currentTime = 7;
    act(() => {
      result.current.seekTo(80);
    });
    expect(mockPlayerElement.currentTime).toBe(7); // unchanged
  });

  it('getCurrentTime returns the element currentTime', async () => {
    const { result } = await renderLoaded(null);
    mockPlayerElement.currentTime = 33;
    expect(result.current.getCurrentTime()).toBe(33);
  });

  it('handleSetContext updates the context state', async () => {
    const { result } = await renderLoaded(null);
    expect(result.current.context).toBe('All');
    act(() => {
      result.current.handleSetContext('nature');
    });
    expect(result.current.context).toBe('nature');
  });

  it('progress tracking ticks every 500ms and is cleared when already running', async () => {
    jest.useFakeTimers();
    try {
      const { result } = await renderLoaded(null);
      mockPlayerElement.duration = 100;
      mockPlayerElement.currentTime = 50;
      await act(async () => {
        await result.current.playSpecificSound(soundA);
      });
      await act(async () => {
        await result.current.playSpecificSound(soundB); // second call clears the first interval
      });
      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect(result.current.progress).toBe(50);

      // duration 0 → no progress update
      mockPlayerElement.duration = 0;
      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect(result.current.progress).toBe(50);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('useBackgroundMusic — remote playback (playReceived / stopReceived)', () => {
  it('playReceived sets src/volume, adjusts currentTime from timestamp, plays when user interacted', async () => {
    const { result } = await renderLoaded(null);
    act(() => {
      result.current.setUserInteracted(true);
    });
    const before = Date.now();
    await act(async () => {
      await result.current.playReceived({
        filename: 'a.mp3',
        credit: 'c',
        timestamp: before,
        currentTime: 10,
      });
    });
    expect(mockPlayerElement.src).toBe('/assets/background/a.mp3');
    expect(mockPlayerElement.volume).toBe(0.5);
    // adjusted = 10 + (now - before)/1000 ≥ 10
    expect(mockPlayerElement.currentTime).toBeGreaterThanOrEqual(10);
    expect(mockPlayerElement.play).toHaveBeenCalledTimes(1);
    expect(result.current.isPlaying).toBe(true);
    // known filename → currentSound from the loaded list, with credit override
    expect(result.current.currentSound?.filename).toBe('a.mp3');
    expect(result.current.currentSound?.credit).toBe('c');
  });

  it('playReceived without timestamp leaves currentTime alone and builds a fallback currentSound for unknown filenames', async () => {
    const { result } = await renderLoaded(null);
    act(() => {
      result.current.setUserInteracted(true);
    });
    mockPlayerElement.currentTime = 5;
    await act(async () => {
      await result.current.playReceived({ filename: 'unknown.mp3', credit: 'x' });
    });
    expect(mockPlayerElement.currentTime).toBe(5);
    expect(result.current.currentSound?.filename).toBe('unknown.mp3');
    expect(result.current.currentSound?.name).toBe('unknown.mp3');
    expect(result.current.currentSound?.id).toBe('');
  });

  it('playReceived when autoplay is blocked (not interacted) calls onAutoplayBlocked and stays stopped', async () => {
    const onAutoplayBlocked = jest.fn();
    const { result } = await renderLoaded(null, onAutoplayBlocked);
    await act(async () => {
      await result.current.playReceived({ filename: 'a.mp3' });
    });
    expect(mockPlayerElement.play).not.toHaveBeenCalled();
    expect(result.current.isPlaying).toBe(false);
    expect(onAutoplayBlocked).toHaveBeenCalledTimes(1);
  });

  it('playReceived without onAutoplayBlocked callback just stays stopped', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playReceived({ filename: 'a.mp3' });
    });
    expect(result.current.isPlaying).toBe(false);
  });

  it('playReceived treats a NotAllowedError from play() as autoplay blocked', async () => {
    const onAutoplayBlocked = jest.fn();
    const { result } = await renderLoaded(null, onAutoplayBlocked);
    act(() => {
      result.current.setUserInteracted(true);
    });
    mockPlayerElement.play.mockRejectedValueOnce(
      Object.assign(new Error('blocked'), { name: 'NotAllowedError' })
    );
    await act(async () => {
      await result.current.playReceived({ filename: 'a.mp3' });
    });
    expect(result.current.isPlaying).toBe(false);
    expect(onAutoplayBlocked).toHaveBeenCalledTimes(1);
  });

  it('playReceived treats other play() errors as generic failures (no autoplay callback)', async () => {
    const onAutoplayBlocked = jest.fn();
    const { result } = await renderLoaded(null, onAutoplayBlocked);
    act(() => {
      result.current.setUserInteracted(true);
    });
    mockPlayerElement.play.mockRejectedValueOnce(new Error('codec'));
    await act(async () => {
      await result.current.playReceived({ filename: 'a.mp3' });
    });
    expect(result.current.isPlaying).toBe(false);
    expect(onAutoplayBlocked).not.toHaveBeenCalled();
  });

  it('stopReceived stops playback', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(soundA);
    });
    act(() => {
      result.current.stopReceived();
    });
    expect(mockPlayerStop).toHaveBeenCalled();
    expect(result.current.isPlaying).toBe(false);
  });

  it('setOnTrackEnded replaces the ended callback', async () => {
    const { result } = await renderLoaded(null);
    const cb = jest.fn();
    act(() => {
      result.current.setOnTrackEnded(cb);
    });
    await act(async () => {
      await result.current.playSpecificSound(soundA);
    });
    await act(async () => {
      lastOnEnded()();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(cb).toHaveBeenCalledTimes(1);
    act(() => {
      result.current.setOnTrackEnded(undefined);
    });
    await act(async () => {
      await result.current.playSpecificSound(soundB);
    });
    await act(async () => {
      lastOnEnded()();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(cb).toHaveBeenCalledTimes(1); // not called again
  });
});

describe('useBackgroundMusic — pause / resume', () => {
  it('pause() pauses the player but keeps the current selection', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(soundA);
    });
    expect(result.current.isPlaying).toBe(true);

    act(() => {
      result.current.pause();
    });

    expect(mockPlayerPause).toHaveBeenCalledTimes(1);
    expect(result.current.isPlaying).toBe(false);
    expect(result.current.currentSound).toEqual(soundA);
  });

  it('resume() replays the loaded element when it matches the selection', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(soundA);
    });
    mockPlayerElement.src = '/assets/background/a.mp3';
    act(() => {
      result.current.pause();
    });
    mockPlayerElement.play.mockClear();

    await act(async () => {
      await result.current.resume();
    });

    expect(mockPlayerElement.play).toHaveBeenCalledTimes(1);
    expect(result.current.isPlaying).toBe(true);
    // No reload through player.play: still only the initial call
    expect(mockPlayerPlay).toHaveBeenCalledTimes(1);
  });

  it('resume() falls back to playSpecificSound when nothing is loaded', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(soundA);
    });
    mockPlayerElement.src = '';
    mockPlayerPlay.mockClear();

    await act(async () => {
      await result.current.resume();
    });

    expect(mockPlayerPlay).toHaveBeenCalledTimes(1);
    expect(mockPlayerPlay.mock.calls[0][0]).toBe('/assets/background/a.mp3');
  });

  it('resume() falls back when a different track is loaded', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(soundA);
    });
    mockPlayerElement.src = '/assets/background/other.mp3';
    mockPlayerPlay.mockClear();

    await act(async () => {
      await result.current.resume();
    });

    expect(mockPlayerPlay).toHaveBeenCalledTimes(1);
    expect(mockPlayerPlay.mock.calls[0][0]).toBe('/assets/background/a.mp3');
  });

  it('resume() does nothing without a current selection', async () => {
    const { result } = await renderLoaded(null);
    mockPlayerPlay.mockClear();

    await act(async () => {
      await result.current.resume();
    });

    expect(mockPlayerPlay).not.toHaveBeenCalled();
    expect(result.current.isPlaying).toBe(false);
  });

  it('resume() reports the error and stays stopped when the element play fails', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.playSpecificSound(soundA);
    });
    mockPlayerElement.src = '/assets/background/a.mp3';
    mockPlayerElement.play.mockRejectedValueOnce(new Error('decode failed'));

    await act(async () => {
      await result.current.resume();
    });

    expect(handleError).toHaveBeenCalledWith(expect.any(Error), 'useBackgroundMusic.resume');
    expect(result.current.isPlaying).toBe(false);
  });
});
