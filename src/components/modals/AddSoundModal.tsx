import { Button, FileInput, Image, Modal, Select, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import type React from 'react';
import { notifications } from '@mantine/notifications';
import { ContextSelector } from '../audio/ContextSelector';
import { CATEGORY_LABELS, SOUND_CATEGORIES, SOUNDS_TYPE } from './editSoundsShared';
import { apiUpload, ApiError } from '../../services/api';
import { EP } from '../../services/endpoints';
import type { SoundCategory } from '../../types/sound';

interface AddSoundModalProps {
  readonly opened: boolean;
  readonly onClose: () => void;
  readonly onAdded: () => void;
}

const CATEGORY_TO_UI: Record<string, SoundCategory> = {
  backgroundMusic: 'background',
  ambianceSounds: 'ambiance',
  soundboard: 'soundboard',
};

export function AddSoundModal({ opened, onClose, onAdded }: AddSoundModalProps): React.JSX.Element {
  const [displayName, setDisplayName] = useState('');
  const [category, setCategory] = useState('soundboard');
  const [credit, setCredit] = useState('');
  const [contexts, setContexts] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // (Re)build the object URL in the change handler (no setState inside an effect)
  const handleImageChange = (f: File | null) => {
    setImageFile(f);
    setImagePreview((prev) => {
      if (prev) {
        URL.revokeObjectURL(prev);
      }
      return f ? URL.createObjectURL(f) : null;
    });
  };

  const isAmbiance = category === 'ambianceSounds';
  const showContexts = category === 'ambianceSounds' || category === 'backgroundMusic';

  const handleSubmit = async () => {
    if (!file || !displayName) {
      notifications.show({ message: 'Name and file are required', color: 'red' });
      return;
    }
    setLoading(true);
    const formData = new FormData();
    formData.append('file', file);
    if (imageFile) {
      formData.append('imageFile', imageFile);
    }
    formData.append('display_name', displayName);
    formData.append('category', category);
    formData.append('credit', credit);
    formData.append('contexts', JSON.stringify(contexts));

    try {
      try {
        await apiUpload(EP.addSound, formData);
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          const errorData = err.json() as { error?: string } | null;
          throw new Error(errorData?.error || `HTTP ${err.status}`);
        }
        throw err;
      }
      notifications.show({ message: 'Sound added successfully', color: 'teal' });
      setDisplayName('');
      setCredit('');
      setContexts([]);
      setFile(null);
      handleImageChange(null);
      onAdded();
      onClose();
    } catch (error: unknown) {
      notifications.show({
        message: `Failed to upload sound: ${error instanceof Error ? error.message : 'Unknown error'}`,
        color: 'red',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Add New Sound" size="lg">
      <Stack gap="sm">
        <TextInput
          label="Display Name"
          value={displayName}
          onChange={(e) => setDisplayName(e.currentTarget.value)}
          required
        />
        <Select
          label="Category"
          value={category}
          onChange={(v) => setCategory(v ?? 'soundboard')}
          data={SOUND_CATEGORIES.map((c) => ({ value: SOUNDS_TYPE[c], label: CATEGORY_LABELS[c] }))}
          required
        />
        {showContexts && (
          <ContextSelector
            value={contexts}
            onChange={setContexts}
            category={CATEGORY_TO_UI[category]}
            placeholder="Contexts (e.g. storm, tavern)..."
          />
        )}
        {isAmbiance && (
          <>
            <FileInput
              label="Ambiance image (optional)"
              accept="image/*"
              value={imageFile}
              onChange={handleImageChange}
              placeholder="Pick an image shown with this ambiance"
            />
            {imagePreview && (
              <Stack gap={4}>
                <Text size="xs" c="dimmed">
                  Preview
                </Text>
                <Image
                  src={imagePreview}
                  alt="Ambiance preview"
                  radius="sm"
                  mah={160}
                  fit="contain"
                />
              </Stack>
            )}
          </>
        )}
        <TextInput
          label="Credit"
          value={credit}
          onChange={(e) => setCredit(e.currentTarget.value)}
        />
        <FileInput label="Audio File" accept="audio/*" value={file} onChange={setFile} required />
        <Button onClick={handleSubmit} loading={loading}>
          Upload
        </Button>
      </Stack>
    </Modal>
  );
}
