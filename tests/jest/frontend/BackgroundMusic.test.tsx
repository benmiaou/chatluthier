/**
 * BackgroundMusic component tests — REAL rendering of src/components/audio/BackgroundMusic.tsx.
 *
 * Mocks:
 * - ../../../src/hooks/useBackgroundMusic → controllable mock hook state + captured callbacks
 * - ../../../src/contexts/SocketContext  → useSocketContext with send spy + captured WS handler
 * - @mantine/hooks useMediaQuery         → flippable mobile/desktop flag
 * - ./CustomCombobox                      → native <select> (Combobox dropdowns don't open in jsdom)
 */

import '@testing-library/jest-dom';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import type { ReactElement } from 'react';
import type { Sound, BackgroundMusicCategory } from '../../../src/types/sound';
import type { WsMessage } from '../../../src/contexts/SocketContext';
import { SETTINGS } from '../../../src/constants/settings';
import { BackgroundMusic } from '../../../src/components/audio/BackgroundMusic';
import {
  BackgroundMusicProvider,
  useBackgroundMusicContext,
  useRequiredBackgroundMusicContext,
} from '../../../src/contexts/BackgroundMusicContext';

// ---------------------------------------------------------------------------
// Mock state (names must start with "mock" to be referenced in jest.mock factories)
// ---------------------------------------------------------------------------

const mockMediaState = { isMobile: false };

jest.mock('@mantine/hooks', () => {
  const actual = jest.requireActual('@mantine/hooks');
  return {
    ...actual,
    useMediaQuery: () => mockMediaState.isMobile,
  };
});

let mockSessionId: string | null = 'sess-1';
let mockWsHandler: ((msg: WsMessage) => void) | null = null;
const mockSend = jest.fn();

jest.mock('../../../src/contexts/SocketContext', () => ({
  useSocketContext: () => ({
    connected: true,
    sessionId: mockSessionId,
    statusMessage: '',
    participants: [],
    participantId: 'p1',
    subscribe: jest.fn(),
    disconnect: jest.fn(),
    send: mockSend,
    addMessageHandler: (handler: (msg: WsMessage) => void) => {
      mockWsHandler = handler;
      return jest.fn();
    },
    updatePseudo: jest.fn(),
  }),
}));

interface MockHookState {
  sounds: Sound[];
  currentSound: Sound | null;
  activeCategory: BackgroundMusicCategory | null;
  isPlaying: boolean;
  volume: number;
  progress: number;
  context: string;
  playCategory: jest.Mock<Promise<void>, [BackgroundMusicCategory]>;
  playSpecificSound: jest.Mock<Promise<void>, [Sound, (number | undefined)?]>;
  next: jest.Mock<void, []>;
  stop: jest.Mock<void, []>;
  pause: jest.Mock<void, []>;
  resume: jest.Mock<Promise<void>, []>;
  setVolume: jest.Mock<void, [number]>;
  seekTo: jest.Mock<void, [number]>;
  getCurrentTime: jest.Mock<number, []>;
  handleSetContext: jest.Mock<void, [string]>;
  setOnTrackEnded: jest.Mock<void, [(() => void) | undefined]>;
}

const mockHookState: MockHookState = {
  sounds: [],
  currentSound: null,
  activeCategory: null,
  isPlaying: false,
  volume: 0.5,
  progress: 0,
  context: 'All',
  playCategory: jest.fn(async (_c: BackgroundMusicCategory) => {}),
  playSpecificSound: jest.fn(async (_s: Sound, _t?: number) => {}),
  next: jest.fn(),
  stop: jest.fn(),
  pause: jest.fn(),
  resume: jest.fn(async () => {}),
  setVolume: jest.fn(),
  seekTo: jest.fn(),
  getCurrentTime: jest.fn(() => 12.5),
  handleSetContext: jest.fn(),
  setOnTrackEnded: jest.fn(),
};

let mockAutoplayBlockedCb: (() => void) | undefined;
let mockTrackEndedCb: (() => void) | undefined;

const mockUseBackgroundMusic = jest.fn(
  (
    _userId: string | null,
    onAutoplayBlocked?: () => void,
    onTrackEnded?: () => void,
    _sessionId?: string | null
  ): MockHookState => {
    mockAutoplayBlockedCb = onAutoplayBlocked;
    mockTrackEndedCb = onTrackEnded;
    return mockHookState;
  }
);

jest.mock('../../../src/hooks/useBackgroundMusic', () => ({
  useBackgroundMusic: (
    userId: string | null,
    onAutoplayBlocked?: () => void,
    onTrackEnded?: () => void,
    sessionId?: string | null
  ) => mockUseBackgroundMusic(userId, onAutoplayBlocked, onTrackEnded, sessionId),
}));

