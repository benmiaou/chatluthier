/**
 * AmbianceSounds tests — renders the REAL component with the data hooks, socket
 * context, sound-order hook, CustomCombobox, DraggableSoundBar, react-dnd and
 * reportCredit mocked. Drives it via the captured WS message handler
 * (ambianceStatusUpdate / statusRequest / statusResponse), the bar onChange prop,
 * Reset / preset save / preset load, the context filter, badges and empty state.
 */
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MantineProvider } from '@mantine/core';
import type { AmbianceBar } from '../../../src/hooks/useAmbianceSounds';
import type { Sound } from '../../../src/types/sound';

// ─── Mocked hook state (names must start with "mock") ────────────────────────

const mockRain: Sound = {
  id: '1',
  name: 'Rain',
  filename: 'rain.mp3',
  category: 'ambiance',
  credit: 'Rain by Artist',
  contexts: ['Tavern', 'Forest'],
};
const mockWind: Sound = {
  id: '2',
  name: 'Wind',
  filename: 'wind.mp3',
  category: 'ambiance',
  contexts: ['Forest'],
};
const mockNight: Sound = {
  id: '3',
  name: 'Night',
  filename: 'night.mp3',
  category: 'ambiance',
  credit: 'Night credit',
  contexts: [],
};

function makeBar(sound: Sound, volume = 0): AmbianceBar {
  return {
    sound,
    volume,
    audio: {
      volume,
      paused: true,
      play: jest.fn(),
      pause: jest.fn(),
    } as unknown as HTMLAudioElement,
  };
}

const mockAmbiance = {
  bars: [] as AmbianceBar[],
  allBars: [] as AmbianceBar[],
  presets: {} as Record<string, Record<string, number>>,
  context: 'All',
  setContext: jest.fn(),
  loadSounds: jest.fn(),
  setBarVolume: jest.fn(),
  reset: jest.fn(),
  getStatus: jest.fn((): Record<string, number> => ({ 'rain.mp3': 0.3 })),
  applyStatus: jest.fn(),
  loadPresets: jest.fn().mockResolvedValue(undefined),
  savePreset: jest.fn().mockResolvedValue(undefined),
  deletePreset: jest.fn(),
  applyPreset: jest.fn(),
};

jest.mock('../../../src/hooks/useAmbianceSounds', () => ({
  useAmbianceSounds: () => mockAmbiance,
}));

const mockMoveItem = jest.fn();
const mockHandleDragEnd = jest.fn();
const mockSoundOrderCalls: any[] = [];
jest.mock('../../../src/hooks/useSoundOrder', () => ({
  useSoundOrder: (opts: any) => {
    mockSoundOrderCalls.push(opts);
    return {
      soundOrder: opts.items.map((i: any) => i.sound?.filename ?? i.filename),
      orderedItems: opts.items,
      moveItem: mockMoveItem,
      handleDragEnd: mockHandleDragEnd,
      loadSoundOrder: jest.fn(),
      saveSoundOrder: jest.fn(),
    };
  },
}));

const mockSend = jest.fn();
const mockAddMessageHandler = jest.fn();
const mockSocket = {
  send: mockSend,
  addMessageHandler: mockAddMessageHandler,
  sessionId: 'sess-1' as string | null,
};
jest.mock('../../../src/contexts/SocketContext', () => ({
  useSocketContext: () => mockSocket,
}));

const mockReportCredit = jest.fn();
jest.mock('../../../src/utils/creditFeed', () => ({
  reportCredit: (...args: unknown[]) => mockReportCredit(...args),
  clearCreditToasts: jest.fn(),
}));

// Combobox dropdowns do not open in jsdom — replace with a native select that can
// also emit null (to cover the `v ?? 'All'` / null-guard branches).
jest.mock('../../../src/components/audio/CustomCombobox', () => ({
  CustomCombobox: ({ value, onChange, data, placeholder }: any) => (
    <select
      aria-label={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value === '__null__' ? null : e.target.value)}
    >
      <option value="__null__">(none)</option>
      {data.map((d: string) => (
        <option key={d} value={d}>
          {d}
        </option>
      ))}
    </select>
  ),
}));

