import { Badge, Box, Button, Group, ScrollArea, Stack, Text, TextInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { IconDeviceFloppy, IconRefresh } from '@tabler/icons-react';
import React, { useEffect, useState, useCallback } from 'react';
import { useAmbianceSounds } from '../../hooks/useAmbianceSounds';
import { useSoundOrder } from '../../hooks/useSoundOrder';
import { useSocketContext, type WsMessage } from '../../contexts/SocketContext';
import { dispatchSocketMessage } from '../../utils/socketDispatch';
import { reportCredit } from '../../utils/creditFeed';
import { CustomCombobox } from './CustomCombobox';
import { DraggableSoundBar } from './DraggableSoundBar';
import { ignoreRejection } from '../../utils/ignoreRejection';

interface AmbianceSoundsProps {
  userId?: string | null;
}

export function AmbianceSounds({
  userId = null,
}: Readonly<AmbianceSoundsProps>): React.JSX.Element {
  const { send, addMessageHandler, sessionId } = useSocketContext();
  const {
    bars,
    allBars,
    context,
    setContext,
    setBarVolume,
    reset,
    getStatus,
    applyStatus,
    presets,
    savePreset,
    applyPreset,
    loadPresets,
  } = useAmbianceSounds(userId);
  const [presetName, setPresetName] = useState('');
  // The HTML5 dnd backend is mouse-only: on touch devices the drag handle is
  // hidden so it neither blocks the volume gesture nor pretends to work.
  const isMobile = useMediaQuery('(max-width: 48em)');
  const dragEnabled = Boolean(userId) && !isMobile;

  const contexts = [
    'All',
    ...Array.from(new Set(allBars.flatMap((b) => b.sound.contexts ?? []))),
  ].filter(Boolean);

  // Shared drag-and-drop ordering (loads/saves via /get-sound-order + /save-sound-order)
  const {
    orderedItems: orderedBars,
    moveItem,
    handleDragEnd,
  } = useSoundOrder({
    soundType: 'ambianceSounds',
    userId,
    items: bars,
    getFilename: (bar) => bar.sound.filename ?? '',
    context: 'AmbianceSounds',
  });

  // Load presets when user logs in (sound order is loaded inside useSoundOrder)
  useEffect(() => {
    if (userId) {
      queueMicrotask(() => {
        loadPresets().catch(ignoreRejection);
      });
    }
  }, [userId, loadPresets]);

  const handleChange = (filename: string, volume: number) => {
    setBarVolume(filename, volume);
    if (sessionId) {
      // Send the updated status immediately with the new volume
      // to avoid the one-step delay issue
      const currentStatus = getStatus();
      currentStatus[filename] = volume;
      send({
        type: 'ambianceStatusUpdate',
        id: sessionId,
        content: { ambianceStatus: currentStatus },
      });
    }
  };

  const handleReset = () => {
    reset();
    if (sessionId) {
      send({ type: 'ambianceStatusUpdate', id: sessionId, content: { ambianceStatus: {} } });
    }
  };

  const handleSavePreset = () => {
    if (!presetName.trim()) {
      return;
    }
    savePreset(presetName.trim()).catch(ignoreRejection);
    setPresetName('');
  };

  const handleApplyPreset = (name: string | null) => {
    if (name) {
      applyPreset(name);
    }
  };

  const showCreditsForActiveSounds = useCallback(
    (statusData: Record<string, number>) => {
      Object.entries(statusData).forEach(([filename, volume]) => {
        if (volume > 0) {
          const sound = bars.find((s) => s.sound.filename === filename);
          if (sound?.sound?.credit) {
            reportCredit(sound.sound.name, sound.sound.credit);
          }
        }
      });
    },
    [bars]
  );

  const handleAmbianceStatusUpdate = useCallback(
    (ambianceStatus: Record<string, number>) => {
      applyStatus(ambianceStatus);
      showCreditsForActiveSounds(ambianceStatus);
    },
    [applyStatus, showCreditsForActiveSounds]
  );

  const handleStatusRequest = useCallback(
    (statusType: string) => {
      if (statusType === 'ambiance') {
        send({
          type: 'statusResponse',
          id: sessionId,
          content: {
            statusType: 'ambiance',
            statusData: getStatus(),
          },
        });
      }
    },
    [send, sessionId, getStatus]
  );

  const handleStatusResponse = useCallback(
    (statusType: string, statusData: Record<string, number>) => {
      if (statusType === 'ambiance' && statusData) {
        applyStatus(statusData);
        showCreditsForActiveSounds(statusData);
      }
    },
    [applyStatus, showCreditsForActiveSounds]
  );

  const handleAmbianceMessage = useCallback(
    (msg: WsMessage) => {
      if (!msg.content) {
        return;
      }

      const messageHandlers: Record<string, (content: unknown) => void> = {
        ambianceStatusUpdate: (content) => {
          const { ambianceStatus } = content as { ambianceStatus: Record<string, number> };
          handleAmbianceStatusUpdate(ambianceStatus);
        },
        statusRequest: (content) => {
          const { statusType } = content as { statusType: string };
          handleStatusRequest(statusType);
        },
        statusResponse: (content) => {
          const { statusType, statusData } = content as {
            statusType: string;
            statusData: Record<string, number>;
          };
          handleStatusResponse(statusType, statusData);
        },
      };

      dispatchSocketMessage(msg, messageHandlers);
    },
    [handleAmbianceStatusUpdate, handleStatusRequest, handleStatusResponse]
  );

  // Listen for incoming ambiance updates from session peers
  useEffect(() => {
    return addMessageHandler(handleAmbianceMessage);
  }, [addMessageHandler, handleAmbianceMessage]);

  const presetNames = Object.keys(presets);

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
      <Group justify="space-between" align="center" wrap="nowrap" px="xs" mt={isMobile ? 4 : 'xs'}>
        <Text fw={700} size="sm" tt="uppercase" c="dimmed">
          Ambiance Sounds
        </Text>
        <Group gap="xs" wrap="nowrap">
          {/* Count badge hidden on mobile to save space — the title already
              says what the panel is */}
          {!isMobile && (
            <Badge size="sm" variant="light" color="gray">
              {bars.length} {bars.length !== 1 ? ' ambiance sounds' : ' ambiance sound'}
            </Badge>
          )}
          {dragEnabled && (
            <Badge size="sm" variant="light" color="teal">
              Drag enabled
            </Badge>
          )}
        </Group>
      </Group>

      {/* Mobile: all controls on a single line at the top of the panel, the
          sound list takes all the available space below */}
      {isMobile && (
        <Box bg="dark.8" px="xs" py={4}>
          <Group gap={4} wrap="nowrap" style={{ overflowX: 'auto' }}>
            {contexts.length > 1 && (
              <CustomCombobox
                value={context}
                onChange={(v) => setContext(v ?? 'All')}
                data={contexts}
                placeholder="Context"
                size="compact-xs"
              />
            )}
            <Button
              size="compact-xs"
              variant="subtle"
              onClick={handleReset}
              px={6}
              aria-label="Reset"
            >
              <IconRefresh size={14} />
            </Button>
            {userId && (
              <>
                <TextInput
                  size="xs"
                  placeholder="Preset name"
                  value={presetName}
                  onChange={(e) => setPresetName(e.currentTarget.value)}
                  style={{ width: 100, flexShrink: 0 }}
                  onKeyDown={(e) => e.key === 'Enter' && handleSavePreset()}
                />
                <Button
                  size="compact-xs"
                  variant="default"
                  onClick={handleSavePreset}
                  disabled={!presetName.trim()}
                  px={6}
                  aria-label="Save preset"
                >
                  <IconDeviceFloppy size={14} />
                </Button>
                {presetNames.length > 0 && (
                  <CustomCombobox
                    value=""
                    onChange={handleApplyPreset}
                    data={presetNames}
                    placeholder="Load"
                    size="compact-xs"
                  />
                )}
              </>
            )}
          </Group>
        </Box>
      )}

      <ScrollArea px={10} pb={5} style={{ flex: 1 }} type="auto">
        {bars.length === 0 && (
          <Text size="xs" c="dimmed" ta="center" py="sm">
            Loading ambiance sounds…
          </Text>
        )}

        <DndProvider backend={HTML5Backend}>
          <div className="ambiance-sound-grid">
            {orderedBars.map((bar, index) => (
              <DraggableSoundBar
                key={`${bar.sound.filename}-${index}`}
                bar={bar}
                index={index}
                onChange={handleChange}
                moveItem={moveItem}
                onDragEnd={handleDragEnd}
                showDragHandle={dragEnabled}
              />
            ))}
          </div>
        </DndProvider>
      </ScrollArea>

      {!isMobile && (
        <Box bg="dark.8" p="xs">
          <Group justify="space-between" align="center" wrap="wrap" gap="xs">
            <Group gap="xs" wrap="wrap">
              {contexts.length > 1 && (
                <CustomCombobox
                  value={context}
                  onChange={(v) => setContext(v ?? 'All')}
                  data={contexts}
                  placeholder="Context"
                />
              )}
              <Button
                size="xs"
                variant="subtle"
                leftSection={<IconRefresh size={14} />}
                onClick={handleReset}
              >
                Reset
              </Button>
            </Group>

            {userId && (
              <Group gap="xs" wrap="wrap" className="ambiance-preset-controls">
                <TextInput
                  size="xs"
                  placeholder="Preset name"
                  value={presetName}
                  onChange={(e) => setPresetName(e.currentTarget.value)}
                  className="ambiance-preset-input"
                  onKeyDown={(e) => e.key === 'Enter' && handleSavePreset()}
                />
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<IconDeviceFloppy size={14} />}
                  onClick={handleSavePreset}
                  disabled={!presetName.trim()}
                >
                  Save
                </Button>
                {presetNames.length > 0 && (
                  <CustomCombobox
                    value=""
                    onChange={handleApplyPreset}
                    data={presetNames}
                    placeholder="Load preset..."
                  />
                )}
              </Group>
            )}
          </Group>
        </Box>
      )}
    </Stack>
  );
}