jest.mock('../../../src/components/audio/CustomCombobox', () => ({
  CustomCombobox: ({
    value,
    onChange,
    data,
    placeholder,
  }: {
    value: string;
    onChange: (v: string) => void;
    data: string[];
    placeholder?: string;
  }) => (
    <select
      aria-label={placeholder ?? 'Context'}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {data.map((d) => (
        <option key={d} value={d}>
          {d}
        </option>
      ))}
    </select>
  ),
}));

// ---------------------------------------------------------------------------
// Fixtures & helpers
// ---------------------------------------------------------------------------

const calmNature: Sound = {
  id: '1',
  name: 'Calm Nature',
  filename: 'calm-nature.mp3',
  category: 'background',
  contexts: [['calm', 'nature']],
  credit:
    'Music by <b>Composer</b> <a href="https://example.com">site</a><script>alert(1)</script>',
};
const dynamicCity: Sound = {
  id: '2',
  name: 'Dynamic City',
  filename: 'dynamic-city.mp3',
  category: 'background',
  contexts: [['dynamic', 'city']],
};
const intenseBattle = {
  id: '3',
  filename: 'intense-battle.mp3',
  category: 'background',
  contexts: [['intense', 'battle']],
} as unknown as Sound; // no name → filename fallback
const plainSound: Sound = { id: '4', name: 'Plain', filename: 'plain.mp3', category: 'background' };
const allSounds = [calmNature, dynamicCity, intenseBattle, plainSound];

function setHook(partial: Partial<MockHookState>): void {
  Object.assign(mockHookState, partial);
}

interface RenderResult {
  container: HTMLElement;
  rerenderUi: () => void;
}

function renderBg(
  props: { userId?: string | null; isAdmin?: boolean; variant?: 'full' | 'compact' } = {}
): RenderResult {
  const makeUi = (): ReactElement => (
    <MantineProvider>
      <BackgroundMusic {...props} />
    </MantineProvider>
  );
  const utils = render(makeUi());
  // fresh element each time — React bails out when rerendered with the identical element object
  return { container: utils.container, rerenderUi: () => utils.rerender(makeUi()) };
}

function iconButton(container: HTMLElement, iconClass: string): HTMLButtonElement {
  const icon = container.querySelector(`.tabler-icon-${iconClass}`);
  if (!icon) {
    throw new Error(`icon .tabler-icon-${iconClass} not found`);
  }
  return icon.closest('button') as HTMLButtonElement;
}

