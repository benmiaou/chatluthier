/**
 * Behavioral tests for the audio hooks (regressions from the project audit):
 *
 * - useBackgroundMusic: in a session the server drives the playlist, so a local
 *   track end must NOT auto-advance (double-advance bug); outside a session it
 *   must. playSpecificSound must forward startTime for position sync.
 * - useSoundboard.stopAll must actually stop every playing Audio element.
 * - useAmbianceSounds.savePreset/deletePreset must not touch local state when
 *   the server call fails, and must notify the user.
 */

import { renderHook, act } from '@testing-library/react';

const mockPlay = jest.fn().mockResolvedValue(undefined);
const mockStop = jest.fn();
const mockSetVolume = jest.fn();
const mockAudioElement = {
  currentTime: 0,
  duration: 100,
  paused: true,
  onended: null as null | (() => void),
  onerror: null as null | (() => void),
};

jest.mock('../../../src/hooks/useAudioPlayer', () => ({
  AudioPlayer: jest.fn().mockImplementation(() => ({
    play: mockPlay,
    stop: mockStop,
    setVolume: mockSetVolume,
    getElement: () => mockAudioElement,
  })),
  precacheAudio: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn(), clean: jest.fn() },
}));

import { useBackgroundMusic } from '../../../src/hooks/useBackgroundMusic';
import { useSoundboard } from '../../../src/hooks/useSoundboard';
import { useAmbianceSounds } from '../../../src/hooks/useAmbianceSounds';
import { notifications } from '@mantine/notifications';

const soundA = {
  id: '1',
  name: 'A',
  filename: 'a.mp3',
  category: 'background',
  contexts: [['calm', 'nature']],
};
const soundB = {
  id: '2',
  name: 'B',
  filename: 'b.mp3',
  category: 'background',
  contexts: [['calm', 'nature']],
};

function mockFetchSounds() {
  (global.fetch as jest.Mock).mockImplementation((url: string) => {
    if (String(url).includes('/backgroundMusic') || String(url).includes('/ambianceSounds')) {
      return Promise.resolve({ ok: true, json: async () => [soundA, soundB] });
    }
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });
}

describe('useBackgroundMusic - session playlist driving (regression)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPlay.mockResolvedValue(undefined);
    mockFetchSounds();
  });

  it('auto-advances locally when NOT in a session', async () => {
    const { result } = renderHook(() => useBackgroundMusic(null, undefined, undefined, null));
    await act(async () => {
      await result.current.loadSounds();
    });

    await act(async () => {
      await result.current.playSpecificSound(soundA as never);
    });
    expect(mockPlay).toHaveBeenCalledTimes(1);
    expect(mockPlay.mock.calls[0][3]).toBe(0); // startTime default

    // Simulate the track ending
    const onEnded = mockPlay.mock.calls[0][2] as () => void;
    await act(async () => {
      onEnded();
      await new Promise((r) => setTimeout(r, 20));
    });

    // Local auto-advance happened → second play call (sound B)
    expect(mockPlay).toHaveBeenCalledTimes(2);
    expect(mockPlay.mock.calls[1][0]).toBe('/assets/background/b.mp3');
  });

  it('does NOT auto-advance locally in a session, but notifies the server (leader)', async () => {
    const onTrackEnded = jest.fn();
    const { result } = renderHook(() =>
      useBackgroundMusic(null, undefined, onTrackEnded, 'session-1')
    );
    await act(async () => {
      await result.current.loadSounds();
    });

    await act(async () => {
      await result.current.playSpecificSound(soundA as never);
    });
    expect(mockPlay).toHaveBeenCalledTimes(1);

    const onEnded = mockPlay.mock.calls[0][2] as () => void;
    await act(async () => {
      onEnded();
      await new Promise((r) => setTimeout(r, 20));
    });

    // No local auto-advance (server will broadcast the next track)
    expect(mockPlay).toHaveBeenCalledTimes(1);
    // But the server was notified (leader → trackEnded)
    expect(onTrackEnded).toHaveBeenCalledTimes(1);
  });

  it('forwards startTime to the player for position sync', async () => {
    const { result } = renderHook(() => useBackgroundMusic(null, undefined, undefined, null));
    await act(async () => {
      await result.current.loadSounds();
    });
    await act(async () => {
      await result.current.playSpecificSound(soundA as never, 42);
    });
    expect(mockPlay).toHaveBeenCalledWith(
      '/assets/background/a.mp3',
      expect.any(Number),
      expect.any(Function),
      42
    );
  });
});

describe('useSoundboard - stopAll (regression: was a no-op stub)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stops every playing audio element', () => {
    const instances: Array<{
      src: string;
      volume: number;
      paused: boolean;
      currentTime: number;
      play: () => Promise<void>;
      pause: () => void;
    }> = [];
    (global as unknown as { Audio: unknown }).Audio = jest
      .fn()
      .mockImplementation((src: string) => {
        const a = {
          src,
          volume: 1,
          paused: true,
          currentTime: 0,
          onended: null,
          play() {
            this.paused = false;
            return Promise.resolve();
          },
          pause() {
            this.paused = true;
          },
        };
        instances.push(a);
        return a;
      });

    const { result } = renderHook(() => useSoundboard(null));
    act(() => {
      result.current.playSound(soundA as never);
      result.current.playSound(soundB as never);
    });
    expect(instances).toHaveLength(2);
    expect(instances.every((a) => !a.paused)).toBe(true);

    act(() => {
      result.current.stopAll();
    });
    expect(instances.every((a) => a.paused)).toBe(true);
    expect(instances.every((a) => a.currentTime === 0)).toBe(true);
  });
});

describe('useAmbianceSounds - preset saves are not optimistic (regression)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not update local presets and notifies when the server save fails', async () => {
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (String(url).includes('/save-preset')) {
        return Promise.resolve({ ok: false, status: 500, text: async () => 'boom' });
      }
      return Promise.resolve({ ok: true, json: async () => [] });
    });

    const { result } = renderHook(() => useAmbianceSounds('user1'));
    await act(async () => {
      await result.current.savePreset('mix');
    });

    expect(result.current.presets['mix']).toBeUndefined();
    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({ color: 'red', title: 'Save failed' })
    );
  });

  it('updates local presets only when the server confirms', async () => {
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (String(url).includes('/save-preset')) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ success: true }) });
      }
      return Promise.resolve({ ok: true, json: async () => [] });
    });

    const { result } = renderHook(() => useAmbianceSounds('user1'));
    await act(async () => {
      await result.current.savePreset('mix');
    });

    expect(result.current.presets['mix']).toBeDefined();
    expect(notifications.show).not.toHaveBeenCalled();
  });
});
