import {
  Button,
  Loader,
  Modal,
  Stack,
  Switch,
  Text,
  Group,
  Badge,
  TextInput,
  FileInput,
} from '@mantine/core';
import { CustomCombobox } from '../audio/CustomCombobox';
import { ContextSelector } from '../audio/ContextSelector';
import { useState } from 'react';
import type React from 'react';
import { notifications } from '@mantine/notifications';
import { IconPlayerPlay, IconPlayerPause, IconPlayerStop, IconSearch } from '@tabler/icons-react';
import type { SoundCategory } from '../../types/sound';
import {
  SOUNDS_TYPE,
  BACKGROUND_INTENSITY_OPTIONS,
  type SoundEdit,
  type BackendSound,
} from './editSoundsShared';
import { useEditSoundsBase } from '../../hooks/useEditSoundsBase';

interface ServerEditSoundsModalProps {
  readonly opened: boolean;
  readonly onClose: () => void;
  readonly onAddSound?: () => void;
  readonly userId?: string | null;
}

export function ServerEditSoundsModal({
  opened,
  onClose,
  onAddSound,
}: Readonly<ServerEditSoundsModalProps>): React.JSX.Element {
  const [saving, setSaving] = useState(false);
  const [imageFileEdits, setImageFileEdits] = useState<Record<string, File | string>>({});
  const [currentImages, setCurrentImages] = useState<Record<string, string>>({});
  const [backgroundTuples, setBackgroundTuples] = useState<Record<string, [string, string][]>>({});

  const parseRawContexts = (contexts: unknown[]): [string, string][] => {
    return contexts.flatMap((c) => {
      if (Array.isArray(c) && c.length >= 2) {
        return [[String(c[0]), String(c[1])] as [string, string]];
      }
      if (typeof c === 'string') {
        const m = /^\(([^,]+),\s*([^)]+)\)$/.exec(c);
        if (m) {
          return [[m[1].trim(), m[2].trim()] as [string, string]];
        }
      }
      return [];
    });
  };

  const {
    sounds,
    edits,
    contextEdits,
    creditEdits,
    setCreditEdits,
    selectedCategory,
    setSelectedCategory,
    loading,
    searchTerm,
    setSearchTerm,
    editingSoundId,
    setEditingSoundId,
    currentlyPlaying,
    isPlaying,
    filteredSounds,
    handleToggle,
    handlePlayPause,
    handleStop,
    handleContextChange,
  } = useEditSoundsBase({
    opened,
    initialCategory: 'ambiance',
    buildFetchUrl: (cat) => `/${SOUNDS_TYPE[cat]}`,
    onSoundsLoaded: (_mapped, rawData) => {
      const images: Record<string, string> = {};
      const initTuples: Record<string, [string, string][]> = {};

      (rawData as BackendSound[]).forEach((sound) => {
        if (sound.imageFile || sound.image_file) {
          images[sound.filename] = sound.imageFile || sound.image_file || '';
        }
        if (Array.isArray(sound.contexts) && sound.contexts.length > 0) {
          const parsed = parseRawContexts(sound.contexts);
          if (parsed.length > 0) {
            initTuples[sound.filename] = parsed;
          }
        }
      });

      setCurrentImages(images);
      setBackgroundTuples(initTuples);
    },
  });

  const getFinalContexts = (sound: SoundEdit): [string, string][] | string[] => {
    if (selectedCategory === 'background') {
      return backgroundTuples[sound.filename] ?? parseRawContexts(sound.contexts ?? []);
    }
    return contextEdits[sound.filename] ?? sound.contexts ?? [];
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const soundsType = SOUNDS_TYPE[selectedCategory];

      // Check if we have any file uploads
      const hasFileUploads = Object.values(imageFileEdits).some((edit) => edit instanceof File);

      if (hasFileUploads) {
        // Use FormData for file uploads
        const formData = new FormData();
        formData.append('soundsType', soundsType);

        // Add sounds data as JSON
        const updatedSounds = sounds.map((s) => ({
          ...s,
          display_name: s.display_name || s.name || s.filename,
          isEnabled: edits[s.filename] ?? s.isEnabled ?? true,
          contexts: getFinalContexts(s),
          credit: creditEdits[s.filename] ?? s.credit ?? '',
          ...(imageFileEdits[s.filename] && typeof imageFileEdits[s.filename] === 'string'
            ? { imageFile: imageFileEdits[s.filename] }
            : {}),
        }));
        formData.append('sounds', JSON.stringify(updatedSounds));

        // Add file uploads and create mapping
        const fileMapping = {};
        Object.entries(imageFileEdits).forEach(([filename, fileEdit], index) => {
          if (fileEdit instanceof File) {
            // Use index as part of filename to avoid conflicts
            const fieldName = 'imageFiles';
            const uniqueFilename = `upload_${index}_${fileEdit.name}`;
            formData.append(fieldName, fileEdit, uniqueFilename);
            // Store the mapping
            fileMapping[uniqueFilename] = filename;
          }
        });

        // Add the mapping as JSON
        formData.append('fileMapping', JSON.stringify(fileMapping));

        const response = await fetch('/update-main-playlist', {
          method: 'POST',
          credentials: 'include',
          body: formData,
        });

        if (!response.ok) {
          throw new Error('Failed to update main playlist');
        }
      } else {
        // No file uploads, use JSON
        const updatedSounds = sounds.map((s) => ({
          ...s,
          display_name: s.display_name || s.name || s.filename,
          isEnabled: edits[s.filename] ?? s.isEnabled ?? true,
          contexts: getFinalContexts(s),
          credit: creditEdits[s.filename] ?? s.credit ?? '',
          ...(imageFileEdits[s.filename] && typeof imageFileEdits[s.filename] === 'string'
            ? { imageFile: imageFileEdits[s.filename] }
            : {}),
        }));

        const response = await fetch('/update-main-playlist', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ soundsType, sounds: updatedSounds }),
        });

        if (!response.ok) {
          throw new Error('Failed to update main playlist');
        }
      }

      notifications.show({ message: 'Server sounds updated successfully!', color: 'teal' });
      window.dispatchEvent(new Event('soundsUpdated'));
      onClose();
    } catch (error: unknown) {
      notifications.show({
        message: `Failed to save: ${error instanceof Error ? error.message : 'Unknown error'}`,
        color: 'red',
      });
    } finally {
      setSaving(false);
    }
  };

  const renderContextEditor = (sound: SoundEdit, currentContexts: string[]) => {
    if (selectedCategory === 'background') {
      const tuples: [string, string][] =
        backgroundTuples[sound.filename] ?? parseRawContexts(sound.contexts ?? []);
      const setTuples = (updated: [string, string][]) =>
        setBackgroundTuples((prev) => ({ ...prev, [sound.filename]: updated }));

      return (
        <Stack gap="xs" mt="xs">
          <Text size="xs" c="dimmed" fw={500}>
            Background contexts
          </Text>
          {tuples.map(([intensity, ctx], i) => (
            <Group key={i} gap="xs" align="flex-end" wrap="nowrap">
              <CustomCombobox
                value={intensity || BACKGROUND_INTENSITY_OPTIONS[0]}
                onChange={(v) => {
                  const next = tuples.map((t, j): [string, string] =>
                    j === i ? [v || '', t[1]] : t
                  );
                  setTuples(next);
                }}
                data={BACKGROUND_INTENSITY_OPTIONS}
                placeholder="Intensity"
                width={140}
              />
              <TextInput
                placeholder="context"
                value={ctx}
                style={{ flex: 1 }}
                onChange={(e) => {
                  const val = e.currentTarget.value;
                  const next = tuples.map((t, j): [string, string] => (j === i ? [t[0], val] : t));
                  setTuples(next);
                }}
              />
              <Button
                size="xs"
                variant="subtle"
                color="red"
                onClick={() => setTuples(tuples.filter((_, j) => j !== i))}
              >
                ✕
              </Button>
            </Group>
          ))}
          <Button
            size="xs"
            variant="light"
            onClick={() => setTuples([...tuples, [BACKGROUND_INTENSITY_OPTIONS[0], '']])}
          >
            + Add context
          </Button>
        </Stack>
      );
    }

    return (
      <ContextSelector
        value={currentContexts}
        onChange={(newContexts) => handleContextChange(sound.filename, newContexts)}
        category={selectedCategory}
      />
    );
  };

  const renderSoundItem = (sound: SoundEdit) => {
    const enabled = edits[sound.filename] ?? sound.isEnabled ?? true;
    const currentContexts = contextEdits[sound.filename] ?? sound.contexts ?? [];
    const currentCredit = creditEdits[sound.filename] ?? sound.credit ?? '';
    const isEditing = editingSoundId === sound.id;

    return (
      <Stack
        key={sound.filename}
        gap="sm"
        style={{
          border: '1px solid var(--mantine-color-dark-4)',
          padding: '0.75rem',
          borderRadius: 'var(--mantine-radius-sm)',
        }}
      >
        <Group justify="space-between" wrap="nowrap">
          <Switch
            label={sound.name}
            checked={enabled}
            onChange={(e) => handleToggle(sound.filename, e.currentTarget.checked)}
            size="sm"
            style={{ flex: 1 }}
          />
          <Button
            size="xs"
            variant={isEditing ? 'filled' : 'outline'}
            onClick={() => setEditingSoundId(isEditing ? null : String(sound.id))}
          >
            {isEditing ? 'Done' : 'Edit'}
          </Button>
        </Group>

        {/* Display current contexts outside of edit mode */}
        {!isEditing &&
          selectedCategory === 'background' &&
          (() => {
            const tuples =
              backgroundTuples[sound.filename] ?? parseRawContexts(sound.contexts ?? []);
            return tuples.length > 0 ? (
              <Group gap="xs" wrap="wrap" align="center">
                <Text size="xs" c="dimmed">
                  Contexts:
                </Text>
                {tuples.map(([intensity, ctx], i) => (
                  <Badge key={i} variant="light" size="sm" c="blue">
                    {intensity}, {ctx}
                  </Badge>
                ))}
              </Group>
            ) : null;
          })()}

        {!isEditing && selectedCategory !== 'background' && currentContexts.length > 0 && (
          <Group gap="xs" wrap="wrap" align="center">
            <Text size="xs" c="dimmed">
              Contexts:
            </Text>
            {currentContexts.map((ctx, i) => {
              const label = Array.isArray(ctx) ? (ctx as string[]).join(', ') : String(ctx);
              return (
                <Badge key={i} variant="light" size="sm" c="blue">
                  {label}
                </Badge>
              );
            })}
          </Group>
        )}

        {isEditing && (
          <Stack gap="xs">
            {renderContextEditor(sound, currentContexts)}

            <TextInput
              placeholder="Credit (optional)"
              value={currentCredit}
              onChange={(e) =>
                setCreditEdits((prev) => ({ ...prev, [sound.filename]: e.currentTarget.value }))
              }
              mt="xs"
            />

            {selectedCategory === 'ambiance' && (
              <FileInput
                label="Upload image"
                placeholder="Select image file"
                accept="image/*"
                onChange={(file) => {
                  if (file) {
                    setImageFileEdits((prev) => ({ ...prev, [sound.filename]: file }));
                  }
                }}
                mt="xs"
              />
            )}
          </Stack>
        )}

        <Group gap="xs">
          <Button
            size="xs"
            variant="subtle"
            leftSection={
              currentlyPlaying === sound.filename && isPlaying ? (
                <IconPlayerPause size={14} />
              ) : (
                <IconPlayerPlay size={14} />
              )
            }
            onClick={() => handlePlayPause(sound.filename)}
            disabled={!sound.filename}
          >
            {currentlyPlaying === sound.filename && isPlaying ? 'Pause' : 'Play'}
          </Button>
          <Button
            size="xs"
            variant="subtle"
            leftSection={<IconPlayerStop size={14} />}
            onClick={() => handleStop(sound.filename)}
            disabled={currentlyPlaying !== sound.filename}
          >
            Stop
          </Button>
        </Group>

        {selectedCategory === 'ambiance' && currentImages[sound.filename] && (
          <Group gap="xs">
            <Text size="xs">Current Image:</Text>
            <img
              src={`/assets/images/backgrounds/${currentImages[sound.filename]}`}
              alt="Background"
              style={{ maxWidth: '100px', maxHeight: '60px', objectFit: 'cover' }}
            />
          </Group>
        )}

        {sound.credit?.trim() && (
          <Text
            size="xs"
            c="dimmed"
            fs="italic"
            dangerouslySetInnerHTML={{ __html: sound.credit }}
          />
        )}
      </Stack>
    );
  };

  const renderGrid = () => {
    if (loading) {
      return <Loader size="sm" />;
    }
    if (filteredSounds.length === 0) {
      return <Text c="dimmed">No sounds found matching your search.</Text>;
    }
    return (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
          gap: '0.75rem',
          flex: 1,
          overflowY: 'auto',
          minHeight: 0,
          paddingRight: '0.25rem',
        }}
      >
        {filteredSounds.map((sound) => renderSoundItem(sound))}
      </div>
    );
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Edit Server Sounds (Admin)"
      size="90%"
      styles={{
        content: { display: 'flex', flexDirection: 'column', height: '90vh' },
        body: {
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          overflow: 'hidden',
          paddingBottom: '1rem',
        },
      }}
    >
      <Stack gap="sm" style={{ flex: 1, overflow: 'hidden', minHeight: 0 }}>
        <CustomCombobox
          value={selectedCategory}
          onChange={(v) => setSelectedCategory((v as SoundCategory) ?? 'ambiance')}
          data={['background', 'ambiance', 'soundboard']}
          placeholder="Select category"
          size="md"
          width="100%"
        />
        <TextInput
          placeholder="Search sounds..."
          leftSection={<IconSearch size={16} />}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.currentTarget.value)}
        />
        {renderGrid()}
        <Group gap="sm" mt="xs">
          <Button
            onClick={handleSave}
            loading={saving}
            disabled={
              Object.keys(edits).length === 0 &&
              Object.keys(contextEdits).length === 0 &&
              Object.keys(creditEdits).length === 0 &&
              Object.keys(imageFileEdits).length === 0
            }
          >
            Save Changes
          </Button>
          {onAddSound && (
            <Button variant="outline" color="green" onClick={onAddSound}>
              Add New Sound
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  );
}
