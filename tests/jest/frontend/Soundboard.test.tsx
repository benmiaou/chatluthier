/**
 * Soundboard tests — renders the REAL component with the data hooks, socket
 * context, sound-order hook, CustomCombobox, DraggableSoundButton, Slider and
 * showCreditToast mocked. Drives it via the captured WS playSoundboardSound
 * handler, play buttons, the volume slider, the context filter, empty state and
 * the drag-enabled indicator.
 */
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';

// Mantine Slider is pointer-driven (no input[type=range]) — replace with a native
// range input so volume changes can be fired deterministically in jsdom.
jest.mock('@mantine/core', () => {
  const actual = jest.requireActual('@mantine/core');
  return {
    ...actual,
    Slider: ({ value, onChange, label }: any) => (
      <div>
        <input
          type="range"
          aria-label="soundboard-volume"
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span data-testid="slider-label">{label ? label(value) : null}</span>
      </div>
    ),
  };
});

import { MantineProvider } from '@mantine/core';
import type { Sound } from '../../../src/types/sound';

// ─── Mocked hook state (names must start with "mock") ────────────────────────

const mockThunder: Sound = {
  id: '1',
  name: 'Thunder',
  filename: 'thunder.mp3',
  category: 'soundboard',
  credit: 'Thunder by Artist',
  contexts: ['Storm'],
};
const mockBell: Sound = {
  id: '2',
  name: 'Bell',
  filename: 'bell.mp3',
  category: 'soundboard',
  contexts: ['Tavern'],
};

const mockSoundboard = {
  sounds: [] as Sound[],
  allSounds: [] as Sound[],
  volume: 0.5,
  setVolume: jest.fn(),
  context: 'All',
  setContext: jest.fn(),
  loadSounds: jest.fn(),
  playSound: jest.fn(),
  stopAll: jest.fn(),
};

jest.mock('../../../src/hooks/useSoundboard', () => ({
  useSoundboard: () => mockSoundboard,
}));

