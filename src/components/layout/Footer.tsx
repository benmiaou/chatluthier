import { Anchor, Group, Text } from '@mantine/core';
import { IconCoffee } from '@tabler/icons-react';

import { useDisclosure, useMediaQuery } from '@mantine/hooks';

import React from 'react';

import { CreditsModal } from '../modals/CreditsModal';

import { PrivacyModal } from '../modals/PrivacyModal';

import { AboutModal } from '../modals/AboutModal';

export function AppFooter(): React.ReactElement {
  const [creditsOpened, { open: openCredits, close: closeCredits }] = useDisclosure(false);

  const [privacyOpened, { open: openPrivacy, close: closePrivacy }] = useDisclosure(false);

  const [aboutOpened, { open: openAbout, close: closeAbout }] = useDisclosure(false);

  // Keep the footer on a single line within the reserved FOOTER_HEIGHT on
  // mobile: tighter padding/gaps and no wrapping (links would otherwise wrap
  // to two lines and overflow the AppShell footer, causing page scroll).
  const isMobile = useMediaQuery('(max-width: 48em)');

  return (
    <>
      <Group
        p={isMobile ? 4 : 'xs'}
        justify="space-between"
        gap="sm"
        wrap="nowrap"
        style={{ overflow: 'hidden' }}
      >
        {/* Left zone: copyright (desktop only — hiddenFrom="xs" was showing it
            on small mobile screens only, the opposite of the intent) */}
        <Text size="xs" c="dimmed" visibleFrom="sm">
          © {new Date().getFullYear()} Le Chat Luthier
        </Text>

        {/* Right zone: links */}
        <Group gap={isMobile ? 'sm' : 'lg'} wrap="nowrap" justify="flex-end">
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