// Lightweight stand-in for the draggable bar so we can drive onChange directly
jest.mock('../../../src/components/audio/DraggableSoundBar', () => ({
  DraggableSoundBar: ({ bar, onChange, showDragHandle }: any) => (
    <div data-testid={`bar-${bar.sound.filename}`} data-drag-handle={String(showDragHandle)}>
      <button type="button" onClick={() => onChange(bar.sound.filename ?? '', 0.6)}>
        change {bar.sound.name}
      </button>
    </div>
  ),
}));

jest.mock('react-dnd', () => ({
  useDrag: () => [{ isDragging: false }, jest.fn()],
  useDrop: () => [{}, jest.fn()],
  DndProvider: ({ children }: any) => children,
}));
jest.mock('react-dnd-html5-backend', () => ({ HTML5Backend: {} }));

import { AmbianceSounds } from '../../../src/components/audio/AmbianceSounds';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function renderAmbiance(userId: string | null = null) {
  return render(
    <MantineProvider>
      <AmbianceSounds userId={userId} />
    </MantineProvider>
  );
}

/** The WS handler captured from addMessageHandler. */
function wsHandler(): (msg: any) => void {
  expect(mockAddMessageHandler).toHaveBeenCalled();
  return mockAddMessageHandler.mock.calls.at(-1)[0];
}

function setBars(bars: AmbianceBar[]) {
  mockAmbiance.bars = bars;
  mockAmbiance.allBars = bars;
}

