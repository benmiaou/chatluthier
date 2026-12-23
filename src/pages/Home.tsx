import React from 'react';
import { Box, Stack, Tabs } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconWind, IconUsersGroup, IconMusic } from '@tabler/icons-react';
import { AmbianceSounds } from '../components/audio/AmbianceSounds';
import { Soundboard } from '../components/audio/Soundboard';
import { SessionManager } from '../components/session/SessionManager';
import { CreditFeed } from '../components/layout/CreditFeed';
import { useAuthContext } from '../contexts/AuthContext';
import { SETTINGS } from '../constants/settings';
import { BackgroundMusic } from '../components/audio/BackgroundMusic';
import { BackgroundMusicProvider } from '../contexts/BackgroundMusicContext';

export function Home(): React.ReactElement {
  const { userId } = useAuthContext();
  const isMobile = useMediaQuery('(max-width: 48em)');
  // On mobile the background music bar hosts all controls (3 lines: credit,
  // transport, categories) — no dedicated tab needed.
  const bgMusicHeight = isMobile
    ? SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE_BAR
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
  // Views read the shared playback state from BackgroundMusicProvider.
  // Mobile uses the 3-line bar only; desktop uses the full strip.
  const backgroundMusicFull = <BackgroundMusic variant="full" />;
  const backgroundMusicCompact = <BackgroundMusic variant="compact" />;

  if (isMobile) {
    return (
      <BackgroundMusicProvider userId={userId}>
        <CreditFeed variant="mobile" />
        {/* Compact background music bar at the top on mobile, under the credits */}
        {backgroundMusicCompact}
        <Tabs
          defaultValue="ambiance"
          variant="pills"
          // Keep every panel mounted with plain display:none. The default
          // keepMountedMode="activity" wraps inactive panels in React
          // <Activity mode="hidden">, which cleans up their useEffect on each
          // tab switch — cutting playing sounds and reloading state on return.
          // (Test env never uses Activity, which is why tests never caught it.)
          keepMounted
          keepMountedMode="display-none"
          style={{
            height: contentHeight,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            padding: 4,
          }}
        >
          {/* Tab bar on top on mobile */}
          <Tabs.List
            grow
            style={{
              background: 'var(--mantine-color-dark-9)',
              paddingBottom: 2,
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
          </Tabs.List>

          {/* Active panel: takes all the remaining space */}
          <Box style={{ flex: 1, minHeight: 0, overflow: 'hidden', paddingTop: 4 }}>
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
          </Box>
        </Tabs>
      </BackgroundMusicProvider>
    );
  }

  return (
    <BackgroundMusicProvider userId={userId}>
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
    </BackgroundMusicProvider>
  );
}
