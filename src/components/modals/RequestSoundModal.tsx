import { Button, Modal, Select, Stack, TextInput, Text, Anchor, List } from '@mantine/core';
import { ContextSelector } from '../audio/ContextSelector';
import React, { useState } from 'react';
import { notifications } from '@mantine/notifications';
import { CATEGORY_LABELS, SOUND_CATEGORIES, SOUNDS_TYPE } from './editSoundsShared';
import { apiFetch } from '../../services/api';
import { EP } from '../../services/endpoints';
import type { SoundCategory } from '../../types/sound';
interface RequestSoundModalProps {
  opened: boolean;
  onClose: () => void;
}

export function RequestSoundModal({
  opened,
  onClose,
}: Readonly<RequestSoundModalProps>): React.JSX.Element {
  const [soundName, setSoundName] = useState('');
  const [soundUrl, setSoundUrl] = useState('');
  const [category, setCategory] = useState<SoundCategory>('soundboard');
  const [contexts, setContexts] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!soundName) {
      notifications.show({ message: 'Sound name is required', color: 'red' });
      return;
    }
    if (!soundUrl) {
      notifications.show({ message: 'Sound URL is required', color: 'red' });
      return;
    }
    if (!soundUrl.startsWith('http')) {
      notifications.show({
        message: 'Please enter a valid URL starting with http or https',
        color: 'red',
      });
      return;
    }
    setLoading(true);
    try {
      await apiFetch(EP.requestSound, {
        method: 'POST',
        body: JSON.stringify({
          category: SOUNDS_TYPE[category],
          file: soundName,
          contexts: contexts,
          soundUrl: soundUrl,
        }),
      });
      notifications.show({ message: 'Request submitted!', color: 'teal' });
      setSoundName('');
      setSoundUrl('');
      setCategory('soundboard');
      onClose();
    } catch {
      notifications.show({ message: 'Failed to submit request', color: 'red' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Request a Sound" size="lg">
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          Only sounds with{' '}
          <Anchor href="https://creativecommons.org/" target="_blank" rel="noopener noreferrer">
            Creative Commons licenses
          </Anchor>{' '}
          can be added to this platform.
        </Text>

        <TextInput
          label="Sound name / description"
          placeholder="e.g. tavern ambiance, thunder crack..."
          value={soundName}
          onChange={(e) => setSoundName(e.currentTarget.value)}
          required
        />

        <TextInput
          label="Sound URL (direct link to audio file)"
          placeholder=""
          value={soundUrl}
          onChange={(e) => setSoundUrl(e.currentTarget.value)}
          required
        />

        <Select
          label="Category"
          value={category}
          onChange={(v) => setCategory((v as SoundCategory) ?? 'soundboard')}
          data={SOUND_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] }))}
        />

        <ContextSelector
          value={contexts}
          onChange={setContexts}
          category={category}
          maxDropdownHeight={200}
        />

        <Text size="sm" fw={500} mt="sm">
          Recommended sources for Creative Commons sounds:
        </Text>
        <List size="sm" withPadding>
          <List.Item>
            <Anchor href="https://openverse.org/" target="_blank" rel="noopener noreferrer">
              Openverse
            </Anchor>{' '}
            - Large collection of CC-licensed media
          </List.Item>
          <List.Item>
            <Anchor href="https://pixabay.com/fr/" target="_blank" rel="noopener noreferrer">
              Pixabay
            </Anchor>{' '}
            - Free images, videos, and music
          </List.Item>
          <List.Item>
            <Anchor href="https://freesound.org/" target="_blank" rel="noopener noreferrer">
              Freesound
            </Anchor>{' '}
            - Collaborative database of CC-licensed sounds
          </List.Item>
          <List.Item>
            <Anchor href="https://www.jamendo.com/start" target="_blank" rel="noopener noreferrer">
              Jamendo
            </Anchor>{' '}
            - Free music platform
          </List.Item>
        </List>

        <Button onClick={handleSubmit} loading={loading} mt="md">
          Submit Request
        </Button>
      </Stack>
    </Modal>
  );
}
