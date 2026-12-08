import React from 'react';
import { SoundBar } from './SoundBar';
import { IconGripVertical } from '@tabler/icons-react';
import type { AmbianceBar } from '../../hooks/useAmbianceSounds';
import { useDraggableItem } from '../../hooks/useDraggableItem';

interface DraggableSoundBarProps {
  bar: AmbianceBar;
  index: number;
  onChange: (filename: string, volume: number) => void;
  moveItem: (fromIndex: number, toIndex: number) => void;
  onDragEnd: (fromIndex: number, toIndex: number) => void;
  showDragHandle: boolean;
}

export function DraggableSoundBar({
  bar,
  index,
  onChange,
  moveItem,
  onDragEnd,
  showDragHandle,
}: Readonly<DraggableSoundBarProps>): React.JSX.Element {
  const { isDragging, dragHandleRef, combinedRef } = useDraggableItem(
    'SOUND_BAR',
    index,
    moveItem,
    onDragEnd
  );

  return (
    <div
      ref={combinedRef}
      style={{
        opacity: isDragging ? 0.5 : 1,
        width: '100%',
        minWidth: 0,
        maxWidth: 'none',
        cursor: 'default',
        transform: isDragging ? 'scale(0.95)' : 'none',
        transition: 'transform 0.1s ease, opacity 0.1s ease',
        zIndex: isDragging ? 1000 : 'auto',
        position: 'relative',
      }}
    >
      {showDragHandle && (
        <div
          ref={dragHandleRef}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: '34px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'grab',
            zIndex: 10,
            background: 'rgba(0, 0, 0, 0.1)',
            borderRadius: '4px 4px 0 0',
          }}
        >
          <IconGripVertical size={20} color="#666" />
        </div>
      )}
      <div style={{ pointerEvents: isDragging ? 'none' : 'auto' }}>
        <SoundBar key={bar.sound.filename} bar={bar} onChange={onChange} showDragHandle={false} />
      </div>
    </div>
  );
}
