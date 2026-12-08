/**
 * Coverage tests for src/hooks/useAmbianceSounds.ts
 * Real hook, mocked global Audio + fetch per endpoint + mocked notifications/logger.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useAmbianceSounds } from '../../../src/hooks/useAmbianceSounds';
import type { Sound } from '../../../src/types/sound';

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn(), clean: jest.fn() },
}));

jest.mock('../../../src/utils/logger', () => ({
  handleError: jest.fn(),
  logWarning: jest.fn(),
  logInfo: jest.fn(),
}));

import { notifications } from '@mantine/notifications';
import { handleError } from '../../../src/utils/logger';

// ── Mock Audio ──────────────────────────────────────────────────────────────

interface MockAudioInstance {
  src: string;
  volume: number;
  paused: boolean;
  loop: boolean;
  play: jest.Mock<Promise<void>, []>;
  pause: jest.Mock<void, []>;
}

let mockAudioInstances: MockAudioInstance[];
let mockPlayImpl: () => Promise<void>;

class MockAudio {
  src: string;
  volume = 1;
  paused = true;
  loop = false;
  play: jest.Mock<Promise<void>, []>;
  pause: jest.Mock<void, []>;

  constructor(src = '') {
    this.src = src;
    this.play = jest.fn(() => mockPlayImpl());
    this.pause = jest.fn();
    mockAudioInstances.push(this as unknown as MockAudioInstance);
  }
}

// ── fetch helpers ───────────────────────────────────────────────────────────

const MAIN_SOUNDS = [
  { id: '1', name: 'Rain', filename: 'rain.mp3', category: 'ambiance', contexts: ['tavern'] },
  { id: '2', filename: 'wind.mp3', category: 'ambiance', display_name: 'Wind DN' }, // name fallback
  { id: '3', filename: 'fire.mp3', category: 'ambiance', isEnabled: false }, // filtered out
  { id: '4', filename: null, category: 'ambiance' }, // null filename edge
] as unknown as Sound[];

const USER_SOUNDS = [
  { id: '1', name: 'Rain (user)', filename: 'rain.mp3', category: 'ambiance' }, // merge hit
] as unknown as Sound[];

function mockFetchOk(presets: unknown = { presets: { mix: { 'rain.mp3': 0.5 } } }) {
  (globalThis.fetch as jest.Mock).mockImplementation((url: string) => {
    const u = String(url);
    if (u.includes('/ambianceSounds?userId=')) {
      return Promise.resolve({ ok: true, json: async () => USER_SOUNDS });
    }
    if (u.includes('/ambianceSounds')) {
      return Promise.resolve({ ok: true, json: async () => MAIN_SOUNDS });
    }
    if (u.includes('/load-presets')) {
      return Promise.resolve({ ok: true, json: async () => presets });
    }
    if (u.includes('/save-preset')) {
      return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
    }
    if (u.includes('/delete-preset')) {
      return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
    }
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });
}

const notAllowed = () => Object.assign(new Error('autoplay blocked'), { name: 'NotAllowedError' });

beforeEach(() => {
  jest.clearAllMocks();
  // clearAllMocks does not reset implementations — restore the default no-op
  (handleError as jest.Mock).mockReset().mockImplementation(() => {});
  mockAudioInstances = [];
  mockPlayImpl = () => Promise.resolve(undefined);
  (globalThis as unknown as { Audio: unknown }).Audio = MockAudio;
  mockFetchOk();
});

async function renderLoaded(userId: string | null = null) {
  const rendered = renderHook(() => useAmbianceSounds(userId));
  await waitFor(() => expect(rendered.result.current.allBars.length).toBeGreaterThan(0));
  return rendered;
}

describe('useAmbianceSounds — loadSounds', () => {
  it('loads main sounds only when userId is null; filters isEnabled=false; creates Audio per bar', async () => {
    const { result } = await renderLoaded(null);
    const urls = (globalThis.fetch as jest.Mock).mock.calls.map((c) => String(c[0]));
    expect(urls).toEqual(['/ambianceSounds']);

    // fire.mp3 filtered out → 3 bars (rain, wind, null-filename)
    expect(result.current.allBars.map((b) => b.sound.filename)).toEqual([
      'rain.mp3',
      'wind.mp3',
      null,
    ]);
    expect(mockAudioInstances).toHaveLength(3);
    expect(mockAudioInstances[0].src).toBe('/assets/ambiance/rain.mp3');
    expect(mockAudioInstances[0].loop).toBe(true);
    expect(mockAudioInstances[0].volume).toBe(0);
    // name fallback: display_name used when name missing
    expect(result.current.allBars[1].sound.name).toBe('Wind DN');
  });

  it('merges user sounds over main and falls back to filename when no name at all', async () => {
    (globalThis.fetch as jest.Mock).mockImplementation((url: string) => {
      const u = String(url);
      if (u.includes('/ambianceSounds?userId=')) {
        return Promise.resolve({
          ok: true,
          json: async () => [{ id: '2', filename: 'wind.mp3', category: 'ambiance' }],
        });
      }
      if (u.includes('/ambianceSounds')) {
        return Promise.resolve({
          ok: true,
          json: async () => [{ id: '2', filename: 'wind.mp3', category: 'ambiance' }],
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });
    const { result } = await renderLoaded('u1');
    const urls = (globalThis.fetch as jest.Mock).mock.calls.map((c) => String(c[0]));
    expect(urls).toEqual(['/ambianceSounds', '/ambianceSounds?userId=u1']);
    // merged user sound has no name/display_name → filename fallback
    expect(result.current.allBars[0].sound.name).toBe('wind.mp3');
  });

  it('calls handleError when the initial load fails', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'boom',
    });
    const { result } = renderHook(() => useAmbianceSounds(null));
    await waitFor(() => expect(handleError).toHaveBeenCalled());
    expect(handleError).toHaveBeenCalledWith(expect.any(Error), 'useAmbianceSounds.loadSounds');
    expect(result.current.allBars).toEqual([]);
  });

  it('reloads on soundsUpdated and swallows rejections when the logger throws', async () => {
    const { result } = await renderLoaded(null);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      window.dispatchEvent(new Event('soundsUpdated'));
    });
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(2));

    // now make the reload fail AND the logger throw → handler .catch fires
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
    expect(result.current.allBars.length).toBeGreaterThan(0);
  });

  it('removes the soundsUpdated listener on unmount', async () => {
    const removeSpy = jest.spyOn(window, 'removeEventListener');
    const { unmount } = await renderLoaded(null);
    unmount();
    expect(removeSpy).toHaveBeenCalledWith('soundsUpdated', expect.any(Function));
    removeSpy.mockRestore();
  });

  it('pauses all bars and clears src on unmount', async () => {
    const { unmount } = await renderLoaded(null);
    unmount();
    mockAudioInstances.forEach((a) => {
      expect(a.pause).toHaveBeenCalledTimes(1);
      expect(a.src).toBe('');
    });
  });
});

describe('useAmbianceSounds — volume control', () => {
  it('setBarVolume plays audio when volume > 0 and paused', async () => {
    const { result } = await renderLoaded(null);
    act(() => {
      result.current.setBarVolume('rain.mp3', 0.6);
    });
    const audio = mockAudioInstances[0];
    expect(audio.volume).toBe(0.6);
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(result.current.allBars[0].volume).toBe(0.6);
  });

  it('setBarVolume pauses audio when volume is 0', async () => {
    const { result } = await renderLoaded(null);
    act(() => {
      result.current.setBarVolume('rain.mp3', 0);
    });
    expect(mockAudioInstances[0].pause).toHaveBeenCalledTimes(1);
    expect(mockAudioInstances[0].play).not.toHaveBeenCalled();
  });

  it('setBarVolume does nothing when volume > 0 but audio is already playing', async () => {
    const { result } = await renderLoaded(null);
    mockAudioInstances[0].paused = false;
    act(() => {
      result.current.setBarVolume('rain.mp3', 0.9);
    });
    expect(mockAudioInstances[0].volume).toBe(0.9);
    expect(mockAudioInstances[0].play).not.toHaveBeenCalled();
    expect(mockAudioInstances[0].pause).not.toHaveBeenCalled();
  });

  it('setBarVolume with an unknown filename leaves bars untouched', async () => {
    const { result } = await renderLoaded(null);
    const before = result.current.allBars.map((b) => ({ ...b }));
    act(() => {
      result.current.setBarVolume('ghost.mp3', 0.5);
    });
    // every bar is returned unchanged (same object references inside the new array)
    expect(result.current.allBars.map((b) => ({ ...b }))).toEqual(before);
    expect(result.current.allBars.every((b) => b.volume === 0)).toBe(true);
    mockAudioInstances.forEach((a) => expect(a.play).not.toHaveBeenCalled());
  });

  it('retries play after NotAllowedError once the 100ms delay elapses', async () => {
    mockPlayImpl = () => Promise.reject(notAllowed());
    const { result } = await renderLoaded(null);
    act(() => {
      result.current.setBarVolume('rain.mp3', 0.5);
    });
    expect(mockAudioInstances[0].play).toHaveBeenCalledTimes(1);
    // wait for the retry timer (100ms) + flush
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
    // paused still true and volume > 0 → retried
    expect(mockAudioInstances[0].play).toHaveBeenCalledTimes(2);
  });

  it('does not retry when the retry finds volume 0', async () => {
    mockPlayImpl = () => Promise.reject(notAllowed());
    const { result } = await renderLoaded(null);
    act(() => {
      result.current.setBarVolume('rain.mp3', 0.5);
    });
    // flush the rejection so the retry timer is scheduled
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    // simulate volume going back to 0 before the retry fires
    mockAudioInstances[0].volume = 0;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
    expect(mockAudioInstances[0].play).toHaveBeenCalledTimes(1);
  });

  it('does not retry on non-NotAllowedError rejections', async () => {
    mockPlayImpl = () => Promise.reject(Object.assign(new Error('abort'), { name: 'AbortError' }));
    const { result } = await renderLoaded(null);
    act(() => {
      result.current.setBarVolume('rain.mp3', 0.5);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
    expect(mockAudioInstances[0].play).toHaveBeenCalledTimes(1);
  });

  it('reset pauses every bar and zeroes volumes', async () => {
    const { result } = await renderLoaded(null);
    act(() => {
      result.current.setBarVolume('rain.mp3', 0.6);
    });
    act(() => {
      result.current.reset();
    });
    expect(result.current.allBars.every((b) => b.volume === 0)).toBe(true);
    mockAudioInstances.forEach((a) => {
      expect(a.pause).toHaveBeenCalled();
      expect(a.volume).toBe(0);
    });
  });
});

describe('useAmbianceSounds — status sync', () => {
  it('getStatus returns filename → volume map', async () => {
    const { result } = await renderLoaded(null);
    act(() => {
      result.current.setBarVolume('rain.mp3', 0.4);
    });
    const status = result.current.getStatus();
    expect(status['rain.mp3']).toBe(0.4);
    expect(status['wind.mp3']).toBe(0);
  });

  it('applyStatus updates audio only when the volume changed', async () => {
    const { result } = await renderLoaded(null);
    act(() => {
      result.current.setBarVolume('rain.mp3', 0.4);
    });
    mockAudioInstances[0].play.mockClear();

    // changed volume → updateBarAudio runs (play called)
    act(() => {
      result.current.applyStatus({ 'rain.mp3': 0.8, 'wind.mp3': 0 });
    });
    expect(result.current.allBars[0].volume).toBe(0.8);
    expect(mockAudioInstances[0].play).toHaveBeenCalledTimes(1);

    // same volume → no audio update
    mockAudioInstances[0].play.mockClear();
    act(() => {
      result.current.applyStatus({ 'rain.mp3': 0.8 });
    });
    expect(mockAudioInstances[0].play).not.toHaveBeenCalled();
    // missing key → ?? 0 → wind back to 0
    expect(result.current.allBars[1].volume).toBe(0);
  });

  it('applyStatus handles a null filename bar via the ?? fallback', async () => {
    const { result } = await renderLoaded(null);
    // null-filename bar exists (3rd bar); status without its key → 0 via ?? 0
    act(() => {
      result.current.applyStatus({});
    });
    expect(result.current.allBars[2].volume).toBe(0);
  });
});

describe('useAmbianceSounds — presets', () => {
  it('loadPresets is a no-op without userId', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.loadPresets();
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1); // only the initial loadSounds
    expect(result.current.presets).toEqual({});
  });

  it('loadPresets loads presets from the server', async () => {
    const { result } = await renderLoaded('u1');
    await act(async () => {
      await result.current.loadPresets();
    });
    const urls = (globalThis.fetch as jest.Mock).mock.calls.map((c) => String(c[0]));
    expect(urls).toContain('/load-presets?userId=u1');
    expect(result.current.presets).toEqual({ mix: { 'rain.mp3': 0.5 } });
  });

  it('loadPresets falls back to {} when the response has no presets key or is null', async () => {
    mockFetchOk({}); // no presets key
    const { result } = await renderLoaded('u1');
    await act(async () => {
      await result.current.loadPresets();
    });
    expect(result.current.presets).toEqual({});

    mockFetchOk(null); // null body
    await act(async () => {
      await result.current.loadPresets();
    });
    expect(result.current.presets).toEqual({});
  });

  it('loadPresets silently ignores fetch errors', async () => {
    const { result } = await renderLoaded('u1');
    (globalThis.fetch as jest.Mock).mockImplementation((url: string) => {
      if (String(url).includes('/load-presets')) {
        return Promise.resolve({ ok: false, status: 500, text: async () => 'x' });
      }
      return Promise.resolve({ ok: true, json: async () => [] });
    });
    await act(async () => {
      await result.current.loadPresets();
    });
    expect(result.current.presets).toEqual({});
  });

  it('savePreset is a no-op without userId', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.savePreset('mix');
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(result.current.presets['mix']).toBeUndefined();
  });

  it('savePreset POSTs the current status and stores it locally on success', async () => {
    const { result } = await renderLoaded('u1');
    act(() => {
      result.current.setBarVolume('rain.mp3', 0.7);
    });
    await act(async () => {
      await result.current.savePreset('mix');
    });
    const call = (globalThis.fetch as jest.Mock).mock.calls.find(
      (c) => String(c[0]) === '/save-preset'
    );
    expect(call).toBeDefined();
    expect(call[1].method).toBe('POST');
    const body = JSON.parse(call[1].body as string);
    expect(body.userId).toBe('u1');
    expect(body.presetName).toBe('mix');
    expect(body.presetData['rain.mp3']).toBe(0.7);
    expect(result.current.presets['mix']).toEqual(body.presetData);
    expect(notifications.show).not.toHaveBeenCalled();
  });

  it('savePreset notifies and keeps local state on failure', async () => {
    const { result } = await renderLoaded('u1');
    (globalThis.fetch as jest.Mock).mockImplementation((url: string) => {
      if (String(url).includes('/save-preset')) {
        return Promise.resolve({ ok: false, status: 500, text: async () => 'boom' });
      }
      return Promise.resolve({ ok: true, json: async () => [] });
    });
    await act(async () => {
      await result.current.savePreset('mix');
    });
    expect(handleError).toHaveBeenCalledWith(expect.any(Error), 'useAmbianceSounds.savePreset');
    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({ color: 'red', title: 'Save failed' })
    );
    expect(result.current.presets['mix']).toBeUndefined();
  });

  it('deletePreset is a no-op without userId', async () => {
    const { result } = await renderLoaded(null);
    await act(async () => {
      await result.current.deletePreset('mix');
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('deletePreset POSTs and removes the preset locally on success', async () => {
    const { result } = await renderLoaded('u1');
    await act(async () => {
      await result.current.loadPresets();
    });
    expect(result.current.presets['mix']).toBeDefined();

    await act(async () => {
      await result.current.deletePreset('mix');
    });
    const call = (globalThis.fetch as jest.Mock).mock.calls.find(
      (c) => String(c[0]) === '/delete-preset'
    );
    expect(JSON.parse(call[1].body as string)).toEqual({ userId: 'u1', presetName: 'mix' });
    expect(result.current.presets['mix']).toBeUndefined();
    expect(notifications.show).not.toHaveBeenCalled();
  });

  it('deletePreset notifies and keeps the preset on failure', async () => {
    const { result } = await renderLoaded('u1');
    await act(async () => {
      await result.current.loadPresets();
    });
    (globalThis.fetch as jest.Mock).mockImplementation((url: string) => {
      if (String(url).includes('/delete-preset')) {
        return Promise.resolve({ ok: false, status: 500, text: async () => 'boom' });
      }
      return Promise.resolve({ ok: true, json: async () => ({ presets: { mix: {} } }) });
    });
    await act(async () => {
      await result.current.deletePreset('mix');
    });
    expect(handleError).toHaveBeenCalledWith(expect.any(Error), 'useAmbianceSounds.deletePreset');
    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({ color: 'red', title: 'Delete failed' })
    );
    expect(result.current.presets['mix']).toBeDefined();
  });

  it('applyPreset applies an existing preset and ignores unknown names', async () => {
    const { result } = await renderLoaded('u1');
    await act(async () => {
      await result.current.loadPresets();
    });
    act(() => {
      result.current.applyPreset('mix');
    });
    expect(result.current.allBars.find((b) => b.sound.filename === 'rain.mp3')?.volume).toBe(0.5);

    const before = result.current.allBars;
    act(() => {
      result.current.applyPreset('does-not-exist');
    });
    expect(result.current.allBars).toBe(before);
  });
});

describe('useAmbianceSounds — context filter', () => {
  it('filters bars by context when context !== All', async () => {
    const { result } = await renderLoaded(null);
    expect(result.current.bars).toHaveLength(3); // context 'All'
    act(() => {
      result.current.setContext('tavern');
    });
    // only rain.mp3 has contexts ['tavern']; wind + null-filename bars filtered out (?? false)
    expect(result.current.bars.map((b) => b.sound.filename)).toEqual(['rain.mp3']);
    act(() => {
      result.current.setContext('All');
    });
    expect(result.current.bars).toHaveLength(3);
  });
});
