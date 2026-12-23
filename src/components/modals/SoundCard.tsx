import {
  Badge,
  Button,
  FileInput,
  Group,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
} from '@mantine/core';
import {
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconX,
} from '@tabler/icons-react';
import type React from 'react';
import { ContextSelector } from '../audio/ContextSelector';
import { sanitizeCreditHtml } from '../../utils/sanitizeHtml';
import type { SoundCategory } from '../../types/sound';
import { BACKGROUND_INTENSITY_OPTIONS, type SoundEdit } from './editSoundsShared';

export type LibraryMode = 'user' | 'admin';

export interface SoundCardProps {
  readonly sound: SoundEdit;
  readonly mode: LibraryMode;
  readonly category: SoundCategory;
  readonly enabled: boolean;
  readonly isEditing: boolean;
  readonly isCurrent: boolean;
  readonly isPlaying: boolean;
  /** ambiance thumbnail URL (admin mode) */
  readonly imageUrl?: string;
  /** current credit value while editing (admin mode) */
  readonly credit: string;
  /** background [intensity, context] tuples */
  readonly backgroundTuples: [string, string][];
  /** plain contexts for badge display */
  readonly contextBadges: string[];
  readonly onToggle: (enabled: boolean) => void;
  readonly onToggleEdit: () => void;
  readonly onPlayPause: () => void;
  readonly onStop: () => void;
  readonly onContextsChange: (contexts: string[]) => void;
  readonly onTuplesChange: (tuples: [string, string][]) => void;
  readonly onCreditChange: (credit: string) => void;
  readonly onImageFileChange: (file: File | null) => void;
}

function ContextBadges({ labels }: Readonly<{ labels: string[] }>): React.JSX.Element | null {
  if (labels.length === 0) {
    return null;
  }
  return (
    <Group gap="xs" wrap="wrap" align="center">
      {labels.map((label) => (
        <Badge key={label} size="xs" variant="light" color="gray">
          {label}
        </Badge>
      ))}
    </Group>
  );
}

function BackgroundTupleEditor({
  tuples,
  onChange,
}: Readonly<{
  tuples: [string, string][];
  onChange: (tuples: [string, string][]) => void;
}>): React.JSX.Element {
  return (
    <Stack gap="xs" mt="xs">
      <Text size="xs" c="dimmed" fw={500}>
        Background contexts
      </Text>
      {tuples.map(([intensity, ctx], i) => (
        // NOSONAR S6479 — editable list of value tuples with no natural ID:
        // inputs are fully controlled, so the index key is safe here and a
        // content-based key would remount the input on every keystroke.
        <Group key={i} gap="xs" align="flex-end" wrap="nowrap">
          <Select
            data={BACKGROUND_INTENSITY_OPTIONS}
            value={intensity || BACKGROUND_INTENSITY_OPTIONS[0]}
            onChange={(v) =>
              onChange(tuples.map((t, j): [string, string] => (j === i ? [v || '', t[1]] : t)))
            }
            w={110}
            size="xs"
            allowDeselect={false}
          />
          <TextInput
            placeholder="context"
            value={ctx}
            style={{ flex: 1 }}
            size="xs"
            onChange={(e) => {
              const val = e.currentTarget.value;
              onChange(tuples.map((t, j): [string, string] => (j === i ? [t[0], val] : t)));
            }}
          />
          <Button
            size="xs"
            variant="subtle"
            color="red"
            px={4}
            aria-label="Remove context"
            onClick={() => onChange(tuples.filter((_, j) => j !== i))}
          >
            <IconX size={14} />
          </Button>
        </Group>
      ))}
      <Button
        size="xs"
        variant="light"
        leftSection={<IconPlus size={14} />}
        onClick={() => onChange([...tuples, [BACKGROUND_INTENSITY_OPTIONS[0], '']])}
      >
        Add context
      </Button>
    </Stack>
  );
}

