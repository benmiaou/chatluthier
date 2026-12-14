import React, { useRef, useState, useEffect } from 'react';
import { Box, Text } from '@mantine/core';
import { IconVolumeOff, IconGripVertical } from '@tabler/icons-react';
import type { AmbianceBar } from '../../hooks/useAmbianceSounds';
import { reportCredit } from '../../utils/creditFeed';

const IMAGE_BASE = '/assets/images/backgrounds/';
const FALLBACK =
  'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';

interface SoundBarProps {
  bar: AmbianceBar;
  onChange: (filename: string, volume: number) => void;
  showDragHandle?: boolean;
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement>;
}

export function SoundBar({
  bar,
  onChange,
  showDragHandle = false,
  dragHandleProps,
}: Readonly<SoundBarProps>): React.JSX.Element {
  const imgSrc = bar.sound.imageFile ? `${IMAGE_BASE}${bar.sound.imageFile}` : FALLBACK;
  const isActive = bar.volume > 0;
  const dragging = useRef(false);
  const wasActive = useRef(isActive);
  const [localVolume, setLocalVolume] = useState(bar.volume);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Keep audio ref in sync with bar.audio
  useEffect(() => {
    audioRef.current = bar.audio;
  }, [bar.audio]);

  // Sync localVolume with bar.volume when bar changes (for external updates)
  useEffect(() => {
    queueMicrotask(() => {
      setLocalVolume(() => bar.volume);
    });
  }, [bar.volume]);

  const handleChange = (filename: string, vol: number) => {
    const wasZero = !wasActive.current;
    wasActive.current = vol > 0;
    onChange(filename, vol);
    // Show credit when first activating
    if (wasZero && vol > 0 && bar.sound.credit) {
      reportCredit(bar.sound.name, bar.sound.credit);
    }
  };

  // Local audio update for real-time feedback during dragging
  const updateLocalAudio = (vol: number) => {
    const audioElement = audioRef.current;
    if (audioElement) {
      audioElement.volume = vol;
      if (vol > 0 && audioElement.paused) {
        audioElement.play().catch(() => {});
      } else if (vol === 0) {
        audioElement.pause();
      }
    }
  };

  const volumeFromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const vol = volumeFromPointer(e);
    setLocalVolume(vol);
    updateLocalAudio(vol); // Update audio in real-time
    // Don't send to server yet
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) {
      return;
    }
    const vol = volumeFromPointer(e);
    setLocalVolume(vol);
    updateLocalAudio(vol); // Update audio in real-time
    // Don't send to server yet
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging.current) {
      dragging.current = false;
      const vol = volumeFromPointer(e);
      setLocalVolume(vol);
      updateLocalAudio(vol); // Final audio update
      // Now send the final value to server
      handleChange(bar.sound.filename ?? '', vol);
    }
  };

  // On touch, a vertical swipe is taken over by the browser for scrolling
  // (touch-action: pan-y) and fires pointercancel — just release the drag
  // without committing a volume change.
  const handlePointerCancel = () => {
    dragging.current = false;
  };

  return (
    <Box
      style={{
        position: 'relative',
        width: '100%',
        aspectRatio: '1.8',
        borderRadius: 6,
        overflow: 'hidden',
        cursor: 'ew-resize',
        userSelect: 'none',
        margin: '0',
        // Vertical swipes scroll the list natively, horizontal drags set the volume
        touchAction: 'pan-y',
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={handlePointerUp}
    >
      {/* Background image */}
      <img
        src={imgSrc}
        alt={bar.sound.name}
        draggable={false}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          pointerEvents: 'none',
        }}
        onError={(e) => {
          (e.target as HTMLImageElement).src = FALLBACK;
        }}
      />

      {/* Dark base overlay */}
      <Box
        style={{
          position: 'absolute',
          inset: 0,
          background: 'rgba(0,0,0,0.45)',
          pointerEvents: 'none',
        }}
      />

      {/* Volume fill left→right */}
      <Box
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          bottom: 0,
          width: `${localVolume * 100}%`,
          background: 'rgba(146,58,58,0.55)',
          transition: 'width 0.05s linear',
          pointerEvents: 'none',
        }}
      />

      {/* Volume line */}
      {localVolume > 0 && (
        <Box
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: `${localVolume * 100}%`,
            width: 2,
            background: 'rgba(220,100,100,0.9)',
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Name label at top */}
      <Box
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          padding: '6px 8px',
          background: 'linear-gradient(rgba(0,0,0,0.6), transparent)',
          pointerEvents: 'none',
        }}
      >
        <Text
          size="sm"
          c="white"
          fw={600}
          truncate
          style={{ fontSize: 12, lineHeight: 1.3, textShadow: '1px 1px 2px rgba(0,0,0,0.8)' }}
        >
          {bar.sound.name}
        </Text>
      </Box>

      {/* Drag handle bottom-left (only when enabled) */}
      {showDragHandle && (
        <Box
          style={{
            position: 'absolute',
            bottom: 4,
            left: 4,
            zIndex: 10,
            cursor: 'grab',
          }}
          {...dragHandleProps}
        >
          <IconGripVertical size={16} color="rgba(255,255,255,0.8)" />
        </Box>
      )}

      {/* Mute icon bottom-right */}
      {localVolume === 0 && (
        <Box style={{ position: 'absolute', bottom: 6, right: 6, pointerEvents: 'none' }}>
          <IconVolumeOff size={14} color="rgba(255,255,255,0.7)" />
        </Box>
      )}
    </Box>
  );
}
