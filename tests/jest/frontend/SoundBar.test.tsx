/**
 * SoundBar tests — renders the REAL component and drives it with pointer events
 * (jsdom getBoundingClientRect/setPointerCapture polyfilled below) to cover:
 * volume drag from pointer position, local audio updates (play/pause/volume),
 * credit toast on first activation, image fallback, mute icon, volume line,
 * drag-handle rendering, and the external bar.volume / bar.audio sync effects.
 */
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MantineProvider } from '@mantine/core';
import type { AmbianceBar } from '../../../src/hooks/useAmbianceSounds';
import type { Sound } from '../../../src/types/sound';
import { reportCredit } from '../../../src/utils/creditFeed';

jest.mock('../../../src/utils/creditFeed', () => ({
  reportCredit: jest.fn(),
  clearCreditToasts: jest.fn(),
}));

import { SoundBar } from '../../../src/components/audio/SoundBar';

const FALLBACK =
  'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';

beforeAll(() => {
  // jsdom lacks pointer-capture APIs used by the drag handler
  (window.HTMLElement.prototype as any).setPointerCapture = function setPointerCapture() {};
  (window.HTMLElement.prototype as any).releasePointerCapture = function releasePointerCapture() {};
  // Deterministic geometry: the bar is 100px wide starting at x=0
  Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return {
      left: 0,
      top: 0,
      right: 100,
      bottom: 50,
      width: 100,
      height: 50,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
  };
});

type FakeAudio = {
  volume: number;
  paused: boolean;
  play: jest.Mock;
  pause: jest.Mock;
};

function makeAudio(paused = true): FakeAudio {
  const audio: FakeAudio = {
    volume: 0,
    paused,
    play: jest.fn(),
    pause: jest.fn(),
  };
  // Model real audio: play() starts playback, pause() stops it
  audio.play.mockImplementation(() => {
    audio.paused = false;
    return Promise.resolve();
  });
  audio.pause.mockImplementation(() => {
    audio.paused = true;
  });
  return audio;
}

function makeBar({
  volume = 0,
  sound = {},
  audio,
}: {
  volume?: number;
  sound?: Partial<Sound>;
  audio?: FakeAudio | null;
} = {}): AmbianceBar {
  return {
    sound: {
      id: '1',
      name: 'Rain',
      filename: 'rain.mp3',
      category: 'ambiance',
      credit: 'Rain by Artist',
      imageFile: 'rain.png',
      ...sound,
    },
    volume,
    audio: (audio === undefined ? makeAudio() : audio) as unknown as HTMLAudioElement,
  } as AmbianceBar;
}

/** Dispatch a pointer event React can handle (jsdom MouseEvent named pointer*).
 *  React synthesizes pointerleave from pointerout, so map it. */
function firePointer(
  el: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointerleave',
  clientX: number,
  clientY = 0
) {
  const eventType = type === 'pointerleave' ? 'pointerout' : type;
  const evt = new window.MouseEvent(eventType, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
  });
  Object.defineProperty(evt, 'pointerId', { value: 1 });
  fireEvent(el, evt);
}

function renderBar(bar: AmbianceBar, extra: Partial<Parameters<typeof SoundBar>[0]> = {}) {
  const onChange = jest.fn();
  const utils = render(
    <MantineProvider>
      <SoundBar bar={bar} onChange={onChange} {...extra} />
    </MantineProvider>
  );
  const outer = utils.container.querySelector('div[style*="ew-resize"]') as HTMLElement;
  return { ...utils, onChange, outer };
}

/** children of the outer box: [img, overlay, fill, (line), label, (handle), (mute)] */
function fillBox(outer: HTMLElement): HTMLElement {
  return outer.children[2] as HTMLElement;
}

