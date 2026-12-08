import { useRef } from 'react';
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

  const combinedRef = (node: HTMLDivElement | null) => {
    drop(node);
    ref.current = node;
  };

  const dragHandleRef = (node: HTMLDivElement | null) => {
    drag(node);
  };

  return { isDragging, dragHandleRef, combinedRef };
}
