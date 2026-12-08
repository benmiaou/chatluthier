import { Anchor, Group, Text } from '@mantine/core';
import { IconCoffee } from '@tabler/icons-react';

import { useDisclosure } from '@mantine/hooks';

import React from 'react';

import { CreditsModal } from '../modals/CreditsModal';

import { PrivacyModal } from '../modals/PrivacyModal';

import { AboutModal } from '../modals/AboutModal';

export function AppFooter(): React.ReactElement {
  const [creditsOpened, { open: openCredits, close: closeCredits }] = useDisclosure(false);

  const [privacyOpened, { open: openPrivacy, close: closePrivacy }] = useDisclosure(false);

  const [aboutOpened, { open: openAbout, close: closeAbout }] = useDisclosure(false);

  return (
    <>
      <Group p="xs" justify="space-between" gap="sm" wrap="wrap">
        {/* Left zone: copyright (hidden on very small screens to save space) */}
        <Text size="xs" c="dimmed" hiddenFrom="xs">
          © {new Date().getFullYear()} Le Chat Luthier
        </Text>

        {/* Right zone: links */}
        <Group gap="lg" wrap="wrap" justify="flex-end">
          <Anchor size="xs" c="dimmed" onClick={openPrivacy} style={{ cursor: 'pointer' }}>
            Privacy Policy
          </Anchor>

          <Anchor size="xs" c="dimmed" onClick={openCredits} style={{ cursor: 'pointer' }}>
            Sound Credits
          </Anchor>

          <Anchor size="xs" c="dimmed" onClick={openAbout} style={{ cursor: 'pointer' }}>
            About
          </Anchor>

          <Anchor
            size="xs"
            c="yellow.7"
            href="https://buymeacoffee.com/chatluthier"
            target="_blank"
            rel="noopener noreferrer"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <IconCoffee size={14} />
            Support me
          </Anchor>
        </Group>
      </Group>

      <PrivacyModal opened={privacyOpened} onClose={closePrivacy} />

      <CreditsModal opened={creditsOpened} onClose={closeCredits} />

      <AboutModal opened={aboutOpened} onClose={closeAbout} />
    </>
  );
}
