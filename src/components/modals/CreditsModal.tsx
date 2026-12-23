import { Modal, Stack, Text, Group, Tabs, rem } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { apiFetch } from '../../services/api';
import { EP } from '../../services/endpoints';

import { IconMusic, IconCloud, IconSpeakerphone } from '@tabler/icons-react';
import React, { useEffect, useState } from 'react';
import { sanitizeCreditHtml } from '../../utils/sanitizeHtml';
import { ignoreRejection } from '../../utils/ignoreRejection';

interface CreditsModalProps {
  opened: boolean;

  onClose: () => void;
}

interface CreditEntry {
  name: string;

  credit: string;

  creditUrl?: string;

  category: string;
}

interface SoundEntry {
  name?: string;

  display_name?: string;

  filename?: string;

  credit?: string;

  creditUrl?: string;
}

/**
 * One credit card: name, sanitized credit HTML and optional source link.
 * Desktop keeps the historical layout (fixed 200px name column, source
 * indented by 210px). Mobile stacks name/credit/source vertically: the
 * fixed columns overflowed small screens horizontally.
 */
function CreditItem({
  item,
  isMobile,
}: {
  readonly item: CreditEntry;
  readonly isMobile: boolean;
}): React.JSX.Element {
  return (
    <Stack
      gap="xs"
      style={{
        padding: '0.5rem',

        borderRadius: 'var(--mantine-radius-sm)',

        backgroundColor: 'var(--main-background-color)',

        transition: 'background-color 0.2s ease',
      }}
    >
      <Group gap="sm" wrap={isMobile ? 'wrap' : 'nowrap'}>
        <Text
          fw={600}
          style={{
            minWidth: isMobile ? 0 : '200px',

            color: 'var(--main-text)',
          }}
        >
          {item.name}:
        </Text>

        <Text
          size="sm"
          style={{
            flex: 1,

            lineHeight: 1.6,

            color: 'var(--main-text)',

            overflowWrap: 'anywhere',
          }}
          dangerouslySetInnerHTML={{ __html: sanitizeCreditHtml(item.credit) }}
        />
      </Group>

      {item.creditUrl && (
        <Text
          size="xs"
          style={{
            paddingLeft: isMobile ? 0 : '210px',

            color: 'var(--main-text-placeholder)',
          }}
        >
          Source:{' '}
          <a
            href={item.creditUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: 'var(--link-color)',
            }}
          >
            {new URL(item.creditUrl).hostname}
          </a>
        </Text>
      )}
    </Stack>
  );
}

function CreditPanel({
  items,
  isMobile,
  emptyLabel,
}: {
  readonly items: CreditEntry[];
  readonly isMobile: boolean;
  readonly emptyLabel: string;
}): React.JSX.Element {
  if (items.length === 0) {
    return (
      <Text size="sm" c="dimmed" ta="center" py="xl">
        {emptyLabel}
      </Text>
    );
  }

  return (
    <Stack gap="md">
      {items.map((item: CreditEntry) => (
        <CreditItem key={item.name} item={item} isMobile={isMobile} />
      ))}
    </Stack>
  );
}

export function CreditsModal({ opened, onClose }: Readonly<CreditsModalProps>): React.JSX.Element {
  const [credits, setCredits] = useState<CreditEntry[]>([]);

  const isMobile = useMediaQuery('(max-width: 48em)');

  useEffect(() => {
    if (!opened) {
      return;
    }

    const fetchAll = async () => {
      try {
        const [bg, amb, sb] = await Promise.all([
          apiFetch<SoundEntry[]>(EP.backgroundMusic),

          apiFetch<SoundEntry[]>(EP.ambianceSounds),

          apiFetch<SoundEntry[]>(EP.soundboard),
        ]);

        const toEntry = (s: SoundEntry, cat: string): CreditEntry | null => {
          if (!s.credit) {
            return null;
          }

          return {
            name: s.name ?? s.display_name ?? s.filename ?? 'Unknown',

            credit: s.credit,

            creditUrl: s.creditUrl,

            category: cat,
          };
        };

        setCredits(
          [
            ...bg.map((s: SoundEntry) => toEntry(s, 'Background Music')),

            ...amb.map((s: SoundEntry) => toEntry(s, 'Ambiance Sounds')),

            ...sb.map((s: SoundEntry) => toEntry(s, 'Soundboard')),
          ].filter(Boolean) as CreditEntry[]
        );
      } catch {
        /* ignore */
      }
    };

    fetchAll().catch(ignoreRejection);
  }, [opened]);

  const byCategory = credits.reduce<Record<string, CreditEntry[]>>(
    (acc: Record<string, CreditEntry[]>, c: CreditEntry) => {
      acc[c.category] = [...(acc[c.category] ?? []), c];

      return acc;
    },
    {}
  );

  const panels = [
    {
      value: 'background',
      label: 'Background Music',
      icon: IconMusic,
      items: byCategory['Background Music'] ?? [],
      emptyLabel: 'No background music credits to display.',
    },
    {
      value: 'ambiance',
      label: 'Ambiance Sounds',
      icon: IconCloud,
      items: byCategory['Ambiance Sounds'] ?? [],
      emptyLabel: 'No ambiance sounds credits to display.',
    },
    {
      value: 'soundboard',
      label: 'Soundboard',
      icon: IconSpeakerphone,
      items: byCategory.Soundboard ?? [],
      emptyLabel: 'No soundboard credits to display.',
    },
  ];

  const body = (
    <Tabs
      defaultValue="background"
      style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
    >
      <Tabs.List grow>
        {panels.map((panel) => (
          <Tabs.Tab
            key={panel.value}
            value={panel.value}
            aria-label={panel.label}
            leftSection={<panel.icon size={rem(16)} />}
          >
            {isMobile ? null : panel.label}
          </Tabs.Tab>
        ))}
      </Tabs.List>

      <div
        style={{
          flex: 1,
          overflow: 'auto',
          marginTop: '1rem',
          padding: isMobile ? '0 0.5rem' : '0 1rem',
        }}
      >
        {panels.map((panel) => (
          <Tabs.Panel key={panel.value} value={panel.value}>
            <CreditPanel items={panel.items} isMobile={isMobile} emptyLabel={panel.emptyLabel} />
          </Tabs.Panel>
        ))}
      </div>
    </Tabs>
  );

  if (isMobile) {
    return (
      <Modal
        opened={opened}
        onClose={onClose}
        title="Sound Credits"
        fullScreen
        styles={{
          body: {
            padding: '0',
            height: 'calc(100dvh - 60px)',
          },
        }}
      >
        {body}
      </Modal>
    );
  }

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Sound Credits"
      size="xl"
      styles={{
        root: {
          '--modal-width': '70%',

          '--modal-max-width': '800px',
        },

        content: {
          width: 'var(--modal-width)',

          maxWidth: 'var(--modal-max-width)',

          height: '90vh',

          maxHeight: '90vh',

          margin: 'auto',
        },

        body: {
          padding: '0',
        },
      }}
    >
      {body}
    </Modal>
  );
}
