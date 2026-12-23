/**
 * DraggableSoundButton tests — renders the REAL component with a react-dnd mock
 * that captures the useDrag/useDrop specs so the drag logic (end/hover/drop/collect)
 * can be invoked directly, plus all render paths (drag handle, active state,
 * context key/hue derivation, play button).
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MantineProvider } from '@mantine/core';
import type { Sound } from '../../../src/types/sound';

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

import { DraggableSoundButton } from '../../../src/components/audio/DraggableSoundButton';

const baseSound: Sound = {
  id: '1',
  name: 'Thunder',
  filename: 'thunder.mp3',
  category: 'soundboard',
  contexts: ['Storm Night'],
};

interface RenderOptions {
  sound?: Partial<Sound>;
  index?: number;
  showDragHandle?: boolean;
  isActive?: boolean;
}

function renderButton({
  sound = {},
  index = 0,
  showDragHandle = false,
  isActive = false,
}: RenderOptions = {}) {
  const onPlay = jest.fn();
  const moveItem = jest.fn();
  const onDragEnd = jest.fn();
  const utils = render(
    <MantineProvider>
      <DraggableSoundButton
        sound={{ ...baseSound, ...sound }}
        index={index}
        onPlay={onPlay}
        moveItem={moveItem}
        onDragEnd={onDragEnd}
        showDragHandle={showDragHandle}
        isActive={isActive}
      />
    </MantineProvider>
  );
  return { ...utils, onPlay, moveItem, onDragEnd };
}

describe('DraggableSoundButton', () => {
  beforeEach(() => {
    mockDnd.dragSpecs.length = 0;
    mockDnd.dropSpecs.length = 0;
    mockDnd.isDragging = false;
    jest.clearAllMocks();
  });

  describe('rendering', () => {
    it('renders the sound name as a playable button with title and context attributes', () => {
      const { onPlay } = renderButton({ sound: { contexts: ['Storm Night'] } });
      const button = screen.getByRole('button', { name: 'Thunder' });
      expect(button).toHaveAttribute('title', 'Thunder');

      const outer = button.closest('.soundboard-draggable-item') as HTMLElement;
      // primaryContext lowercased, spaces replaced by dashes
      expect(outer).toHaveAttribute('data-context', 'storm-night');
      // context hue custom property is set
      expect(outer.style.getPropertyValue('--soundboard-context-hue')).not.toBe('');

      fireEvent.click(button);
      expect(onPlay).toHaveBeenCalledWith('thunder.mp3');
    });

    it('falls back to "all" context key and empty filename when missing', () => {
      const { onPlay } = renderButton({ sound: { contexts: undefined, filename: null } });
      const outer = screen
        .getByRole('button', { name: 'Thunder' })
        .closest('.soundboard-draggable-item') as HTMLElement;
      expect(outer).toHaveAttribute('data-context', 'all');
      fireEvent.click(screen.getByRole('button', { name: 'Thunder' }));
      expect(onPlay).toHaveBeenCalledWith('');
    });

    it('shows the drag handle only when showDragHandle is true', () => {
      const { container, rerender } = renderButton({ showDragHandle: true });
      expect(container.querySelector('.soundboard-drag-handle')).toBeInTheDocument();
      const wrap = container.querySelector('.soundboard-button-wrap') as HTMLElement;
      expect(wrap.style.marginTop).toBe('28px');
      expect(wrap.getAttribute('style')).toContain('height: calc(100% - 28px)');

      rerender(
        <MantineProvider>
          <DraggableSoundButton
            sound={baseSound}
            index={0}
            onPlay={jest.fn()}
            moveItem={jest.fn()}
            onDragEnd={jest.fn()}
            showDragHandle={false}
            isActive={false}
          />
        </MantineProvider>
      );
      expect(container.querySelector('.soundboard-drag-handle')).not.toBeInTheDocument();
      expect(
        (container.querySelector('.soundboard-button-wrap') as HTMLElement).style.marginTop
      ).toBe('0px');
    });

    it('applies the active class only when isActive', () => {
      const { container } = renderButton({ isActive: true });
      expect(container.querySelector('.soundboard-draggable-item')).toHaveClass(
        'soundboard-draggable-item-active'
      );
    });

    it('does not apply the active class when isActive is false', () => {
      const { container } = renderButton({ isActive: false });
      expect(container.querySelector('.soundboard-draggable-item')).not.toHaveClass(
        'soundboard-draggable-item-active'
      );
    });
  });

  describe('useDrag collect / styling', () => {
    it('collects isDragging=false and renders full opacity', () => {
      const { container } = renderButton();
      const spec = mockDnd.dragSpecs.at(-1);
      expect(spec.type).toBe('SOUND_BUTTON');
      expect(spec.item).toEqual({ index: 0 });
      expect(spec.collect({ isDragging: () => false })).toEqual({ isDragging: false });
      expect(spec.collect({ isDragging: () => true })).toEqual({ isDragging: true });
      const outer = container.querySelector('.soundboard-draggable-item') as HTMLElement;
      expect(outer.style.opacity).toBe('1');
      expect(outer.style.transform).toBe('none');
    });

    it('renders dragging styles when the monitor reports isDragging=true', () => {
      const { container, rerender } = renderButton();
      mockDnd.isDragging = true;
      rerender(
        <MantineProvider>
          <DraggableSoundButton
            sound={baseSound}
            index={0}
            onPlay={jest.fn()}
            moveItem={jest.fn()}
            onDragEnd={jest.fn()}
            showDragHandle={false}
            isActive={false}
          />
        </MantineProvider>
      );
      const outer = container.querySelector('.soundboard-draggable-item') as HTMLElement;
      expect(outer.style.opacity).toBe('0.5');
      expect(outer.style.transform).toBe('scale(0.95)');
      expect(outer.style.zIndex).toBe('1000');
      const wrap = container.querySelector('.soundboard-button-wrap') as HTMLElement;
      expect(wrap.style.pointerEvents).toBe('none');
    });
  });

  describe('useDrag end spec', () => {
    it('calls onDragEnd with item index and droppedOn when the drop succeeded', () => {
      const { onDragEnd } = renderButton({ index: 3 });
      const spec = mockDnd.dragSpecs.at(-1);
      const monitor = { didDrop: () => true, getDropResult: () => ({ droppedOn: 1 }) };
      spec.end({ index: 3 }, monitor);
      expect(onDragEnd).toHaveBeenCalledWith(3, 1);
    });

    it('does nothing when the drag did not drop', () => {
      const { onDragEnd } = renderButton();
      const spec = mockDnd.dragSpecs.at(-1);
      spec.end({ index: 0 }, { didDrop: () => false, getDropResult: () => ({ droppedOn: 2 }) });
      expect(onDragEnd).not.toHaveBeenCalled();
    });

    it('ignores drop results that are null, non-objects, or lack a numeric droppedOn', () => {
      const { onDragEnd } = renderButton();
      const spec = mockDnd.dragSpecs.at(-1);
      const cases = [null, undefined, 42, 'x', {}, { droppedOn: '2' }, { droppedOn: null }];
      for (const dropResult of cases) {
        spec.end({ index: 0 }, { didDrop: () => true, getDropResult: () => dropResult });
      }
      expect(onDragEnd).not.toHaveBeenCalled();
    });
  });

  describe('useDrop spec', () => {
    it('hover moves the item and mutates the dragged index when different', () => {
      const { moveItem } = renderButton({ index: 2 });
      const spec = mockDnd.dropSpecs.at(-1);
      expect(spec.accept).toBe('SOUND_BUTTON');
      const draggedItem = { index: 0 };
      spec.hover(draggedItem);
      expect(moveItem).toHaveBeenCalledWith(0, 2);
      expect(draggedItem.index).toBe(2);
    });

    it('hover is a no-op when the dragged item is already at this index', () => {
      const { moveItem } = renderButton({ index: 2 });
      const spec = mockDnd.dropSpecs.at(-1);
      spec.hover({ index: 2 });
      expect(moveItem).not.toHaveBeenCalled();
    });

    it('drop returns the index it was dropped on', () => {
      renderButton({ index: 4 });
      const spec = mockDnd.dropSpecs.at(-1);
      expect(spec.drop()).toEqual({ droppedOn: 4 });
    });
  });
});