const mockMoveItem = jest.fn();
const mockHandleDragEnd = jest.fn();
const mockSoundOrderCalls: any[] = [];
jest.mock('../../../src/hooks/useSoundOrder', () => ({
  useSoundOrder: (opts: any) => {
    mockSoundOrderCalls.push(opts);
    return {
      soundOrder: opts.items.map((i: any) => i.filename),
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

const mockShowCreditToast = jest.fn();
jest.mock('../../../src/utils/showCreditToast', () => ({
  showCreditToast: (...args: unknown[]) => mockShowCreditToast(...args),
  clearCreditToasts: jest.fn(),
}));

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

// Lightweight stand-in for the draggable button (covered in its own test file)
jest.mock('../../../src/components/audio/DraggableSoundButton', () => ({
  DraggableSoundButton: ({ sound, onPlay, showDragHandle, isActive }: any) => (
    <div
      data-testid={`sound-${sound.filename}`}
      data-drag-handle={String(showDragHandle)}
      data-active={String(isActive)}
    >
      <button type="button" onClick={() => onPlay(sound.filename ?? '')}>
        play {sound.name}
      </button>
      <button type="button" onClick={() => onPlay('ghost.mp3')}>
        play ghost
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

import { Soundboard } from '../../../src/components/audio/Soundboard';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function renderSoundboard(userId: string | null = null) {
  return render(
    <MantineProvider>
      <Soundboard userId={userId} />
    </MantineProvider>
  );
}

function wsHandler(): (msg: any) => void {
  expect(mockAddMessageHandler).toHaveBeenCalled();
  return mockAddMessageHandler.mock.calls.at(-1)[0];
}

describe('Soundboard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    mockSocket.sessionId = 'sess-1';
    mockSoundboard.context = 'All';
    mockSoundboard.volume = 0.5;
    mockSoundboard.sounds = [mockThunder, mockBell];
    mockSoundboard.allSounds = [mockThunder, mockBell];
    mockSoundOrderCalls.length = 0;
  });

  describe('rendering', () => {
    it('renders the title, one button per sound and the empty state when there are none', () => {
      mockSoundboard.sounds = [];
      renderSoundboard();
      expect(screen.getByText('Soundboard')).toBeInTheDocument();
      expect(screen.getByText('Loading sounds...')).toBeInTheDocument();
    });

    it('defaults userId to null when the prop is omitted', () => {
      const { container } = render(
        <MantineProvider>
          <Soundboard />
        </MantineProvider>
      );
      expect(container.querySelector('.tabler-icon-drag-drop-2')).not.toBeInTheDocument();
    });

    it('renders a play button per ordered sound', () => {
      renderSoundboard();
      expect(screen.getByRole('button', { name: 'play Thunder' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'play Bell' })).toBeInTheDocument();
      expect(screen.queryByText('Loading sounds...')).not.toBeInTheDocument();
    });

    it('shows the drag-enabled tooltip icon only when a userId is present', () => {
      const { container, unmount } = renderSoundboard('user-1');
      expect(container.querySelector('.tabler-icon-drag-drop-2')).toBeInTheDocument();
      expect(screen.getByTestId('sound-thunder.mp3')).toHaveAttribute('data-drag-handle', 'true');
      unmount();

      const { container: c2 } = renderSoundboard(null);
      expect(c2.querySelector('.tabler-icon-drag-drop-2')).not.toBeInTheDocument();
      expect(screen.getByTestId('sound-thunder.mp3')).toHaveAttribute('data-drag-handle', 'false');
    });

    it('shows the context filter only when more than one context exists', () => {
      renderSoundboard();
      const select = screen.getByLabelText('Context') as HTMLSelectElement;
      expect(Array.from(select.options).map((o) => o.value)).toEqual([
        '__null__',
        'All',
        'Storm',
        'Tavern',
      ]);
    });

    it('hides the context filter when sounds have no contexts', () => {
      mockSoundboard.sounds = [{ ...mockThunder, contexts: undefined }];
      renderSoundboard();
      expect(screen.queryByLabelText('Context')).not.toBeInTheDocument();
    });

    it('calls setContext with the chosen value, and with "All" when null is emitted', () => {
      renderSoundboard();
      const select = screen.getByLabelText('Context');
      fireEvent.change(select, { target: { value: 'Storm' } });
      expect(mockSoundboard.setContext).toHaveBeenCalledWith('Storm');
      fireEvent.change(select, { target: { value: '__null__' } });
      expect(mockSoundboard.setContext).toHaveBeenCalledWith('All');
    });

    it('passes soundType soundboard and getFilename to useSoundOrder', () => {
      renderSoundboard('user-1');
      const opts = mockSoundOrderCalls.at(-1);
      expect(opts.soundType).toBe('soundboard');
      expect(opts.context).toBe('Soundboard');
      expect(opts.getFilename(mockThunder)).toBe('thunder.mp3');
      expect(opts.getFilename({ ...mockThunder, filename: null })).toBeNull();
    });
  });

  describe('volume slider', () => {
    it('forwards slider changes to setVolume and renders the percentage label', () => {
      renderSoundboard();
      const slider = screen.getByLabelText('soundboard-volume') as HTMLInputElement;
      expect(slider.value).toBe('0.5');
      expect(screen.getByTestId('slider-label')).toHaveTextContent('50%');
      fireEvent.change(slider, { target: { value: '0.8' } });
      expect(mockSoundboard.setVolume).toHaveBeenCalledWith(0.8);
    });
  });

  describe('playing sounds', () => {
    it('plays the sound, shows its credit toast and broadcasts when in a session', () => {
      renderSoundboard();
      fireEvent.click(screen.getByRole('button', { name: 'play Thunder' }));
      expect(mockSoundboard.playSound).toHaveBeenCalledWith(mockThunder);
      expect(mockShowCreditToast).toHaveBeenCalledWith('Thunder', 'Thunder by Artist');
      expect(mockSend).toHaveBeenCalledWith({
        type: 'playSoundboardSound',
        id: 'sess-1',
        content: { filename: 'thunder.mp3', credit: 'Thunder by Artist', name: 'Thunder' },
      });
      // the button becomes active briefly
      expect(screen.getByTestId('sound-thunder.mp3')).toHaveAttribute('data-active', 'true');
    });

    it('plays sounds without credit without a toast, and skips the broadcast outside a session', () => {
      mockSocket.sessionId = null;
      renderSoundboard();
      fireEvent.click(screen.getByRole('button', { name: 'play Bell' }));
      expect(mockSoundboard.playSound).toHaveBeenCalledWith(mockBell);
      expect(mockShowCreditToast).not.toHaveBeenCalled();
      expect(mockSend).not.toHaveBeenCalled();
    });

    it('ignores play requests for unknown filenames', () => {
      renderSoundboard();
      fireEvent.click(screen.getAllByRole('button', { name: 'play ghost' })[0]);
      expect(mockSoundboard.playSound).not.toHaveBeenCalled();
      expect(mockSend).not.toHaveBeenCalled();
      expect(mockShowCreditToast).not.toHaveBeenCalled();
    });

    it('clears the active state after 750ms, keeping a newer activation', () => {
      jest.useFakeTimers();
      renderSoundboard();
      fireEvent.click(screen.getByRole('button', { name: 'play Thunder' }));
      fireEvent.click(screen.getByRole('button', { name: 'play Bell' }));
      expect(screen.getByTestId('sound-bell.mp3')).toHaveAttribute('data-active', 'true');

      act(() => {
        jest.advanceTimersByTime(800);
      });
      // Thunder's timeout ran while Bell was still active (prev !== filename branch),
      // then Bell's timeout cleared the active state
      expect(screen.getByTestId('sound-thunder.mp3')).toHaveAttribute('data-active', 'false');
      expect(screen.getByTestId('sound-bell.mp3')).toHaveAttribute('data-active', 'false');
      jest.useRealTimers();
    });
  });

  describe('websocket message handling', () => {
    it('registers a handler and unsubscribes on unmount', () => {
      const unsubscribe = jest.fn();
      mockAddMessageHandler.mockReturnValue(unsubscribe);
      const { unmount } = renderSoundboard();
      expect(mockAddMessageHandler).toHaveBeenCalledTimes(1);
      unmount();
      expect(unsubscribe).toHaveBeenCalled();
    });

    it('plays remotely triggered sounds and shows the provided credit', () => {
      jest.useFakeTimers();
      renderSoundboard();
      act(() => {
        wsHandler()({
          type: 'playSoundboardSound',
          content: { filename: 'bell.mp3', credit: 'Remote credit', name: 'Bell' },
        });
        // a second remote play while the first is still active covers the
        // `prev !== filename` branch of the 750ms reset callback
        wsHandler()({ type: 'playSoundboardSound', content: { filename: 'thunder.mp3' } });
      });
      expect(mockSoundboard.playSound).toHaveBeenCalledWith(mockBell);
      expect(mockSoundboard.playSound).toHaveBeenCalledWith(mockThunder);
      expect(mockShowCreditToast).toHaveBeenCalledWith('Bell', 'Remote credit');
      expect(screen.getByTestId('sound-bell.mp3')).toHaveAttribute('data-active', 'false');
      expect(screen.getByTestId('sound-thunder.mp3')).toHaveAttribute('data-active', 'true');
      // the remote play also schedules the 750ms active-state reset
      act(() => {
        jest.advanceTimersByTime(800);
      });
      expect(screen.getByTestId('sound-thunder.mp3')).toHaveAttribute('data-active', 'false');
      jest.useRealTimers();
    });

    it('plays remote sounds without credit toast when credit or name is missing', () => {
      renderSoundboard();
      act(() => {
        wsHandler()({ type: 'playSoundboardSound', content: { filename: 'bell.mp3' } });
      });
      expect(mockSoundboard.playSound).toHaveBeenCalledWith(mockBell);
      expect(mockShowCreditToast).not.toHaveBeenCalled();
    });

    it('ignores messages of other types, messages without content, and unknown filenames', () => {
      renderSoundboard();
      act(() => {
        wsHandler()({ type: 'ambianceStatusUpdate', content: { ambianceStatus: {} } });
        wsHandler()({ type: 'playSoundboardSound' });
        wsHandler()({ type: 'playSoundboardSound', content: { filename: 'ghost.mp3' } });
      });
      expect(mockSoundboard.playSound).not.toHaveBeenCalled();
      expect(mockShowCreditToast).not.toHaveBeenCalled();
    });
  });
});
