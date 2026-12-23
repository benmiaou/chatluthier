import { Button, Group, Loader, Modal, Stack, Tabs, Text, TextInput } from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import type React from 'react';
import { notifications } from '@mantine/notifications';
import { apiFetch, apiUpload } from '../../services/api';
import { EP, withQuery } from '../../services/endpoints';
import type { SoundCategory } from '../../types/sound';
import { useEditSoundsBase } from '../../hooks/useEditSoundsBase';
import { SoundCard, type LibraryMode } from './SoundCard';
import {
  CATEGORY_LABELS,
  ENDPOINT,
  SOUNDS_TYPE,
  SOUND_CATEGORIES,
  parseRawContexts,
  type BackendSound,
  type SoundEdit,
} from './editSoundsShared';

interface SoundLibraryModalProps {
  readonly opened: boolean;
  readonly onClose: () => void;
  readonly mode: LibraryMode;
  /** initial category (defaults to ambiance) */
  readonly category?: SoundCategory;
  readonly userId?: string | null;
  /** admin only: opens the add-sound modal */
  readonly onAddSound?: () => void;
}

/**
 * Unified sound library editor.
 * - mode 'user': per-user overrides saved via /update-user-sounds-batch (dirty only)
 * - mode 'admin': full category rewrite via /update-main-playlist (JSON or FormData
 *   when images are uploaded), plus credit and image editing
 */