function sendWs(msg: WsMessage): void {
  if (!mockWsHandler) {
    throw new Error('WS handler was not captured');
  }
  act(() => {
    mockWsHandler?.(msg);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockMediaState.isMobile = false;
  mockSessionId = 'sess-1';
  mockWsHandler = null;
  mockAutoplayBlockedCb = undefined;
  mockTrackEndedCb = undefined;
  setHook({
    sounds: [],
    currentSound: null,
    activeCategory: null,
    isPlaying: false,
    volume: 0.5,
    progress: 0,
    context: 'All',
  });
  mockHookState.playCategory.mockResolvedValue(undefined);
  mockHookState.playSpecificSound.mockResolvedValue(undefined);
  mockHookState.getCurrentTime.mockReturnValue(12.5);
});

// ---------------------------------------------------------------------------
// Rendering & layout
// ---------------------------------------------------------------------------

describe('rendering & layout', () => {
  it('renders the empty state on desktop: no track, zero counts, disabled controls, desktop height, no WS traffic without session', () => {
    mockSessionId = null;
    const { container } = renderBg();

    expect(screen.getByText('No track playing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play Calm (0)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play Dynamic (0)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play Intense (0)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play All (0)' })).toBeInTheDocument();

    // context combobox has only the "All" option when there are no sounds
    const contextSelect = screen.getByLabelText('Context') as HTMLSelectElement;
    expect(Array.from(contextSelect.options).map((o) => o.value)).toEqual(['All']);

    // all three transport buttons are disabled with no current sound / not playing
    expect(iconButton(container, 'player-play')).toBeDisabled();
    expect(iconButton(container, 'player-stop')).toBeDisabled();
    expect(iconButton(container, 'player-skip-forward')).toBeDisabled();

    // desktop height from SETTINGS (first div — MantineProvider injects a <style> tag first).
    // The `h` system prop renders as a calc(rem) height; min/max heights stay in px.
    const box = Array.from(container.children).find((el) => el.tagName === 'DIV') as HTMLElement;
    expect(box.style.minHeight).toBe(`${SETTINGS.BACKGROUND_MUSIC_HEIGHT}px`);
    expect(box.style.maxHeight).toBe(`${SETTINGS.BACKGROUND_MUSIC_HEIGHT}px`);
    expect(box.style.height).toBe(
      `calc(${SETTINGS.BACKGROUND_MUSIC_HEIGHT / 16}rem * var(--mantine-scale))`
    );

    // no session → no getLeaderStatus on mount
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('uses the mobile height when the media query matches', () => {
    mockMediaState.isMobile = true;
    const { container } = renderBg();
    const box = Array.from(container.children).find((el) => el.tagName === 'DIV') as HTMLElement;
    expect(box.style.minHeight).toBe(`${SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE}px`);
    expect(box.style.maxHeight).toBe(`${SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE}px`);
    expect(box.style.height).toBe(
      `calc(${SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE / 16}rem * var(--mantine-scale))`
    );
  });

  it('renders category counts per context filter and the scene options from bgScenes', () => {
    setHook({ sounds: allSounds });
    renderBg();

    expect(screen.getByRole('button', { name: 'Play Calm (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play Dynamic (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play Intense (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play All (4)' })).toBeInTheDocument();

    const contextSelect = screen.getByLabelText('Context') as HTMLSelectElement;
    expect(Array.from(contextSelect.options).map((o) => o.value)).toEqual([
      'All',
      'nature',
      'city',
      'battle',
    ]);
  });

  it('changing the context filter updates counts and calls handleSetContext', () => {
    setHook({ sounds: allSounds });
    renderBg();

    fireEvent.change(screen.getByLabelText('Context'), { target: { value: 'nature' } });

    expect(mockHookState.handleSetContext).toHaveBeenCalledWith('nature');
    expect(screen.getByRole('button', { name: 'Play Calm (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play Dynamic (0)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play Intense (0)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play All (1)' })).toBeInTheDocument();
  });

  it('marks the active category button as filled and the others as light', () => {
    setHook({ sounds: allSounds, activeCategory: 'calm' });
    renderBg();
    expect(screen.getByRole('button', { name: 'Play Calm (1)' }).dataset.variant).toBe('filled');
    expect(screen.getByRole('button', { name: 'Play Dynamic (1)' }).dataset.variant).toBe('light');
  });

  it('shows the current track name and a sanitized credit (script stripped, link hardened)', () => {
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: true });
    const { container } = renderBg();

    expect(container.querySelector('.background-music-track-title')?.textContent).toBe(
      'Calm Nature'
    );
    expect(container.innerHTML).toContain('<b>Composer</b>');
    expect(container.innerHTML).toContain('href="https://example.com"');
    expect(container.innerHTML).toContain('rel="noopener noreferrer"');
    expect(container.innerHTML).toContain('target="_blank"');
    expect(container.innerHTML).not.toContain('alert(1)');
    expect(container.innerHTML).not.toContain('<script');
  });

  it('falls back to the filename when name is missing and hides the credit line when absent', () => {
    setHook({ sounds: allSounds, currentSound: intenseBattle });
    const { container } = renderBg();
    expect(container.querySelector('.background-music-track-title')?.textContent).toBe(
      'intense-battle.mp3'
    );
    expect(container.innerHTML).not.toContain('Composer');
  });

  it('toggles the equalizer playing class with isPlaying && currentSound', () => {
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: true });
    const { container, rerenderUi } = renderBg();
    expect(container.querySelector('.background-music-equalizer-playing')).not.toBeNull();

    setHook({ isPlaying: false });
    rerenderUi();
    expect(container.querySelector('.background-music-equalizer-playing')).toBeNull();
    expect(container.querySelector('.background-music-equalizer')).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Transport controls
// ---------------------------------------------------------------------------

describe('transport controls', () => {
  it('category click in a session sends setLeader + setPlaylist, plays the category, and broadcasts backgroundMusicChange once userInteracted flips', async () => {
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: true });
    renderBg({ userId: 'user-1' });

    fireEvent.click(screen.getByRole('button', { name: 'Play Calm (1)' }));
    // second click exercises the userInteracted-already-true branch
    fireEvent.click(screen.getByRole('button', { name: 'Play Calm (1)' }));

    await waitFor(() => expect(mockHookState.playCategory).toHaveBeenCalledWith('calm'));
    expect(mockHookState.playCategory).toHaveBeenCalledTimes(2);
    expect(mockSend).toHaveBeenCalledWith({ type: 'setLeader', id: 'sess-1' });
    expect(mockSend).toHaveBeenCalledWith({
      type: 'setPlaylist',
      id: 'sess-1',
      content: { playlist: ['calm-nature.mp3'], currentTrackIndex: 0 },
    });
    // currentSound + sessionId + userInteracted → broadcast
    expect(mockSend).toHaveBeenCalledWith({
      type: 'backgroundMusicChange',
      id: 'sess-1',
      content: {
        filename: 'calm-nature.mp3',
        credit: calmNature.credit,
        timestamp: expect.any(Number),
        currentTime: 12.5,
      },
    });
  });

  it('category click without a session sends nothing but still plays; leaderChange without session sends nothing', async () => {
    mockSessionId = null;
    setHook({ sounds: allSounds });
    renderBg();

    fireEvent.click(screen.getByRole('button', { name: 'Play Dynamic (1)' }));

    await waitFor(() => expect(mockHookState.playCategory).toHaveBeenCalledWith('dynamic'));
    expect(mockSend).not.toHaveBeenCalled();

    // checkLeaderStatus with no session → no getLeaderStatus
    sendWs({ type: 'leaderChange', content: { leaderId: 'x' } });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('play/pause button toggles: resumes the current sound and claims leadership, pauses while playing', () => {
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: false });
    const { container, rerenderUi } = renderBg();

    const playBtn = iconButton(container, 'player-play');
    expect(playBtn).toBeEnabled();
    fireEvent.click(playBtn);
    expect(mockHookState.resume).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith({ type: 'setLeader', id: 'sess-1' });

    // While playing the icon switches to pause and clicking pauses playback
    setHook({ isPlaying: true });
    rerenderUi();
    const pauseBtn = iconButton(container, 'player-pause');
    expect(pauseBtn).toBeEnabled();
    fireEvent.click(pauseBtn);
    expect(mockHookState.pause).toHaveBeenCalledTimes(1);
  });

  it('stop button stops playback and broadcasts backgroundMusicStop in a session (no broadcast without session)', () => {
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: true });
    const { container } = renderBg();
    fireEvent.click(iconButton(container, 'player-stop'));
    fireEvent.click(iconButton(container, 'player-stop')); // userInteracted already true
    expect(mockHookState.stop).toHaveBeenCalledTimes(2);
    expect(mockSend).toHaveBeenCalledWith({ type: 'backgroundMusicStop', id: 'sess-1' });
  });

  it('stop button without session calls stop but sends nothing', () => {
    mockSessionId = null;
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: true });
    const { container } = renderBg();
    fireEvent.click(iconButton(container, 'player-stop'));
    expect(mockHookState.stop).toHaveBeenCalledTimes(1);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('next button calls next()', () => {
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: true });
    const { container } = renderBg();
    fireEvent.click(iconButton(container, 'player-skip-forward'));
    fireEvent.click(iconButton(container, 'player-skip-forward')); // userInteracted already true
    expect(mockHookState.next).toHaveBeenCalledTimes(2);
  });

  it('volume slider keyboard interaction calls setVolume', () => {
    setHook({ volume: 0.5 });
    const { container } = renderBg();
    const thumb = container.querySelector('[role="slider"]') as HTMLElement;
    expect(thumb).not.toBeNull();
    fireEvent.keyDown(thumb, { key: 'ArrowRight' });
    fireEvent.keyDown(thumb, { key: 'ArrowRight' }); // userInteracted already true
    expect(mockHookState.setVolume).toHaveBeenCalledTimes(2);
    expect(mockHookState.setVolume.mock.calls[0][0]).toBeCloseTo(0.51, 5);
  });

  it('clicking the progress bar seeks to the clicked percentage', () => {
    setHook({ progress: 42 });
    const { container } = renderBg();

    // progress bar shows the hook progress
    expect(
      container
        .querySelector('.background-music-progress-wrap [aria-valuenow]')
        ?.getAttribute('aria-valuenow')
    ).toBe('42');

    const wrap = container.querySelector('.background-music-progress-wrap') as HTMLElement;
    wrap.getBoundingClientRect = () =>
      ({
        left: 10,
        width: 200,
        top: 0,
        right: 210,
        bottom: 10,
        height: 10,
        x: 10,
        y: 0,
      }) as DOMRect;
    fireEvent.click(wrap, { clientX: 110 }); // (110 - 10) / 200 * 100 = 50
    fireEvent.click(wrap, { clientX: 110 }); // userInteracted already true
    expect(mockHookState.seekTo).toHaveBeenCalledWith(50);
    expect(mockHookState.seekTo).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// WebSocket message routing
// ---------------------------------------------------------------------------

describe('websocket message routing', () => {
  it('requests leader status on mount when in a session', () => {
    renderBg();
    expect(mockSend).toHaveBeenCalledWith({ type: 'getLeaderStatus', id: 'sess-1' });
  });

  it('ignores messages without content (except backgroundMusicStop) and unknown types with content', () => {
    setHook({ sounds: allSounds });
    renderBg();
    mockSend.mockClear();

    sendWs({ type: 'message' }); // no content → early return
    sendWs({ type: 'playSoundboardSound', content: { foo: 1 } }); // no registered handler
    expect(mockHookState.stop).not.toHaveBeenCalled();
    expect(mockHookState.playSpecificSound).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('backgroundMusicStop (content-less) stops playback', () => {
    setHook({ sounds: allSounds, isPlaying: true });
    renderBg();
    sendWs({ type: 'backgroundMusicStop' });
    expect(mockHookState.stop).toHaveBeenCalledTimes(1);
  });

  it('backgroundMusicChange with trackKey + isAutoPlay plays the matching sound with adjusted start time (0 without timestamp)', () => {
    setHook({ sounds: allSounds });
    renderBg();
    sendWs({
      type: 'backgroundMusicChange',
      content: { trackKey: 'calm-nature.mp3', isAutoPlay: true },
    });
    expect(mockHookState.playSpecificSound).toHaveBeenCalledWith(calmNature, 0);

    // unknown trackKey → nothing
    mockHookState.playSpecificSound.mockClear();
    sendWs({
      type: 'backgroundMusicChange',
      content: { trackKey: 'nope.mp3', isAutoPlay: true },
    });
    expect(mockHookState.playSpecificSound).not.toHaveBeenCalled();
  });

  it('backgroundMusicChange with a new filename plays it with network-delay-adjusted start time', () => {
    setHook({ sounds: allSounds, currentSound: calmNature });
    renderBg();
    const timestamp = Date.now() - 2000;
    sendWs({
      type: 'backgroundMusicChange',
      content: { filename: 'dynamic-city.mp3', timestamp, currentTime: 5 },
    });
    expect(mockHookState.playSpecificSound).toHaveBeenCalledTimes(1);
    const [sound, start] = mockHookState.playSpecificSound.mock.calls[0];
    expect(sound).toBe(dynamicCity);
    expect(start).toBeGreaterThan(5); // 5 + ~2s of network delay
    expect(start).toBeLessThan(10);

    // timestamp present but currentTime undefined → adjusted start = 0
    mockHookState.playSpecificSound.mockClear();
    sendWs({
      type: 'backgroundMusicChange',
      content: { filename: 'dynamic-city.mp3', timestamp: 123 },
    });
    expect(mockHookState.playSpecificSound).toHaveBeenCalledWith(dynamicCity, 0);
  });

  it('backgroundMusicChange ignores the track already playing, unknown filenames, and content without filename/trackKey', () => {
    setHook({ sounds: allSounds, currentSound: calmNature });
    renderBg();
    sendWs({
      type: 'backgroundMusicChange',
      content: { filename: 'calm-nature.mp3', currentTime: 1 },
    });
    sendWs({ type: 'backgroundMusicChange', content: { filename: 'ghost.mp3' } });
    sendWs({ type: 'backgroundMusicChange', content: {} }); // no filename, no trackKey
    expect(mockHookState.playSpecificSound).not.toHaveBeenCalled();
  });

  it('swallows playSpecificSound rejections from WS-driven playback (catch callbacks)', async () => {
    setHook({ sounds: allSounds, currentSound: calmNature });
    renderBg();

    // trackKey + isAutoPlay path
    mockHookState.playSpecificSound.mockRejectedValueOnce(new Error('autoplay denied'));
    await act(async () => {
      mockWsHandler?.({
        type: 'backgroundMusicChange',
        content: { trackKey: 'calm-nature.mp3', isAutoPlay: true },
      });
    });
    // filename path
    mockHookState.playSpecificSound.mockRejectedValueOnce(new Error('autoplay denied'));
    await act(async () => {
      mockWsHandler?.({
        type: 'backgroundMusicChange',
        content: { filename: 'dynamic-city.mp3' },
      });
    });
    // statusResponse path
    mockHookState.playSpecificSound.mockRejectedValueOnce(new Error('autoplay denied'));
    await act(async () => {
      mockWsHandler?.({
        type: 'statusResponse',
        content: {
          statusType: 'backgroundMusic',
          statusData: { isPlaying: true, filename: 'intense-battle.mp3' },
        },
      });
    });
    expect(mockHookState.playSpecificSound).toHaveBeenCalledTimes(3);
  });

  it('statusRequest (statusType) answers with a statusResponse carrying current playback state', () => {
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: true });
    renderBg();
    mockSend.mockClear();

    sendWs({ type: 'statusRequest', content: { statusType: 'backgroundMusic' } });
    expect(mockSend).toHaveBeenCalledWith({
      type: 'statusResponse',
      id: 'sess-1',
      content: {
        statusType: 'backgroundMusic',
        statusData: {
          filename: 'calm-nature.mp3',
          credit: calmNature.credit,
          isPlaying: true,
          timestamp: expect.any(Number),
          currentTime: 12.5,
        },
      },
    });
  });

  it('statusRequest with a different statusType, requestStatus with type=backgroundMusic, and empty credit fallback', () => {
    setHook({ sounds: allSounds, currentSound: dynamicCity, isPlaying: false });
    renderBg();
    mockSend.mockClear();

    sendWs({ type: 'statusRequest', content: { statusType: 'ambiance' } });
    expect(mockSend).not.toHaveBeenCalled();

    sendWs({ type: 'requestStatus', content: { type: 'backgroundMusic' } });
    expect(mockSend).toHaveBeenCalledWith({
      type: 'statusResponse',
      id: 'sess-1',
      content: {
        statusType: 'backgroundMusic',
        statusData: {
          filename: 'dynamic-city.mp3',
          credit: '', // dynamicCity has no credit → ''
          isPlaying: false,
          timestamp: expect.any(Number),
          currentTime: 12.5,
        },
      },
    });

    mockSend.mockClear();
    sendWs({ type: 'requestStatus', content: { type: 'ambiance' } });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('statusRequest is ignored when nothing is playing', () => {
    setHook({ sounds: allSounds, currentSound: null });
    renderBg();
    mockSend.mockClear();
    sendWs({ type: 'statusRequest', content: { statusType: 'backgroundMusic' } });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('statusResponse syncs playback: plays new track when playing, stops when not, ignores other status types', () => {
    setHook({ sounds: allSounds, currentSound: calmNature });
    renderBg();

    // isPlaying + new filename → play with adjusted time
    const timestamp = Date.now() - 1000;
    sendWs({
      type: 'statusResponse',
      content: {
        statusType: 'backgroundMusic',
        statusData: { isPlaying: true, filename: 'dynamic-city.mp3', timestamp, currentTime: 3 },
      },
    });
    expect(mockHookState.playSpecificSound).toHaveBeenCalledTimes(1);
    expect(mockHookState.playSpecificSound.mock.calls[0][0]).toBe(dynamicCity);
    expect(mockHookState.playSpecificSound.mock.calls[0][1]).toBeGreaterThan(3);

    // already playing that track → no duplicate play
    sendWs({
      type: 'statusResponse',
      content: {
        statusType: 'backgroundMusic',
        statusData: { isPlaying: true, filename: 'calm-nature.mp3', currentTime: 1 },
      },
    });
    expect(mockHookState.playSpecificSound).toHaveBeenCalledTimes(1);

    // unknown filename → nothing
    sendWs({
      type: 'statusResponse',
      content: {
        statusType: 'backgroundMusic',
        statusData: { isPlaying: true, filename: 'ghost.mp3' },
      },
    });
    expect(mockHookState.playSpecificSound).toHaveBeenCalledTimes(1);

    // isPlaying but no filename → nothing
    sendWs({
      type: 'statusResponse',
      content: { statusType: 'backgroundMusic', statusData: { isPlaying: true } },
    });
    expect(mockHookState.playSpecificSound).toHaveBeenCalledTimes(1);

    // other statusType → ignored entirely
    sendWs({
      type: 'statusResponse',
      content: { statusType: 'ambiance', statusData: { isPlaying: false } },
    });
    expect(mockHookState.stop).not.toHaveBeenCalled();

    // isPlaying false → stop
    sendWs({
      type: 'statusResponse',
      content: { statusType: 'backgroundMusic', statusData: { isPlaying: false } },
    });
    expect(mockHookState.stop).toHaveBeenCalledTimes(1);
  });

  it('leaderChange re-checks leader status; leaderStatus updates leadership and the track-ended callback', () => {
    setHook({ sounds: allSounds });
    renderBg();
    mockSend.mockClear();

    // not leader yet → track-ended callback is undefined
    expect(mockHookState.setOnTrackEnded).toHaveBeenLastCalledWith(undefined);
    act(() => {
      mockTrackEndedCb?.();
    });
    expect(mockSend).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'trackEnded' }));

    sendWs({ type: 'leaderChange', content: { leaderId: 'other' } });
    expect(mockSend).toHaveBeenCalledWith({ type: 'getLeaderStatus', id: 'sess-1' });

    sendWs({ type: 'leaderStatus', content: { isLeader: true, leaderId: 'p1' } });
    expect(mockHookState.setOnTrackEnded).toHaveBeenLastCalledWith(expect.any(Function));

    // now the track-ended callback notifies the server
    act(() => {
      mockTrackEndedCb?.();
    });
    expect(mockSend).toHaveBeenCalledWith({ type: 'trackEnded', id: 'sess-1' });

    // losing leadership resets the callback to undefined
    sendWs({ type: 'leaderStatus', content: { isLeader: false } });
    expect(mockHookState.setOnTrackEnded).toHaveBeenLastCalledWith(undefined);
  });
});

// ---------------------------------------------------------------------------
// Autoplay-blocked modal
// ---------------------------------------------------------------------------

describe('autoplay-blocked modal', () => {
  it('opens when the hook reports autoplay blocked, can be dismissed with Not Now, and Allow Audio plays the current sound', async () => {
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: false });
    const { container } = renderBg();

    expect(screen.queryByText('Playback Permission Required')).not.toBeInTheDocument();

    // first call opens the modal
    act(() => {
      mockAutoplayBlockedCb?.();
    });
    expect(await screen.findByText('Playback Permission Required')).toBeInTheDocument();

    // second call while autoplayBlocked is true → guard branch, modal stays open
    act(() => {
      mockAutoplayBlockedCb?.();
    });
    expect(screen.getByText('Playback Permission Required')).toBeInTheDocument();

    // Not Now closes and resets the block flag
    fireEvent.click(screen.getByRole('button', { name: 'Not Now' }));
    await waitFor(() =>
      expect(screen.queryByText('Playback Permission Required')).not.toBeInTheDocument()
    );

    // flag was reset → the callback opens the modal again
    act(() => {
      mockAutoplayBlockedCb?.();
    });
    expect(await screen.findByText('Playback Permission Required')).toBeInTheDocument();

    // Allow Audio plays the current sound and claims leadership
    mockSend.mockClear();
    mockHookState.playSpecificSound.mockRejectedValueOnce(new Error('still blocked'));
    fireEvent.click(screen.getByRole('button', { name: 'Allow Audio' }));
    expect(mockHookState.playSpecificSound).toHaveBeenCalledWith(calmNature);
    expect(mockSend).toHaveBeenCalledWith({ type: 'setLeader', id: 'sess-1' });
    expect(container).toBeTruthy();
    // let the .catch(() => {}) rejection handler run
    await act(async () => {});
  });

  it('Allow Audio skips the interaction setup when the user already interacted', async () => {
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: false });
    renderBg();

    // First allow: sets userInteracted
    act(() => {
      mockAutoplayBlockedCb?.();
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Allow Audio' }));

    // Close and reopen the modal, then allow again with userInteracted already true
    fireEvent.click(screen.getByRole('button', { name: 'Not Now' }));
    await waitFor(() =>
      expect(screen.queryByText('Playback Permission Required')).not.toBeInTheDocument()
    );
    act(() => {
      mockAutoplayBlockedCb?.();
    });
    mockHookState.playSpecificSound.mockClear();
    fireEvent.click(await screen.findByRole('button', { name: 'Allow Audio' }));
    expect(mockHookState.playSpecificSound).toHaveBeenCalledWith(calmNature);
  });

  it('Allow Audio with no current sound does not play or claim leadership (currentSound guard)', async () => {
    setHook({ sounds: allSounds, currentSound: null, isPlaying: false });
    renderBg();

    act(() => {
      mockAutoplayBlockedCb?.();
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Allow Audio' }));
    expect(mockHookState.playSpecificSound).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'setLeader' }));
  });
});