export function SoundCard({
  sound,
  mode,
  category,
  enabled,
  isEditing,
  isCurrent,
  isPlaying,
  imageUrl,
  credit,
  backgroundTuples,
  contextBadges,
  onToggle,
  onToggleEdit,
  onPlayPause,
  onStop,
  onContextsChange,
  onTuplesChange,
  onCreditChange,
  onImageFileChange,
}: Readonly<SoundCardProps>): React.JSX.Element {
  const isAdmin = mode === 'admin';
  const isBackground = category === 'background';

  // Split from a nested ternary (S3358) and to keep SoundCard's cognitive
  // complexity under the threshold (S3776).
  const readOnlyBadges = isBackground ? (
    <ContextBadges labels={backgroundTuples.map(([i, c]) => `${i}, ${c}`)} />
  ) : (
    <ContextBadges labels={contextBadges} />
  );

  const editingFields = (
    <Stack gap="xs">
      {isBackground ? (
        <BackgroundTupleEditor tuples={backgroundTuples} onChange={onTuplesChange} />
      ) : (
        <ContextSelector value={contextBadges} onChange={onContextsChange} category={category} />
      )}
      {isAdmin && (
        <>
          <TextInput
            placeholder="Credit (optional)"
            value={credit}
            onChange={(e) => onCreditChange(e.currentTarget.value)}
            size="xs"
            mt="xs"
          />
          {category === 'ambiance' && (
            <FileInput
              label="Upload image"
              placeholder="Select image file"
              accept="image/*"
              onChange={onImageFileChange}
              size="xs"
              mt="xs"
            />
          )}
        </>
      )}
    </Stack>
  );

  return (
    <Stack
      gap="sm"
      style={{
        border: '1px solid var(--mantine-color-dark-4)',
        padding: '0.6rem',
        borderRadius: 'var(--mantine-radius-sm)',
      }}
    >
      <Group justify="space-between" wrap="nowrap" align="center">
        {imageUrl && (
          <img
            src={imageUrl}
            alt=""
            style={{
              width: 48,
              height: 36,
              objectFit: 'cover',
              borderRadius: 'var(--mantine-radius-sm)',
              flexShrink: 0,
            }}
          />
        )}
        <Switch
          label={sound.name}
          checked={enabled}
          onChange={(e) => onToggle(e.currentTarget.checked)}
          size="sm"
          style={{ flex: 1, minWidth: 0 }}
        />
      </Group>

      {isEditing ? editingFields : readOnlyBadges}

      <Group gap="xs" justify="space-between" wrap="nowrap">
        <Group gap="xs" wrap="nowrap">
          <Button
            size="xs"
            variant={isCurrent && isPlaying ? 'filled' : 'subtle'}
            color={isCurrent && isPlaying ? 'teal' : 'gray'}
            aria-pressed={isCurrent && isPlaying}
            leftSection={
              isCurrent && isPlaying ? <IconPlayerPause size={14} /> : <IconPlayerPlay size={14} />
            }
            onClick={onPlayPause}
            disabled={!sound.filename}
          >
            {isCurrent && isPlaying ? 'Pause' : 'Play'}
          </Button>
          <Button
            size="xs"
            variant={isCurrent ? 'light' : 'subtle'}
            color="red"
            leftSection={<IconPlayerStop size={14} />}
            onClick={onStop}
            disabled={!isCurrent}
          >
            Stop
          </Button>
        </Group>
        {/* Edit/Done lives in the bottom-right corner so long sound titles in the
            header switch never squeeze it out of view. */}
        <Button size="xs" variant={isEditing ? 'filled' : 'outline'} onClick={onToggleEdit}>
          {isEditing ? 'Done' : 'Edit'}
        </Button>
      </Group>

      {sound.credit?.trim() && (
        <Text
          size="xs"
          c="dimmed"
          fs="italic"
          dangerouslySetInnerHTML={{ __html: sanitizeCreditHtml(sound.credit) }}
        />
      )}
    </Stack>
  );
}