export function SoundLibraryModal({
  opened,
  onClose,
  mode,
  category,
  userId,
  onAddSound,
}: Readonly<SoundLibraryModalProps>): React.JSX.Element {
  const isAdmin = mode === 'admin';
  const [saving, setSaving] = useState(false);
  const [backgroundTuples, setBackgroundTuples] = useState<Record<string, [string, string][]>>({});
  // user mode: background tuples are only sent for sounds actually edited
  const [dirtyBackground, setDirtyBackground] = useState<Set<string>>(new Set());
  const [imageFileEdits, setImageFileEdits] = useState<Record<string, File | string>>({});
  const [currentImages, setCurrentImages] = useState<Record<string, string>>({});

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
    initialCategory: category ?? 'ambiance',
    buildFetchUrl: (cat) => {
      if (isAdmin) {
        return `/${SOUNDS_TYPE[cat]}`;
      }
      if (userId) {
        return withQuery(ENDPOINT[cat], { userId });
      }
      return ENDPOINT[cat];
    },
    onSoundsLoaded: (_mapped, rawData) => {
      const images: Record<string, string> = {};
      const tuples: Record<string, [string, string][]> = {};
      (rawData as BackendSound[]).forEach((sound) => {
        const image = sound.imageFile || sound.image_file;
        if (image) {
          images[sound.filename] = image;
        }
        if (Array.isArray(sound.contexts) && sound.contexts.length > 0) {
          const parsed = parseRawContexts(sound.contexts);
          if (parsed.length > 0) {
            tuples[sound.filename] = parsed;
          }
        }
      });
      setCurrentImages(images);
      setBackgroundTuples(tuples);
      setDirtyBackground(new Set());
    },
  });

  const getFinalContexts = (sound: SoundEdit): [string, string][] | string[] => {
    if (selectedCategory === 'background') {
      return backgroundTuples[sound.filename] ?? parseRawContexts(sound.contexts ?? []);
    }
    return contextEdits[sound.filename] ?? sound.contexts ?? [];
  };

  const dirtyCount = useMemo(() => {
    let count = Object.keys(edits).length + Object.keys(contextEdits).length;
    if (isAdmin) {
      count += Object.keys(creditEdits).length + Object.keys(imageFileEdits).length;
    } else {
      count += dirtyBackground.size;
    }
    return count;
  }, [edits, contextEdits, creditEdits, imageFileEdits, dirtyBackground, isAdmin]);

  const saveUserOverrides = async () => {
    const soundsType = SOUNDS_TYPE[selectedCategory];
    const changes: Array<{ filename: string; isEnabled?: boolean; contexts?: unknown }> = [];

    if (selectedCategory === 'background') {
      // Only save sounds the user actually changed (toggled or edited contexts)
      const dirtySet = new Set([...Object.keys(edits), ...dirtyBackground]);
      dirtySet.forEach((filename) => {
        const tuples = backgroundTuples[filename];
        changes.push({
          filename,
          ...(edits[filename] !== undefined ? { isEnabled: edits[filename] } : {}),
          ...(tuples ? { contexts: tuples } : {}),
        });
      });
    } else {
      Object.entries(edits).forEach(([filename, isEnabled]) => {
        changes.push({ filename, isEnabled, contexts: contextEdits[filename] });
      });
      Object.entries(contextEdits).forEach(([filename, contexts]) => {
        if (edits[filename] === undefined) {
          changes.push({ filename, contexts });
        }
      });
    }

    /* istanbul ignore else -- Save is disabled at dirtyCount 0 and any dirty state yields >= 1 change */
    if (changes.length > 0) {
      await apiFetch(EP.updateUserSoundsBatch, {
        method: 'POST',
        body: JSON.stringify({ userId, soundsType, changes }),
      });
    }
  };

  const saveServerPlaylist = async () => {
    const soundsType = SOUNDS_TYPE[selectedCategory];
    const updatedSounds = sounds.map((s) => ({
      ...s,
      display_name: s.display_name || s.name || s.filename,
      isEnabled: edits[s.filename] ?? s.isEnabled ?? true,
      contexts: getFinalContexts(s),
      credit: creditEdits[s.filename] ?? s.credit ?? '',
      .../* istanbul ignore next -- imageFileEdits only ever holds File objects from the UI */
      (imageFileEdits[s.filename] && typeof imageFileEdits[s.filename] === 'string'
        ? { imageFile: imageFileEdits[s.filename] }
        : {}),
    }));

    const hasFileUploads = Object.values(imageFileEdits).some((edit) => edit instanceof File);

    if (hasFileUploads) {
      // FormData for file uploads
      const formData = new FormData();
      formData.append('soundsType', soundsType);
      formData.append('sounds', JSON.stringify(updatedSounds));

      const fileMapping: Record<string, string> = {};
      Object.entries(imageFileEdits).forEach(([filename, fileEdit], index) => {
        /* istanbul ignore else -- imageFileEdits only contains File objects */
        if (fileEdit instanceof File) {
          const uniqueFilename = `upload_${index}_${fileEdit.name}`;
          formData.append('imageFiles', fileEdit, uniqueFilename);
          fileMapping[uniqueFilename] = filename;
        }
      });
      formData.append('fileMapping', JSON.stringify(fileMapping));

      await apiUpload(EP.updateMainPlaylist, formData);
    } else {
      await apiFetch(EP.updateMainPlaylist, {
        method: 'POST',
        body: JSON.stringify({ soundsType, sounds: updatedSounds }),
      });
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (isAdmin) {
        await saveServerPlaylist();
        notifications.show({ message: 'Server sounds updated successfully!', color: 'teal' });
      } else {
        await saveUserOverrides();
        notifications.show({ message: 'Saved!', color: 'teal' });
      }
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
          gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
          gap: '0.5rem',
          flex: 1,
          overflowY: 'auto',
          minHeight: 0,
          paddingRight: '0.25rem',
        }}
      >
        {filteredSounds.map((sound) => {
          const imageFile = currentImages[sound.filename] ?? sound.imageFile;
          return (
            <SoundCard
              key={sound.filename}
              sound={sound}
              mode={mode}
              category={selectedCategory}
              enabled={edits[sound.filename] ?? sound.isEnabled ?? true}
              isEditing={editingSoundId === sound.id}
              isCurrent={currentlyPlaying === sound.filename}
              isPlaying={isPlaying}
              imageUrl={
                selectedCategory === 'ambiance' && imageFile
                  ? `/assets/images/backgrounds/${imageFile}`
                  : undefined
              }
              credit={creditEdits[sound.filename] ?? sound.credit ?? ''}
              backgroundTuples={
                backgroundTuples[sound.filename] ?? parseRawContexts(sound.contexts ?? [])
              }
              contextBadges={(contextEdits[sound.filename] ?? sound.contexts ?? []).map((c) =>
                Array.isArray(c) ? (c as string[]).join(', ') : String(c)
              )}
              onToggle={(enabled) => handleToggle(sound.filename, enabled)}
              onToggleEdit={() =>
                setEditingSoundId(editingSoundId === sound.id ? null : String(sound.id))
              }
              onPlayPause={() => handlePlayPause(sound.filename)}
              onStop={() => handleStop(sound.filename)}
              onContextsChange={(contexts) => handleContextChange(sound.filename, contexts)}
              onTuplesChange={(tuples) => {
                setBackgroundTuples((prev) => ({ ...prev, [sound.filename]: tuples }));
                if (!isAdmin) {
                  setDirtyBackground((prev) => new Set(prev).add(sound.filename));
                }
              }}
              onCreditChange={(credit) =>
                setCreditEdits((prev) => ({ ...prev, [sound.filename]: credit }))
              }
              onImageFileChange={(file) => {
                if (file) {
                  setImageFileEdits((prev) => ({ ...prev, [sound.filename]: file }));
                }
              }}
            />
          );
        })}
      </div>
    );
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={isAdmin ? 'Edit Server Sounds (Admin)' : 'Edit My Sounds'}
      size="95%"
      styles={{
        content: { display: 'flex', flexDirection: 'column', height: '92vh' },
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
        {/* Tabs (not SegmentedControl) with a wrapping list: labels stay fully visible
            on narrow screens instead of being clipped under the search bar. */}
        <Tabs value={selectedCategory} onChange={(v) => setSelectedCategory(v as SoundCategory)}>
          <Tabs.List styles={{ list: { flexWrap: 'wrap', rowGap: '0.25rem' } }}>
            {SOUND_CATEGORIES.map((c) => (
              <Tabs.Tab key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>
        <Group gap="sm" wrap="nowrap" align="center">
          <TextInput
            placeholder="Search sounds..."
            leftSection={<IconSearch size={16} />}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.currentTarget.value)}
            style={{ flex: 1 }}
          />
          <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
            {filteredSounds.length} sound{filteredSounds.length === 1 ? '' : 's'}
          </Text>
        </Group>
        {renderGrid()}
        <Group
          gap="sm"
          mt="xs"
          justify="space-between"
          style={{ borderTop: '1px solid var(--mantine-color-dark-4)', paddingTop: '0.75rem' }}
        >
          <Button onClick={handleSave} loading={saving} disabled={saving || dirtyCount === 0}>
            Save changes{dirtyCount > 0 ? ` (${dirtyCount})` : ''}
          </Button>
          {isAdmin && onAddSound && (
            <Button variant="outline" color="green" onClick={onAddSound}>
              Add New Sound
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  );
}