// ---------------------------------------------------------------------------
// Hook wiring
// ---------------------------------------------------------------------------

describe('hook wiring', () => {
  it('passes userId, callbacks and sessionId to useBackgroundMusic', () => {
    renderBg({ userId: 'user-42' });
    expect(mockUseBackgroundMusic).toHaveBeenCalledWith(
      'user-42',
      expect.any(Function),
      expect.any(Function),
      'sess-1'
    );
  });

  it('defaults userId to null', () => {
    renderBg();
    expect(mockUseBackgroundMusic).toHaveBeenCalledWith(
      null,
      expect.any(Function),
      expect.any(Function),
      'sess-1'
    );
  });
});

describe('compact mobile bar (3 lines)', () => {
  beforeEach(() => {
    mockMediaState.isMobile = true;
  });

  it('renders track + credit, transport controls, and categories without counts', () => {
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: false });
    const { container } = renderBg({ variant: 'compact' });

    // Bar uses the dedicated 3-line height
    const box = container.querySelector('div') as HTMLElement;
    expect(box.style.minHeight).toBe(`${SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE_BAR}px`);

    // Line 1: track name and sanitized credit
    expect(screen.getByText('Calm Nature')).toBeInTheDocument();
    expect(container.textContent).toContain('Music by');
    expect(container.textContent).not.toContain('alert(1)');

    // Line 2: transport controls
    expect(iconButton(container, 'player-play')).toBeInTheDocument();
    expect(iconButton(container, 'player-stop')).toBeInTheDocument();
    expect(iconButton(container, 'player-skip-forward')).toBeInTheDocument();

    // Line 3: categories WITHOUT counts on mobile, plus the context selector
    expect(screen.getByRole('button', { name: 'Calm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dynamic' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Play Calm/ })).toBeNull();
    expect(screen.getByLabelText('Context')).toBeInTheDocument();
  });

  it('shows the pause icon while playing and toggles playback', () => {
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: false });
    const { container, rerenderUi } = renderBg({ variant: 'compact' });

    fireEvent.click(iconButton(container, 'player-play'));
    expect(mockHookState.resume).toHaveBeenCalledTimes(1);

    setHook({ isPlaying: true });
    rerenderUi();
    fireEvent.click(iconButton(container, 'player-pause'));
    expect(mockHookState.pause).toHaveBeenCalledTimes(1);
  });

  it('disables the play button when no track is selected and nothing is playing', () => {
    setHook({ sounds: allSounds, currentSound: null, isPlaying: false });
    const { container } = renderBg({ variant: 'compact' });
    expect(iconButton(container, 'player-play')).toBeDisabled();
    expect(screen.getByText('No track')).toBeInTheDocument();
  });

  it('plays a category from the compact bar', async () => {
    setHook({ sounds: allSounds, currentSound: null, isPlaying: false });
    renderBg({ variant: 'compact' });

    fireEvent.click(screen.getByRole('button', { name: 'Dynamic' }));
    await waitFor(() => expect(mockHookState.playCategory).toHaveBeenCalledWith('dynamic'));
  });
});

