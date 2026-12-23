import { Group, ScrollArea, Slider, Stack, Text, ThemeIcon, Tooltip } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { IconDragDrop2, IconVolume } from '@tabler/icons-react';
import React, { useEffect, useState } from 'react';
import { useSoundboard } from '../../hooks/useSoundboard';
import { useSoundOrder } from '../../hooks/useSoundOrder';
import { useSocketContext, type WsMessage } from '../../contexts/SocketContext';
import { reportCredit } from '../../utils/creditFeed';
import { CustomCombobox } from './CustomCombobox';
import { DraggableSoundButton } from './DraggableSoundButton';

interface SoundboardProps {
  readonly userId?: string | null;
}

export function Soundboard({ userId = null }: SoundboardProps): React.ReactElement {
  const { send, addMessageHandler, sessionId } = useSocketContext();
  const { sounds, volume, context, setContext, playSound, setVolume } = useSoundboard(userId);
  const [activeFilename, setActiveFilename] = useState<string | null>(null);
  // The HTML5 dnd backend is mouse-only: on touch devices the drag handle is
  // hidden so it does not cover the play button.
  const isMobile = useMediaQuery('(max-width: 48em)');
  const dragEnabled = Boolean(userId) && !isMobile;

  // Shared drag-and-drop ordering (loads/saves via /get-sound-order + /save-sound-order)
  const {
    orderedItems: orderedSounds,
    moveItem,
    handleDragEnd,
  } = useSoundOrder({
    soundType: 'soundboard',
    userId,
    items: sounds,
    getFilename: (sound) => sound.filename,
    context: 'Soundboard',
  });

  const contexts = ['All', ...Array.from(new Set(sounds.flatMap((s) => s.contexts ?? [])))].filter(
    Boolean
  );

  const handlePlay = (filename: string) => {
    const sound = sounds.find((s) => s.filename === filename);
    if (!sound) {
      return;
    }

    playSound(sound);
    setActiveFilename(filename);
    setTimeout(() => {
      setActiveFilename((prev) => (prev === filename ? null : prev));
    }, 750);

    // Always report credits, regardless of session
    if (sound.credit) {
      reportCredit(sound.name, sound.credit);
    }

    // Session-specific logic
    if (sessionId) {
      send({
        type: 'playSoundboardSound',
        id: sessionId,
        content: {
          filename,
          credit: sound.credit,
          name: sound.name,
        },
      });
    }
  };

  // Listen for remote soundboard triggers
  useEffect(() => {
    return addMessageHandler((msg: WsMessage) => {
      if (msg.type === 'playSoundboardSound' && msg.content) {
        const { filename, credit, name } = msg.content as {
          filename: string;
          credit?: string;
          name?: string;
        };
        const sound = sounds.find((s) => s.filename === filename);
        if (sound) {
          playSound(sound);
          setActiveFilename(filename);
          setTimeout(() => {
            setActiveFilename((prev) => (prev === filename ? null : prev));
          }, 750);
          // Report credit for received soundboard sounds
          if (credit && name) {
            reportCredit(name, credit);
          }
        }
      }
    });
  }, [addMessageHandler, playSound, sounds]);

  return (
    <Stack
      gap="sm"
      bg="dark.7"
      style={{
        flex: 1,
        minHeight: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        borderRadius: 8,
        overflow: 'hidden',
      }}
    >
      <Group justify="space-between" align="center" wrap="wrap" px="xs" mt="xs">
        <Group gap={4}>
          <Text fw={700} size="sm" tt="uppercase" c="dimmed" className="soundboard-title">
            Soundboard
          </Text>
          {dragEnabled && (
            <Tooltip label="Drag enabled">
              <ThemeIcon color="teal" size="xs">
                <IconDragDrop2 style={{ width: '70%', height: '70%' }} />
              </ThemeIcon>
            </Tooltip>
          )}
        </Group>
        <Group justify="space-between" align="center" wrap="wrap" gap="xs">
          <Group gap={6} align="center" className="soundboard-volume-control">
            <IconVolume size={16} color="var(--mantine-color-dimmed)" />
            <Slider
              size="xs"
              w={70}
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={setVolume}
              label={(v) => `${Math.round(v * 100)}%`}
            />
          </Group>
          {contexts.length > 1 && (
            <CustomCombobox
              value={context}
              onChange={(v) => setContext(v ?? 'All')}
              data={contexts}
              placeholder="Context"
            />
          )}
        </Group>
      </Group>

      <ScrollArea px={10} pb={5} style={{ flex: 1 }} type="auto">
        {orderedSounds.length === 0 && (
          <Text size="xs" c="dimmed" ta="center" py="sm">
            Loading sounds...
          </Text>
        )}

        <DndProvider backend={HTML5Backend}>
          <div className="soundboard-grid">
            {orderedSounds.map((sound, index) => (
              <DraggableSoundButton
                key={`${sound.filename}-${index}`}
                sound={sound}
                index={index}
                onPlay={handlePlay}
                moveItem={moveItem}
                onDragEnd={handleDragEnd}
                showDragHandle={dragEnabled}
                isActive={activeFilename === sound.filename}
              />
            ))}
          </div>
        </DndProvider>
      </ScrollArea>
    </Stack>
  );
}