describe('AmbianceSounds', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSocket.sessionId = 'sess-1';
    mockAmbiance.context = 'All';
    mockAmbiance.presets = {};
    mockSoundOrderCalls.length = 0;
    mockAmbiance.getStatus.mockReturnValue({ 'rain.mp3': 0.3 });
    setBars([makeBar(mockRain, 0.3), makeBar(mockWind), makeBar(mockNight)]);
  });

  describe('rendering', () => {
    it('renders the title, count badge (plural) and one bar per sound', () => {
      renderAmbiance();
      expect(screen.getByText('Ambiance Sounds')).toBeInTheDocument();
      expect(screen.getByText('3 ambiance sounds')).toBeInTheDocument();
      expect(screen.getByTestId('bar-rain.mp3')).toBeInTheDocument();
      expect(screen.getByTestId('bar-wind.mp3')).toBeInTheDocument();
      expect(screen.getByTestId('bar-night.mp3')).toBeInTheDocument();
    });

    it('uses the singular badge text for exactly one sound', () => {
      setBars([makeBar(mockRain)]);
      renderAmbiance();
      expect(screen.getByText('1 ambiance sound')).toBeInTheDocument();
    });

    it('defaults userId to null when the prop is omitted', () => {
      render(
        <MantineProvider>
          <AmbianceSounds />
        </MantineProvider>
      );
      expect(screen.queryByText('Drag enabled')).not.toBeInTheDocument();
      expect(screen.queryByPlaceholderText('Preset name')).not.toBeInTheDocument();
    });

    it('shows the empty-state text when there are no bars', () => {
      setBars([]);
      renderAmbiance();
      expect(screen.getByText('Loading ambiance sounds…')).toBeInTheDocument();
      expect(screen.getByText('0 ambiance sounds')).toBeInTheDocument();
    });

    it('shows the "Drag enabled" badge only when a userId is present', () => {
      const { unmount } = renderAmbiance('user-1');
      expect(screen.getByText('Drag enabled')).toBeInTheDocument();
      expect(screen.getByTestId('bar-rain.mp3')).toHaveAttribute('data-drag-handle', 'true');
      unmount();

      renderAmbiance(null);
      expect(screen.queryByText('Drag enabled')).not.toBeInTheDocument();
      expect(screen.getByTestId('bar-rain.mp3')).toHaveAttribute('data-drag-handle', 'false');
    });

    it('shows the context filter only when more than one context exists', () => {
      renderAmbiance();
      // allBars have Tavern + Forest contexts -> ['All', 'Tavern', 'Forest']
      const select = screen.getByLabelText('Context') as HTMLSelectElement;
      expect(Array.from(select.options).map((o) => o.value)).toEqual([
        '__null__',
        'All',
        'Tavern',
        'Forest',
      ]);
      expect(select.value).toBe('All');
    });

    it('hides the context filter when only "All" is available', () => {
      setBars([makeBar({ ...mockNight, contexts: undefined })]); // no contexts at all
      renderAmbiance();
      expect(screen.queryByLabelText('Context')).not.toBeInTheDocument();
    });

    it('calls setContext with the chosen value, and with "All" when null is emitted', () => {
      renderAmbiance();
      const select = screen.getByLabelText('Context');
      fireEvent.change(select, { target: { value: 'Tavern' } });
      expect(mockAmbiance.setContext).toHaveBeenCalledWith('Tavern');
      fireEvent.change(select, { target: { value: '__null__' } });
      expect(mockAmbiance.setContext).toHaveBeenCalledWith('All');
    });
  });

  describe('useSoundOrder wiring', () => {
    it('passes soundType/context/getFilename to useSoundOrder and getFilename handles null filenames', () => {
      renderAmbiance('user-1');
      const opts = mockSoundOrderCalls.at(-1);
      expect(opts.soundType).toBe('ambianceSounds');
      expect(opts.userId).toBe('user-1');
      expect(opts.context).toBe('AmbianceSounds');
      expect(opts.getFilename(makeBar(mockRain))).toBe('rain.mp3');
      expect(opts.getFilename(makeBar({ ...mockRain, filename: null }))).toBe('');
    });
  });

  describe('volume changes and reset', () => {
    it('bar onChange updates the volume locally and broadcasts the full status', () => {
      renderAmbiance();
      fireEvent.click(screen.getByRole('button', { name: 'change Rain' }));
      expect(mockAmbiance.setBarVolume).toHaveBeenCalledWith('rain.mp3', 0.6);
      expect(mockSend).toHaveBeenCalledWith({
        type: 'ambianceStatusUpdate',
        id: 'sess-1',
        content: { ambianceStatus: { 'rain.mp3': 0.6 } },
      });
    });

    it('bar onChange skips the broadcast when there is no session', () => {
      mockSocket.sessionId = null;
      renderAmbiance();
      fireEvent.click(screen.getByRole('button', { name: 'change Rain' }));
      expect(mockAmbiance.setBarVolume).toHaveBeenCalledWith('rain.mp3', 0.6);
      expect(mockSend).not.toHaveBeenCalled();
    });

    it('Reset clears local volumes and broadcasts an empty status', () => {
      renderAmbiance();
      fireEvent.click(screen.getByRole('button', { name: /Reset/ }));
      expect(mockAmbiance.reset).toHaveBeenCalled();
      expect(mockSend).toHaveBeenCalledWith({
        type: 'ambianceStatusUpdate',
        id: 'sess-1',
        content: { ambianceStatus: {} },
      });
    });

    it('Reset skips the broadcast without a session', () => {
      mockSocket.sessionId = null;
      renderAmbiance();
      fireEvent.click(screen.getByRole('button', { name: /Reset/ }));
      expect(mockAmbiance.reset).toHaveBeenCalled();
      expect(mockSend).not.toHaveBeenCalled();
    });
  });

  describe('websocket message handling', () => {
    it('registers a message handler and unsubscribes on unmount', () => {
      const unsubscribe = jest.fn();
      mockAddMessageHandler.mockReturnValue(unsubscribe);
      const { unmount } = renderAmbiance();
      expect(mockAddMessageHandler).toHaveBeenCalledTimes(1);
      unmount();
      expect(unsubscribe).toHaveBeenCalled();
    });

    it('ambianceStatusUpdate applies the status and shows credit toasts for active credited sounds', () => {
      renderAmbiance();
      act(() => {
        wsHandler()({
          type: 'ambianceStatusUpdate',
          content: {
            ambianceStatus: {
              'rain.mp3': 0.9, // credit + active -> toast
              'wind.mp3': 0.5, // no credit -> no toast
              'night.mp3': 0, // credit but volume 0 -> no toast
              'ghost.mp3': 0.7, // not in bars -> no toast
            },
          },
        });
      });
      expect(mockAmbiance.applyStatus).toHaveBeenCalledWith({
        'rain.mp3': 0.9,
        'wind.mp3': 0.5,
        'night.mp3': 0,
        'ghost.mp3': 0.7,
      });
      expect(mockReportCredit).toHaveBeenCalledTimes(1);
      expect(mockReportCredit).toHaveBeenCalledWith('Rain', 'Rain by Artist');
    });

    it('statusRequest for ambiance answers with a statusResponse containing getStatus()', () => {
      renderAmbiance();
      act(() => {
        wsHandler()({ type: 'statusRequest', content: { statusType: 'ambiance' } });
      });
      expect(mockSend).toHaveBeenCalledWith({
        type: 'statusResponse',
        id: 'sess-1',
        content: { statusType: 'ambiance', statusData: { 'rain.mp3': 0.3 } },
      });
    });

    it('statusRequest for other types is ignored', () => {
      renderAmbiance();
      act(() => {
        wsHandler()({ type: 'statusRequest', content: { statusType: 'backgroundMusic' } });
      });
      expect(mockSend).not.toHaveBeenCalled();
    });

    it('statusResponse for ambiance applies the status and shows credits', () => {
      renderAmbiance();
      act(() => {
        wsHandler()({
          type: 'statusResponse',
          content: { statusType: 'ambiance', statusData: { 'night.mp3': 0.8 } },
        });
      });
      expect(mockAmbiance.applyStatus).toHaveBeenCalledWith({ 'night.mp3': 0.8 });
      expect(mockReportCredit).toHaveBeenCalledWith('Night', 'Night credit');
    });

    it('statusResponse for other types or with falsy statusData is ignored', () => {
      renderAmbiance();
      act(() => {
        wsHandler()({
          type: 'statusResponse',
          content: { statusType: 'backgroundMusic', statusData: { 'rain.mp3': 1 } },
        });
        wsHandler()({
          type: 'statusResponse',
          content: { statusType: 'ambiance', statusData: null },
        });
      });
      expect(mockAmbiance.applyStatus).not.toHaveBeenCalled();
      expect(mockReportCredit).not.toHaveBeenCalled();
    });

    it('ignores messages without content and unknown message types', () => {
      renderAmbiance();
      act(() => {
        wsHandler()({ type: 'ambianceStatusUpdate' });
        wsHandler()({ type: 'playSoundboardSound', content: { filename: 'rain.mp3' } });
      });
      expect(mockAmbiance.applyStatus).not.toHaveBeenCalled();
      expect(mockSend).not.toHaveBeenCalled();
    });
  });

  describe('presets (userId only)', () => {
    it('loads presets on mount when logged in, but not when anonymous', async () => {
      const { unmount } = renderAmbiance('user-1');
      await act(async () => {
        await Promise.resolve(); // flush queueMicrotask
      });
      expect(mockAmbiance.loadPresets).toHaveBeenCalledTimes(1);
      unmount();

      renderAmbiance(null);
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockAmbiance.loadPresets).toHaveBeenCalledTimes(1); // unchanged
    });

    it('hides the preset controls when anonymous', () => {
      renderAmbiance(null);
      expect(screen.queryByPlaceholderText('Preset name')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Save/ })).not.toBeInTheDocument();
    });

    it('saves a preset via the Save button and clears the input', () => {
      renderAmbiance('user-1');
      const input = screen.getByPlaceholderText('Preset name');
      const saveButton = screen.getByRole('button', { name: /Save/ });
      expect(saveButton).toBeDisabled();

      fireEvent.change(input, { target: { value: '  My Preset  ' } });
      expect(saveButton).toBeEnabled();
      fireEvent.click(saveButton);
      expect(mockAmbiance.savePreset).toHaveBeenCalledWith('My Preset');
      expect((input as HTMLInputElement).value).toBe('');
    });

    it('saves a preset via the Enter key', () => {
      renderAmbiance('user-1');
      const input = screen.getByPlaceholderText('Preset name');
      fireEvent.change(input, { target: { value: 'Evening' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(mockAmbiance.savePreset).toHaveBeenCalledWith('Evening');
    });

    it('ignores Enter on an empty or whitespace-only preset name', () => {
      renderAmbiance('user-1');
      const input = screen.getByPlaceholderText('Preset name');
      fireEvent.change(input, { target: { value: '   ' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.keyDown(input, { key: 'a' }); // non-Enter key does nothing
      expect(mockAmbiance.savePreset).not.toHaveBeenCalled();
    });

    it('shows the preset loader only when presets exist and applies the chosen preset', () => {
      mockAmbiance.presets = { Evening: { 'rain.mp3': 0.8 } };
      renderAmbiance('user-1');
      const loadSelect = screen.getByLabelText('Load preset...');
      fireEvent.change(loadSelect, { target: { value: 'Evening' } });
      expect(mockAmbiance.applyPreset).toHaveBeenCalledWith('Evening');
    });

    it('does not apply a preset when the combobox emits null', () => {
      mockAmbiance.presets = { Evening: { 'rain.mp3': 0.8 } };
      renderAmbiance('user-1');
      fireEvent.change(screen.getByLabelText('Load preset...'), { target: { value: '__null__' } });
      expect(mockAmbiance.applyPreset).not.toHaveBeenCalled();
    });

    it('hides the preset loader when there are no presets', () => {
      renderAmbiance('user-1');
      expect(screen.queryByLabelText('Load preset...')).not.toBeInTheDocument();
    });
  });
});

describe('mobile layout (single-line controls)', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: query === '(max-width: 48em)',
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('renders the compact controls and hides the count badge', () => {
    mockAmbiance.bars = [makeBar(mockRain, 0.3)];
    mockAmbiance.allBars = [makeBar(mockRain, 0.3)];
    mockAmbiance.presets = { Evening: { 'rain.mp3': 0.8 } };
    renderAmbiance('user-1');

    expect(screen.getByPlaceholderText('Preset name')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save preset' })).toBeInTheDocument();
    // Count badge is hidden on mobile (title already names the panel)
    expect(screen.queryByText(/ambiance sounds?/)).toBeNull();
  });

  it('saves a preset from the compact controls', () => {
    mockAmbiance.bars = [makeBar(mockRain, 0.3)];
    mockAmbiance.allBars = [makeBar(mockRain, 0.3)];
    renderAmbiance('user-1');

    fireEvent.change(screen.getByPlaceholderText('Preset name'), {
      target: { value: 'My Preset' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    expect(mockAmbiance.savePreset).toHaveBeenCalledWith('My Preset');
  });

  it('resets from the compact controls', () => {
    mockAmbiance.bars = [makeBar(mockRain, 0.3)];
    mockAmbiance.allBars = [makeBar(mockRain, 0.3)];
    renderAmbiance('user-1');

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(mockAmbiance.reset).toHaveBeenCalledTimes(1);
  });

  it('changes the context filter, defaulting to All on null', () => {
    mockAmbiance.bars = [makeBar(mockRain, 0.3)];
    mockAmbiance.allBars = [makeBar(mockRain, 0.3), makeBar(mockWind, 0)];
    mockAmbiance.setContext.mockClear();
    renderAmbiance('user-1');

    fireEvent.change(screen.getByLabelText('Context'), { target: { value: 'Forest' } });
    expect(mockAmbiance.setContext).toHaveBeenCalledWith('Forest');

    fireEvent.change(screen.getByLabelText('Context'), { target: { value: '__null__' } });
    expect(mockAmbiance.setContext).toHaveBeenCalledWith('All');
  });

  it('saves the preset on Enter and ignores other keys', () => {
    mockAmbiance.bars = [makeBar(mockRain, 0.3)];
    mockAmbiance.allBars = [makeBar(mockRain, 0.3)];
    mockAmbiance.savePreset.mockClear();
    renderAmbiance('user-1');

    const input = screen.getByPlaceholderText('Preset name');
    fireEvent.change(input, { target: { value: 'Typed' } });
    fireEvent.keyDown(input, { key: 'a' });
    expect(mockAmbiance.savePreset).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(mockAmbiance.savePreset).toHaveBeenCalledWith('Typed');
  });
});
