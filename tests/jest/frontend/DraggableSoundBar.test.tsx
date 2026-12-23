/**
 * DraggableSoundBar tests — renders the REAL component with a react-dnd mock that
 * captures the useDrag/useDrop specs (end/hover/drop/collect invoked directly) and
 * a lightweight SoundBar stub to drive the onChange prop. Covers drag-handle
 * rendering, opacity/transform while dragging, and drop-result validation.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MantineProvider } from '@mantine/core';
import type { AmbianceBar } from '../../../src/hooks/useAmbianceSounds';

// Captured react-dnd specs — names must start with "mock" (jest.mock factory rule)
const mockDnd = {
  dragSpecs: [] as any[],
  dropSpecs: [] as any[],
  isDragging: false,
};

jest.mock('react-dnd', () => ({
  useDrag: (spec: any) => {
    mockDnd.dragSpecs.push(spec);
    const monitor = { isDragging: () => mockDnd.isDragging };
    return [spec.collect ? spec.collect(monitor) : {}, jest.fn()];
  },
  useDrop: (spec: any) => {
    mockDnd.dropSpecs.push(spec);
    return [{}, jest.fn()];
  },
  DndProvider: ({ children }: any) => children,
}));

jest.mock('react-dnd-html5-backend', () => ({ HTML5Backend: {} }));

// Stub the inner SoundBar so we can drive onChange without pointer-event plumbing
// (SoundBar itself is covered by SoundBar.test.tsx)
jest.mock('../../../src/components/audio/SoundBar', () => ({
  SoundBar: ({ bar, onChange }: any) => (
    <button
      type="button"
      data-testid={`sound-bar-${bar.sound.filename ?? 'nofile'}`}
      onClick={() => onChange(bar.sound.filename ?? '', 0.7)}
    >
      {bar.sound.name}
    </button>
  ),
}));

import { DraggableSoundBar } from '../../../src/components/audio/DraggableSoundBar';

function makeBar(soundOverrides: Record<string, unknown> = {}): AmbianceBar {
  return {
    sound: {
      id: '1',
      name: 'Rain',
      filename: 'rain.mp3',
      category: 'ambiance',
      ...soundOverrides,
    },
    volume: 0,
    audio: {
      volume: 0,
      paused: true,
      play: jest.fn(),
      pause: jest.fn(),
    } as unknown as HTMLAudioElement,
  } as AmbianceBar;
}

interface RenderOptions {
  bar?: AmbianceBar;
  index?: number;
  showDragHandle?: boolean;
}

function renderBar({ bar = makeBar(), index = 0, showDragHandle = false }: RenderOptions = {}) {
  const onChange = jest.fn();
  const moveItem = jest.fn();
  const onDragEnd = jest.fn();
  const utils = render(
    <MantineProvider>
      <div data-testid="dnd-root">
        <DraggableSoundBar
          bar={bar}
          index={index}
          onChange={onChange}
          moveItem={moveItem}
          onDragEnd={onDragEnd}
          showDragHandle={showDragHandle}
        />
      </div>
    </MantineProvider>
  );
  return { ...utils, onChange, moveItem, onDragEnd, bar };
}

describe('DraggableSoundBar', () => {
  beforeEach(() => {
    mockDnd.dragSpecs.length = 0;
    mockDnd.dropSpecs.length = 0;
    mockDnd.isDragging = false;
    jest.clearAllMocks();
  });

  describe('rendering', () => {
    it('renders the inner SoundBar and forwards onChange with filename and volume', () => {
      const { onChange } = renderBar();
      const button = screen.getByTestId('sound-bar-rain.mp3');
      expect(button).toHaveTextContent('Rain');
      fireEvent.click(button);
      expect(onChange).toHaveBeenCalledWith('rain.mp3', 0.7);
    });

    it('handles a bar whose sound has no filename', () => {
      const { onChange } = renderBar({ bar: makeBar({ filename: null }) });
      fireEvent.click(screen.getByTestId('sound-bar-nofile'));
      expect(onChange).toHaveBeenCalledWith('', 0.7);
    });

    it('shows the drag handle overlay only when showDragHandle is true', () => {
      const { rerender, onChange, moveItem, onDragEnd, bar } = renderBar({
        showDragHandle: true,
      });
      const outer = screen.getByTestId('dnd-root').firstChild as HTMLElement;
      const handle = outer.querySelector('div[style*="cursor: grab"]');
      expect(handle).not.toBeNull();

      rerender(
        <MantineProvider>
          <div data-testid="dnd-root">
            <DraggableSoundBar
              bar={bar}
              index={0}
              onChange={onChange}
              moveItem={moveItem}
              onDragEnd={onDragEnd}
              showDragHandle={false}
            />
          </div>
        </MantineProvider>
      );
      expect(outer.querySelector('div[style*="cursor: grab"]')).toBeNull();
    });
  });

  describe('useDrag collect / styling', () => {
    it('collects isDragging and renders full opacity when not dragging', () => {
      renderBar({ index: 1 });
      const spec = mockDnd.dragSpecs.at(-1);
      expect(spec.type).toBe('SOUND_BAR');
      expect(spec.item).toEqual({ index: 1 });
      expect(spec.collect({ isDragging: () => false })).toEqual({ isDragging: false });
      expect(spec.collect({ isDragging: () => true })).toEqual({ isDragging: true });
      const outer = screen.getByTestId('dnd-root').firstChild as HTMLElement;
      expect(outer.style.opacity).toBe('1');
      expect(outer.style.transform).toBe('none');
      expect(outer.style.zIndex).toBe('auto');
      const inner = outer.querySelector('div[style*="pointer-events"]') as HTMLElement;
      expect(inner.style.pointerEvents).toBe('auto');
    });

    it('renders dragging styles when the monitor reports isDragging=true', () => {
      const { rerender, bar, onChange, moveItem, onDragEnd } = renderBar();
      mockDnd.isDragging = true;
      rerender(
        <MantineProvider>
          <div data-testid="dnd-root">
            <DraggableSoundBar
              bar={bar}
              index={0}
              onChange={onChange}
              moveItem={moveItem}
              onDragEnd={onDragEnd}
              showDragHandle={false}
            />
          </div>
        </MantineProvider>
      );
      const outer = screen.getByTestId('dnd-root').firstChild as HTMLElement;
      expect(outer.style.opacity).toBe('0.5');
      expect(outer.style.transform).toBe('scale(0.95)');
      expect(outer.style.zIndex).toBe('1000');
      const inner = outer.querySelector('div[style*="pointer-events"]') as HTMLElement;
      expect(inner.style.pointerEvents).toBe('none');
    });
  });

  describe('useDrag end spec', () => {
    it('calls onDragEnd with item index and droppedOn when the drop succeeded', () => {
      const { onDragEnd } = renderBar({ index: 2 });
      const spec = mockDnd.dragSpecs.at(-1);
      spec.end({ index: 2 }, { didDrop: () => true, getDropResult: () => ({ droppedOn: 5 }) });
      expect(onDragEnd).toHaveBeenCalledWith(2, 5);
    });

    it('does nothing when the drag did not drop', () => {
      const { onDragEnd } = renderBar();
      const spec = mockDnd.dragSpecs.at(-1);
      spec.end({ index: 0 }, { didDrop: () => false, getDropResult: () => ({ droppedOn: 1 }) });
      expect(onDragEnd).not.toHaveBeenCalled();
    });

    it('ignores drop results that are null, non-objects, or lack a numeric droppedOn', () => {
      const { onDragEnd } = renderBar();
      const spec = mockDnd.dragSpecs.at(-1);
      const cases = [null, undefined, 7, 'x', [], {}, { droppedOn: '1' }, { droppedOn: null }];
      for (const dropResult of cases) {
        spec.end({ index: 0 }, { didDrop: () => true, getDropResult: () => dropResult });
      }
      expect(onDragEnd).not.toHaveBeenCalled();
    });
  });

  describe('useDrop spec', () => {
    it('hover moves the item and mutates the dragged index when different', () => {
      const { moveItem } = renderBar({ index: 3 });
      const spec = mockDnd.dropSpecs.at(-1);
      expect(spec.accept).toBe('SOUND_BAR');
      const draggedItem = { index: 1 };
      spec.hover(draggedItem);
      expect(moveItem).toHaveBeenCalledWith(1, 3);
      expect(draggedItem.index).toBe(3);
    });

    it('hover is a no-op when the dragged item is already at this index', () => {
      const { moveItem } = renderBar({ index: 3 });
      const spec = mockDnd.dropSpecs.at(-1);
      spec.hover({ index: 3 });
      expect(moveItem).not.toHaveBeenCalled();
    });

    it('drop returns the index it was dropped on', () => {
      renderBar({ index: 6 });
      const spec = mockDnd.dropSpecs.at(-1);
      expect(spec.drop()).toEqual({ droppedOn: 6 });
    });
  });
});
