import React from 'react';
import { Box, Stack, Tabs } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconWind, IconUsersGroup, IconMusic, IconPlaylist } from '@tabler/icons-react';
import { AmbianceSounds } from '../components/audio/AmbianceSounds';
import { Soundboard } from '../components/audio/Soundboard';
import { SessionManager } from '../components/session/SessionManager';
import { CreditFeed } from '../components/layout/CreditFeed';
import { useAuthContext } from '../contexts/AuthContext';
import { SETTINGS } from '../constants/settings';
import { BackgroundMusic } from '../components/audio/BackgroundMusic';

export function Home(): React.ReactElement {
  const { userId, isAdmin } = useAuthContext();
  const isMobile = useMediaQuery('(max-width: 48em)');
  // On mobile the background music strip is compact (single line) since a
  // dedicated "Background" tab hosts the full controls.
  const bgMusicHeight = isMobile
    ? SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE_COMPACT
    : SETTINGS.BACKGROUND_MUSIC_HEIGHT;
  // On mobile the credit banner height is always reserved between the top bar
  // and the tabs, so the layout never jumps when a credit appears/disappears.
  const reservedHeight = isMobile ? SETTINGS.CREDIT_BANNER_HEIGHT_MOBILE : 0;
  // dvh instead of vh: on mobile 100vh includes the browser address bar,
  // which made the layout overflow and hid the bottom tab bar
  const contentHeight = `calc(100dvh - ${SETTINGS.HEADER_HEIGHT}px - ${SETTINGS.FOOTER_HEIGHT}px - ${bgMusicHeight}px - ${reservedHeight}px)`;

  // Panels shared by the mobile (tabs) and desktop (grid) layouts
  const soundboard = <Soundboard userId={userId} />;
  const ambiance = <AmbianceSounds userId={userId} />;
  const session = <SessionManager />;
  const backgroundMusicFull = <BackgroundMusic userId={userId} isAdmin={isAdmin} variant="full" />;
  const backgroundMusicCompact = (
    <BackgroundMusic userId={userId} isAdmin={isAdmin} variant="compact" />
  );

  if (isMobile) {
    return (
      <>
        <CreditFeed variant="mobile" />
        <Tabs
          defaultValue="ambiance"
          variant="pills"
          style={{
            height: contentHeight,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            padding: 4,
          }}
        >
          {/* Active panel first: it takes all the available space */}
          <Box style={{ flex: 1, minHeight: 0, overflow: 'hidden', paddingBottom: 4 }}>
            <Tabs.Panel value="soundboard" style={{ height: '100%' }}>
              <Box style={{ height: '100%', overflow: 'hidden' }}>{soundboard}</Box>
            </Tabs.Panel>

            <Tabs.Panel value="ambiance" style={{ height: '100%' }}>
              <Box style={{ height: '100%', overflow: 'hidden' }}>{ambiance}</Box>
            </Tabs.Panel>

            <Tabs.Panel value="session" style={{ height: '100%' }}>
              <Box bg="dark.7" style={{ borderRadius: 8, height: '100%', overflow: 'auto' }}>
                {session}
              </Box>
            </Tabs.Panel>

            <Tabs.Panel value="background" style={{ height: '100%' }}>
              <Box style={{ height: '100%', overflow: 'auto' }}>{backgroundMusicFull}</Box>
            </Tabs.Panel>
          </Box>

          {/* Bottom navigation: tab bar pinned at the bottom on mobile */}
          <Tabs.List
            grow
            style={{
              background: 'var(--mantine-color-dark-9)',
              paddingTop: 2,
            }}
          >
            <Tabs.Tab value="soundboard" aria-label="Soundboard" size="xs" p={4}>
              <IconMusic size={16} />
            </Tabs.Tab>
            <Tabs.Tab value="ambiance" aria-label="Ambiance" size="xs" p={4}>
              <IconWind size={16} />
            </Tabs.Tab>
            <Tabs.Tab value="session" aria-label="Session" size="xs" p={4}>
              <IconUsersGroup size={16} />
            </Tabs.Tab>
            <Tabs.Tab value="background" aria-label="Background Music" size="xs" p={4}>
              <IconPlaylist size={16} />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs>
        {backgroundMusicCompact}
      </>
    );
  }

  return (
    <>
      <div
        style={{
          height: contentHeight,
          display: 'grid',
          gridTemplateColumns: '3fr 7fr 2fr',
          gap: 5,
          overflow: 'hidden',
          padding: 5,
        }}
      >
        <Box style={{ overflow: 'hidden' }}>{soundboard}</Box>
        <Box style={{ overflow: 'hidden' }}>{ambiance}</Box>
        <Stack gap={5} style={{ overflow: 'hidden', minHeight: 0 }}>
          <Box bg="dark.7" style={{ borderRadius: 8, overflow: 'hidden', flex: 1, minHeight: 0 }}>
            {session}
          </Box>
          <CreditFeed variant="desktop" />
        </Stack>
      </div>
      {backgroundMusicFull}
    </>
  );
}