describe('provider and context wiring', () => {
  it('useRequiredBackgroundMusicContext throws outside a provider', () => {
    function Bare() {
      useRequiredBackgroundMusicContext();
      return null;
    }
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() =>
        render(
          <MantineProvider>
            <Bare />
          </MantineProvider>
        )
      ).toThrow('BackgroundMusic views must be mounted inside a BackgroundMusicProvider');
    } finally {
      spy.mockRestore();
    }
  });

  it('BackgroundMusic uses the surrounding provider when one is mounted', () => {
    setHook({ sounds: allSounds, currentSound: calmNature, isPlaying: false });
    render(
      <MantineProvider>
        <BackgroundMusicProvider userId="user-42">
          <BackgroundMusic variant="full" />
        </BackgroundMusicProvider>
      </MantineProvider>
    );
    expect(screen.getByText('Calm Nature')).toBeInTheDocument();
  });

  it('provider defaults userId to null when the prop is omitted', () => {
    render(
      <MantineProvider>
        <BackgroundMusicProvider>
          <BackgroundMusic variant="full" />
        </BackgroundMusicProvider>
      </MantineProvider>
    );
    expect(mockUseBackgroundMusic).toHaveBeenCalledWith(
      null,
      expect.any(Function),
      expect.any(Function),
      'sess-1'
    );
  });

  it('togglePlay does nothing when no track is selected', () => {
    setHook({ sounds: allSounds, currentSound: null, isPlaying: false });
    let toggle: (() => void) | undefined;
    function Probe() {
      const ctx = useBackgroundMusicContext();
      toggle = ctx?.handleTogglePlay;
      return null;
    }
    render(
      <MantineProvider>
        <BackgroundMusicProvider userId="user-42">
          <Probe />
        </BackgroundMusicProvider>
      </MantineProvider>
    );
    act(() => toggle?.());
    expect(mockHookState.resume).not.toHaveBeenCalled();
    expect(mockHookState.pause).not.toHaveBeenCalled();
  });
});
