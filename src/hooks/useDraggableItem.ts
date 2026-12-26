import { useCallback, useRef } from 'react';
import { useDrag, useDrop } from 'react-dnd';

interface DroppedOnResult {
  droppedOn: number;
}

/**
 * Shared drag & drop wiring for reorderable sound items (soundboard buttons,
 * ambiance bars). Both only differ by their dnd `type`; the drag end, hover
 * reorder and drop-target logic are identical.
 */
export function useDraggableItem(
  type: string,
  index: number,
  moveItem: (fromIndex: number, toIndex: number) => void,
  onDragEnd: (fromIndex: number, toIndex: number) => void
): {
  isDragging: boolean;
  dragHandleRef: (node: HTMLDivElement | null) => void;
  combinedRef: (node: HTMLDivElement | null) => void;
} {
  const ref = useRef<HTMLDivElement>(null);

  const [{ isDragging }, drag] = useDrag({
    type,
    item: { index },
    end: (item, monitor) => {
      if (monitor.didDrop()) {
        const dropResult = monitor.getDropResult() as DroppedOnResult | null;
        if (dropResult && typeof dropResult.droppedOn === 'number') {
          onDragEnd(item.index, dropResult.droppedOn);
        }
      }
    },
    collect: (monitor) => ({
      isDragging: Boolean(monitor.isDragging()),
    }),
  });

  const [, drop] = useDrop({
    accept: type,
    hover: (draggedItem: { index: number }) => {
      if (draggedItem.index !== index) {
        moveItem(draggedItem.index, index);
        draggedItem.index = index;
      }
    },
    drop: () => ({
      droppedOn: index,
    }),
  });

  // React 19 + react-dnd 16: callback refs must be stable across renders.
  // Unstable refs make React 19 detach/reattach on every render, which
  // disconnects the dnd connectors mid-drag (react-dnd issue #3649).
  // The `if (node)` guard also ensures the callback never returns a value,
  // which React 19 would otherwise treat as a ref cleanup function.
  const combinedRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (node) {
        drop(node);
        ref.current = node;
      }
    },
    [drop]
  );

  const dragHandleRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (node) {
        drag(node);
      }
    },
    [drag]
  );

  return { isDragging, dragHandleRef, combinedRef };
}
