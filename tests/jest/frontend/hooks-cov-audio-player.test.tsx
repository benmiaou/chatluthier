/**
 * Coverage tests for src/hooks/useAudioPlayer.ts
 * Uses the REAL AudioPlayer class + useAudioPlayer hook with a mocked global
 * Audio element and a mocked @sentry/react (captureException).
 *
 * Covers: same-URL early return, ended-restart, startTime metadata wait +
 * seek double-check, AbortError vs other errors (Sentry + rethrow), Sentry
 * failure fallback, stop/pause/setVolume/accessors, and the hook wrappers.
 */

import { renderHook, act } from '@testing-library/react';

jest.mock('@sentry/react', () => ({
  captureException: jest.fn(),
}));

import * as Sentry from '@sentry/react';
import { AudioPlayer, useAudioPlayer } from '../../../src/hooks/useAudioPlayer';

const URL_A = '/assets/background/a.mp3';
const URL_B = '/assets/background/b.mp3';

// HAVE_METADATA = 1, HAVE_FUTURE_DATA = 3 (jsdom constants)
const HAVE_METADATA = 1;
const HAVE_FUTURE_DATA = 3;

interface MockAudioEl {
  src: string;
  volume: number;
  currentTime: number;
  duration: number;
  paused: boolean;
  ended: boolean;
  readyState: number;
  loop: boolean;
  onended: null | (() => void);
  onerror: null | (() => void);
  play: jest.Mock<Promise<void>, []>;
  pause: jest.Mock<void, []>;
  addEventListener: jest.Mock<void, [string, () => void, unknown?]>;
  removeEventListener: jest.Mock<void, []>;
}

let lastAudio: MockAudioEl;

class MockAudio {
  src = '';
  volume = 1;
  currentTime = 0;
  duration = 0;
  paused = true;
  ended = false;
  readyState = 4;
  loop = false;
  onended: null | (() => void) = null;
  onerror: null | (() => void) = null;
  play: jest.Mock<Promise<void>, []>;
  pause: jest.Mock<void, []>;
  addEventListener: jest.Mock<void, [string, () => void, unknown?]>;
  removeEventListener: jest.Mock<void, []>;

  constructor() {
    this.play = jest.fn(() => Promise.resolve());
    this.pause = jest.fn();
    this.addEventListener = jest.fn();
    this.removeEventListener = jest.fn();
    lastAudio = this as unknown as MockAudioEl;
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as unknown as { Audio: unknown }).Audio = MockAudio;
});

describe('AudioPlayer.play — early-return paths', () => {
  it('returns early (only adjusting volume) when the same URL is already playing', async () => {
    const player = new AudioPlayer();
    const el = lastAudio;
    el.src = URL_A;
    el.paused = false;
    el.ended = false;
    el.readyState = HAVE_FUTURE_DATA;
    el.volume = 0.5;

    await player.play(URL_A, 0.9); // |0.9 - 0.5| > 0.01 → volume updated
    expect(el.volume).toBeCloseTo(0.9);
    expect(el.play).not.toHaveBeenCalled();

    await player.play(URL_A, 0.905); // within 0.01 → volume untouched
    expect(el.volume).toBeCloseTo(0.9);
    expect(el.play).not.toHaveBeenCalled();
  });

  it('restarts from 0 when the same URL has ended', async () => {
    const player = new AudioPlayer();
    const el = lastAudio;
    el.src = URL_A;
    el.ended = true;
    el.paused = true;
    el.currentTime = 42;

    await player.play(URL_A, 1);
    expect(el.currentTime).toBe(0); // reset because ended
    expect(el.play).toHaveBeenCalledTimes(1);
  });

  it('resets src/currentTime when switching to a different URL and wires onEnded', async () => {
    const player = new AudioPlayer();
    const el = lastAudio;
    el.src = URL_A;
    el.currentTime = 9;
    const onEnded = jest.fn();
    await player.play(URL_B, 0.7, onEnded);
    expect(el.src).toBe(URL_B);
    expect(el.currentTime).toBe(0);
    expect(el.volume).toBeCloseTo(0.7);
    expect(el.onended).toBe(onEnded);
    expect(el.play).toHaveBeenCalledTimes(1);
  });

  it('leaves onended null when no onEnded callback is given', async () => {
    const player = new AudioPlayer();
    await player.play(URL_A);
    expect(lastAudio.onended).toBeNull();
  });
});