describe('SoundBar', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('rendering', () => {
    it('renders the sound name and the background image with the assets prefix', () => {
      renderBar(makeBar());
      expect(screen.getByText('Rain')).toBeInTheDocument();
      const img = screen.getByRole('img', { name: 'Rain' }) as HTMLImageElement;
      expect(img.getAttribute('src')).toBe('/assets/images/backgrounds/rain.png');
      expect(img).toHaveAttribute('draggable', 'false');
    });

    it('uses the fallback data-URI image when the sound has no imageFile', () => {
      renderBar(makeBar({ sound: { imageFile: undefined } }));
      const img = screen.getByRole('img', { name: 'Rain' }) as HTMLImageElement;
      expect(img.getAttribute('src')).toBe(FALLBACK);
    });

    it('swaps to the fallback image when the image fails to load', () => {
      renderBar(makeBar());
      const img = screen.getByRole('img', { name: 'Rain' }) as HTMLImageElement;
      fireEvent.error(img);
      expect(img.getAttribute('src')).toBe(FALLBACK);
    });

    it('shows the mute icon only when the local volume is 0', () => {
      const { container } = renderBar(makeBar({ volume: 0 }));
      expect(container.querySelector('.tabler-icon-volume-off')).toBeInTheDocument();
    });

    it('hides the mute icon and shows the volume line when volume > 0', () => {
      const { container } = renderBar(makeBar({ volume: 0.4 }));
      expect(container.querySelector('.tabler-icon-volume-off')).not.toBeInTheDocument();
      // volume line = the absolutely positioned 2px-wide box after the fill
      const line = Array.from(container.querySelectorAll('div')).find(
        (d) => (d as HTMLElement).style.width === '2px'
      ) as HTMLElement;
      expect(line).toBeDefined();
      expect(line.style.left).toBe('40%');
    });

    it('renders the drag handle with spread props only when showDragHandle is true', () => {
      const { container, rerender, onChange } = renderBar(makeBar(), {
        showDragHandle: true,
        dragHandleProps: { 'data-testid': 'drag-handle' } as React.HTMLAttributes<HTMLDivElement>,
      });
      expect(screen.getByTestId('drag-handle')).toBeInTheDocument();
      expect(container.querySelector('.tabler-icon-grip-vertical')).toBeInTheDocument();

      rerender(
        <MantineProvider>
          <SoundBar bar={makeBar()} onChange={onChange} showDragHandle={false} />
        </MantineProvider>
      );
      expect(screen.queryByTestId('drag-handle')).not.toBeInTheDocument();
    });
  });

  describe('pointer-driven volume control', () => {
    it('pointer down/move updates local volume and audio live without calling onChange', () => {
      const audio = makeAudio();
      const { outer, onChange } = renderBar(makeBar({ audio }));
      firePointer(outer, 'pointerdown', 50, 0);
      // No volume change yet: the direction is not locked (a scroll must not
      // trigger a volume change)
      expect(fillBox(outer).style.width).toBe('0%');
      expect(audio.play).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();

      firePointer(outer, 'pointermove', 75, 0); // dx = +25 -> horizontal lock
      expect(fillBox(outer).style.width).toBe('75%');
      expect(audio.volume).toBe(0.75);
      expect(audio.play).toHaveBeenCalledTimes(1); // was paused and vol > 0
      expect(onChange).not.toHaveBeenCalled();

      firePointer(outer, 'pointermove', 25, 0);
      expect(fillBox(outer).style.width).toBe('25%');
      expect(audio.volume).toBe(0.25);
      expect(audio.play).toHaveBeenCalledTimes(1); // still playing, not re-played
      expect(onChange).not.toHaveBeenCalled();
    });

    it('pointercancel releases the drag without committing a volume change', () => {
      const audio = makeAudio();
      const { outer, onChange } = renderBar(makeBar({ audio }));
      firePointer(outer, 'pointerdown', 50, 0);
      firePointer(outer, 'pointermove', 75, 0); // horizontal lock, volume 0.75
      expect(audio.volume).toBe(0.75);

      // The browser takes over the gesture (native scroll): pointercancel fires
      fireEvent(outer, new window.MouseEvent('pointercancel', { bubbles: true }));

      // Further moves and the pointerup are ignored: nothing is committed
      firePointer(outer, 'pointermove', 90, 0);
      firePointer(outer, 'pointerup', 90, 0);
      expect(onChange).not.toHaveBeenCalled();
      expect(audio.volume).toBe(0.75);
    });

    it('vertical swipe (scroll) never changes the volume nor calls onChange', () => {
      const audio = makeAudio();
      const { outer, onChange } = renderBar(makeBar({ audio }));
      firePointer(outer, 'pointerdown', 50, 100);
      firePointer(outer, 'pointermove', 52, 130); // dy dominates -> scroll lock
      firePointer(outer, 'pointermove', 90, 160); // ignored after the lock
      firePointer(outer, 'pointerup', 90, 160);
      expect(onChange).not.toHaveBeenCalled();
      expect(audio.volume).toBe(0);
      expect(audio.play).not.toHaveBeenCalled();
      expect(fillBox(outer).style.width).toBe('0%');
    });

    it('sub-threshold jitter does not lock the direction; the up still commits', () => {
      const { outer, onChange } = renderBar(makeBar());
      firePointer(outer, 'pointerdown', 50, 100);
      firePointer(outer, 'pointermove', 55, 104); // < 10px: no lock yet, no volume change
      expect(fillBox(outer).style.width).toBe('0%');
      expect(onChange).not.toHaveBeenCalled();
      firePointer(outer, 'pointerup', 80, 100); // plain tap/drag commits the up position
      expect(onChange).toHaveBeenCalledWith('rain.mp3', 0.8);
    });

    it('pointer up sends the final volume through onChange and shows the credit toast on first activation', () => {
      const audio = makeAudio();
      const { outer, onChange } = renderBar(makeBar({ volume: 0, audio }));
      firePointer(outer, 'pointerdown', 40);
      firePointer(outer, 'pointerup', 80);
      expect(onChange).toHaveBeenCalledWith('rain.mp3', 0.8);
      expect(audio.volume).toBe(0.8);
      expect(reportCredit).toHaveBeenCalledTimes(1);
      expect(reportCredit).toHaveBeenCalledWith('Rain', 'Rain by Artist');
    });

    it('does not show the credit toast when the sound was already active', () => {
      const audio = makeAudio();
      const { outer, onChange } = renderBar(makeBar({ volume: 0.5, audio }));
      firePointer(outer, 'pointerdown', 30);
      firePointer(outer, 'pointerup', 30);
      expect(onChange).toHaveBeenCalledWith('rain.mp3', 0.3);
      expect(reportCredit).not.toHaveBeenCalled();
    });

    it('does not show the credit toast when the sound has no credit or volume goes to 0', () => {
      const audio = makeAudio();
      const { outer, onChange } = renderBar(
        makeBar({ volume: 0, sound: { credit: undefined }, audio })
      );
      firePointer(outer, 'pointerdown', 60);
      firePointer(outer, 'pointerup', 60);
      expect(onChange).toHaveBeenCalledWith('rain.mp3', 0.6);
      expect(reportCredit).not.toHaveBeenCalled();

      // now drag back to 0: pauses audio, no toast
      firePointer(outer, 'pointerdown', 0);
      firePointer(outer, 'pointerup', 0);
      expect(audio.pause).toHaveBeenCalled();
      expect(onChange).toHaveBeenLastCalledWith('rain.mp3', 0);
      expect(reportCredit).not.toHaveBeenCalled();
    });

    it('uses an empty filename when the sound has none', () => {
      const { outer, onChange } = renderBar(makeBar({ sound: { filename: null } }));
      firePointer(outer, 'pointerdown', 10);
      firePointer(outer, 'pointerup', 10);
      expect(onChange).toHaveBeenCalledWith('', 0.1);
    });

    it('pointer leave behaves like pointer up (sends the value)', () => {
      const { outer, onChange } = renderBar(makeBar());
      firePointer(outer, 'pointerdown', 20);
      firePointer(outer, 'pointerleave', 70);
      expect(onChange).toHaveBeenCalledWith('rain.mp3', 0.7);
    });

    it('ignores pointer move/up when not dragging', () => {
      const audio = makeAudio();
      const { outer, onChange } = renderBar(makeBar({ audio }));
      firePointer(outer, 'pointermove', 90);
      firePointer(outer, 'pointerup', 90);
      firePointer(outer, 'pointerleave', 90);
      expect(onChange).not.toHaveBeenCalled();
      expect(audio.volume).toBe(0);
      expect(audio.play).not.toHaveBeenCalled();
    });

    it('clamps the pointer-derived volume to [0, 1]', () => {
      const { outer, onChange } = renderBar(makeBar());
      firePointer(outer, 'pointerdown', -50);
      firePointer(outer, 'pointerup', 250);
      expect(onChange).toHaveBeenCalledWith('rain.mp3', 1);
    });

    it('does not call play when the audio is already playing (vol > 0, not paused)', () => {
      const audio = makeAudio(false);
      const { outer } = renderBar(makeBar({ audio }));
      firePointer(outer, 'pointerdown', 50);
      firePointer(outer, 'pointermove', 70); // horizontal lock -> applies 0.7
      expect(audio.volume).toBe(0.7);
      expect(audio.play).not.toHaveBeenCalled();
    });

    it('swallows play() rejections (autoplay blocked) without crashing', async () => {
      const audio = makeAudio();
      audio.play.mockRejectedValue(new Error('NotAllowedError'));
      const { outer, onChange } = renderBar(makeBar({ audio }));
      firePointer(outer, 'pointerdown', 50);
      firePointer(outer, 'pointerup', 50);
      expect(onChange).toHaveBeenCalledWith('rain.mp3', 0.5);
      await act(async () => {
        await Promise.resolve(); // let the .catch(() => {}) run
      });
      // called again on pointerup because the rejection left `paused` true — fine
      expect(audio.play.mock.calls.length).toBeGreaterThanOrEqual(1);
    });

    it('tolerates a missing audio element while still reporting the volume', () => {
      const { outer, onChange } = renderBar(makeBar({ audio: null }));
      firePointer(outer, 'pointerdown', 30);
      firePointer(outer, 'pointerup', 30);
      expect(onChange).toHaveBeenCalledWith('rain.mp3', 0.3);
      // credit toast still fires on first activation even without audio
      expect(reportCredit).toHaveBeenCalledWith('Rain', 'Rain by Artist');
    });
  });

  describe('external sync effects', () => {
    it('syncs localVolume when bar.volume changes externally', async () => {
      const bar = makeBar({ volume: 0 });
      const { outer, rerender, onChange } = renderBar(bar);
      expect(fillBox(outer).style.width).toBe('0%');

      const updated = makeBar({ volume: 0.9 });
      rerender(
        <MantineProvider>
          <SoundBar bar={updated} onChange={onChange} />
        </MantineProvider>
      );
      await act(async () => {
        await Promise.resolve(); // flush the queueMicrotask in the effect
      });
      expect(fillBox(outer).style.width).toBe('90%');
    });

    it('picks up a new audio element when bar.audio changes', () => {
      const first = makeAudio();
      const second = makeAudio();
      const bar = makeBar({ audio: first });
      const { outer, rerender, onChange } = renderBar(bar);
      rerender(
        <MantineProvider>
          <SoundBar bar={makeBar({ audio: second })} onChange={onChange} />
        </MantineProvider>
      );
      firePointer(outer, 'pointerdown', 50);
      firePointer(outer, 'pointermove', 50); // dx=0… use a real horizontal move to lock
      firePointer(outer, 'pointermove', 60); // dx=+10 -> horizontal lock, applies 0.6
      expect(second.volume).toBe(0.6);
      expect(second.play).toHaveBeenCalledTimes(1);
      expect(first.volume).toBe(0);
      expect(first.play).not.toHaveBeenCalled();
    });
  });
});