describe('AudioPlayer.play — startTime handling', () => {
  it('seeks directly when metadata is already loaded, and re-seeks if play moved the position', async () => {
    const player = new AudioPlayer();
    const el = lastAudio;
    el.readyState = HAVE_METADATA + 1; // metadata loaded
    el.play.mockImplementationOnce(() => {
      el.currentTime = 0; // simulate the browser resetting position on play
      el.paused = false;
      return Promise.resolve();
    });
    await player.play(URL_A, 1, undefined, 30);
    expect(el.addEventListener).not.toHaveBeenCalled(); // no metadata wait
    expect(el.currentTime).toBe(30); // double-check re-applied the seek
    expect(el.play).toHaveBeenCalledTimes(1);
  });

  it('does not re-seek when the position already matches startTime', async () => {
    const player = new AudioPlayer();
    const el = lastAudio;
    el.readyState = 4;
    el.play.mockImplementationOnce(() => {
      el.paused = false; // currentTime stays at 30 (set before play)
      return Promise.resolve();
    });
    await player.play(URL_A, 1, undefined, 30);
    expect(el.currentTime).toBe(30);
  });

  it('waits for loadedmetadata before seeking when metadata is not loaded', async () => {
    jest.useFakeTimers();
    try {
      const player = new AudioPlayer();
      const el = lastAudio;
      el.readyState = 0; // HAVE_NOTHING
      let metadataListener: (() => void) | undefined;
      el.addEventListener.mockImplementation((type: string, cb: () => void) => {
        if (type === 'loadedmetadata') {
          metadataListener = cb;
        }
      });

      const p = player.play(URL_A, 1, undefined, 25);
      expect(el.addEventListener).toHaveBeenCalledWith('loadedmetadata', expect.any(Function), {
        once: true,
      });
      // resolve via the 2s fallback timeout instead of the event
      jest.advanceTimersByTime(2000);
      await p;
      expect(el.currentTime).toBe(25);
      expect(el.play).toHaveBeenCalledTimes(1);
      expect(metadataListener).toBeDefined();
    } finally {
      jest.useRealTimers();
    }
  });

  it('resolves the metadata wait via the loadedmetadata event when it fires first', async () => {
    const player = new AudioPlayer();
    const el = lastAudio;
    el.readyState = 0;
    let metadataListener: (() => void) | undefined;
    el.addEventListener.mockImplementation((type: string, cb: () => void) => {
      if (type === 'loadedmetadata') {
        metadataListener = cb;
      }
    });
    const p = player.play(URL_A, 1, undefined, 12);
    metadataListener?.();
    await p;
    expect(el.currentTime).toBe(12);
  });
});

describe('AudioPlayer.play — error handling', () => {
  it('swallows AbortError (logs a warning, does not rethrow)', async () => {
    const player = new AudioPlayer();
    lastAudio.play.mockRejectedValueOnce(
      Object.assign(new Error('aborted'), { name: 'AbortError' })
    );
    await expect(player.play(URL_A)).resolves.toBeUndefined();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('reports other errors to Sentry with context and rethrows', async () => {
    const player = new AudioPlayer();
    const el = lastAudio;
    const err = Object.assign(new Error('not allowed'), { name: 'NotAllowedError' });
    el.play.mockRejectedValueOnce(err);
    await expect(player.play(URL_A, 0.5, undefined, 3)).rejects.toBe(err);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      err,
      expect.objectContaining({
        contexts: {
          audioPlayer: expect.objectContaining({ url: URL_A, volume: 0.5, startTime: 3 }),
        },
      })
    );
  });

  it('still rethrows the original error when Sentry.captureException itself throws', async () => {
    const player = new AudioPlayer();
    const err = new Error('codec');
    lastAudio.play.mockRejectedValueOnce(err);
    (Sentry.captureException as jest.Mock).mockImplementationOnce(() => {
      throw new Error('sentry down');
    });
    await expect(player.play(URL_A)).rejects.toBe(err);
  });
});

describe('AudioPlayer — stop / pause / setVolume / accessors', () => {
  it('stop() pauses, rewinds and clears handlers', async () => {
    const player = new AudioPlayer();
    const el = lastAudio;
    await player.play(URL_A, 1, () => {});
    el.currentTime = 55;
    player.stop();
    expect(el.pause).toHaveBeenCalledTimes(1);
    expect(el.currentTime).toBe(0);
    expect(el.onended).toBeNull();
    expect(el.onerror).toBeNull();
  });

  it('pause() only pauses', async () => {
    const player = new AudioPlayer();
    player.pause();
    expect(lastAudio.pause).toHaveBeenCalledTimes(1);
    expect(lastAudio.currentTime).toBe(0); // untouched
  });

  it('setVolume clamps to [0, 1]', () => {
    const player = new AudioPlayer();
    player.setVolume(5);
    expect(lastAudio.volume).toBe(1);
    player.setVolume(-3);
    expect(lastAudio.volume).toBe(0);
    player.setVolume(0.25);
    expect(lastAudio.volume).toBeCloseTo(0.25);
  });

  it('getElement / currentTime / duration accessors proxy the element', async () => {
    const player = new AudioPlayer();
    const el = lastAudio;
    expect(player.getElement()).toBe(el);
    player.currentTime = 12;
    expect(player.currentTime).toBe(12);
    expect(el.currentTime).toBe(12);
    el.duration = 99;
    expect(player.duration).toBe(99);
    el.duration = NaN; // jsdom-like: falsy → 0
    expect(player.duration).toBe(0);
  });
});

describe('useAudioPlayer hook', () => {
  it('exposes player ref and play/stop/setVolume wrappers around a real AudioPlayer', async () => {
    const { result } = renderHook(() => useAudioPlayer());
    expect(result.current.player.current).toBeInstanceOf(AudioPlayer);

    await act(async () => {
      await result.current.play(URL_A, 0.4);
    });
    expect(lastAudio.play).toHaveBeenCalledTimes(1);
    expect(lastAudio.src).toBe(URL_A);
    expect(lastAudio.volume).toBeCloseTo(0.4);

    act(() => {
      result.current.setVolume(2);
    });
    expect(lastAudio.volume).toBe(1); // clamped

    act(() => {
      result.current.stop();
    });
    expect(lastAudio.pause).toHaveBeenCalledTimes(1);
    expect(lastAudio.currentTime).toBe(0);
  });
});
