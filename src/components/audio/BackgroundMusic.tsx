import {
  Box,
  Group,
  Slider,
  Stack,
  Text,
  Progress,
  Grid,
  ActionIcon,
  Avatar,
  Button,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { CustomCombobox } from './CustomCombobox';
import {
  IconPlayerPlay,
  IconPlayerPause,
  IconPlayerSkipForward,
  IconPlayerStop,
  IconVolume,
} from '@tabler/icons-react';
import type React from 'react';
import { SETTINGS } from '../../constants/settings';
import type { BackgroundMusicCategory } from '../../types/sound';
import { sanitizeCreditHtml } from '../../utils/sanitizeHtml';
import {
  BackgroundMusicProvider,
  useBackgroundMusicContext,
} from '../../contexts/BackgroundMusicContext';

interface BackgroundMusicProps {
  userId?: string | null;
  variant?: 'full' | 'compact';
}

const CATEGORIES: { value: BackgroundMusicCategory; label: string }[] = [
  { value: 'calm', label: 'Calm' },
  { value: 'dynamic', label: 'Dynamic' },
  { value: 'intense', label: 'Intense' },
  { value: 'all', label: 'All' },
];

/**
 * Presentational player views. Each reads the shared playback state from
 * BackgroundMusicContext so every mounted view shows and controls the same
 * playback. Split into small components to keep cognitive complexity (S3776)
 * under the threshold.
 */

function PlayPauseButton({
  iconSize,
  actionSize,
}: Readonly<{ iconSize: number; actionSize: 'sm' | 'md' }>): React.JSX.Element {
  const ctx = useBackgroundMusicContext();
  if (!ctx) {
    return <></>;
  }
  const { currentSound, isPlaying, handleTogglePlay } = ctx;
  return (
    <ActionIcon
      size={actionSize}
      variant="subtle"
      onClick={handleTogglePlay}
      disabled={!currentSound && !isPlaying}
      aria-label={isPlaying ? 'Pause background music' : 'Play background music'}
    >
      {isPlaying ? <IconPlayerPause size={iconSize} /> : <IconPlayerPlay size={iconSize} />}
    </ActionIcon>
  );
}

function TransportButtons({ iconSize }: Readonly<{ iconSize: number }>): React.JSX.Element {
  const ctx = useBackgroundMusicContext();
  if (!ctx) {
    return <></>;
  }
  const { isPlaying, handleStop, handleNext } = ctx;
  return (
    <>
      <PlayPauseButton iconSize={iconSize} actionSize="sm" />
      <ActionIcon size="sm" variant="subtle" onClick={handleStop} disabled={!isPlaying}>
        <IconPlayerStop size={iconSize} />
      </ActionIcon>
      <ActionIcon size="sm" variant="subtle" onClick={handleNext} disabled={!isPlaying}>
        <IconPlayerSkipForward size={iconSize} />
      </ActionIcon>
    </>
  );
}

function ProgressBar(): React.JSX.Element {
  const ctx = useBackgroundMusicContext();
  if (!ctx) {
    return <></>;
  }
  const { progress, handleSeek } = ctx;
  return (
    <Box
      style={{ cursor: 'pointer', flex: 1, minWidth: 60 }}
      onClick={handleSeek}
      className="background-music-progress-wrap"
    >
      <Progress value={progress} size="sm" radius="xs" color="maroon" />
    </Box>
  );
}

function VolumeControl({ width }: Readonly<{ width: number }>): React.JSX.Element {
  const ctx = useBackgroundMusicContext();
  if (!ctx) {
    return <></>;
  }
  const { volume, handleVolumeChange } = ctx;
  return (
    <Group gap={4} wrap="nowrap">
      <IconVolume size={14} color="var(--mantine-color-dimmed)" />
      <Slider
        size="xs"
        w={width}
        min={0}
        max={1}
        step={0.01}
        value={volume}
        onChange={handleVolumeChange}
      />
    </Group>
  );
}

function CategoryButtons({ withCounts }: Readonly<{ withCounts: boolean }>): React.JSX.Element {
  const ctx = useBackgroundMusicContext();
  if (!ctx) {
    return <></>;
  }
  const { activeCategory, handlePlayCategory, countForCategory } = ctx;
  return (
    <>
      {CATEGORIES.map(({ value, label }) => (
        <Button
          key={value}
          size="compact-xs"
          variant={activeCategory === value ? 'filled' : 'light'}
          className="background-music-category-btn"
          onClick={() => handlePlayCategory(value)}
          px={6}
        >
          {withCounts ? `Play ${label} (${countForCategory(value)})` : label}
        </Button>
      ))}
    </>
  );
}

function ContextFilter(): React.JSX.Element {
  const ctx = useBackgroundMusicContext();
  if (!ctx) {
    return <></>;
  }
  const { filterContext, contexts, handleFilterContextChange } = ctx;
  return (
    <CustomCombobox
      value={filterContext}
      onChange={handleFilterContextChange}
      data={contexts}
      placeholder="Context"
      size="compact-xs"
    />
  );
}

/** Mobile bar: 3 lines — track credit / transport / categories+context. */
function CompactBar(): React.JSX.Element {
  const ctx = useBackgroundMusicContext();
  if (!ctx) {
    return <></>;
  }
  const { currentSound } = ctx;
  return (
    <Box
      px="xs"
      py={4}
      h={SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE_BAR}
      style={{
        height: SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE_BAR,
        minHeight: SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE_BAR,
        maxHeight: SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE_BAR,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 2,
      }}
    >
      {/* Line 1: current track + credit */}
      <Group gap={6} wrap="nowrap" align="center">
        <Text
          size="xs"
          fw={600}
          truncate
          style={{ flex: '0 1 auto', maxWidth: '45%' }}
          className="background-music-track-title"
        >
          {currentSound?.name ?? currentSound?.filename ?? 'No track'}
        </Text>
        {currentSound?.credit && (
          <Text
            size="xs"
            c="dimmed"
            fs="italic"
            truncate
            style={{ flex: 1 }}
            dangerouslySetInnerHTML={{ __html: sanitizeCreditHtml(currentSound.credit) }}
          />
        )}
      </Group>

      {/* Line 2: transport controls + progress + volume */}
      <Group gap="xs" wrap="nowrap" w="100%" align="center">
        <TransportButtons iconSize={16} />
        <ProgressBar />
        <VolumeControl width={50} />
      </Group>

      {/* Line 3: category buttons + context selector (no counts on mobile) */}
      <Group gap={4} wrap="nowrap" style={{ overflowX: 'auto' }}>
        <CategoryButtons withCounts={false} />
        <ContextFilter />
      </Group>
    </Box>
  );
}

function EqualizerAvatar({ size }: Readonly<{ size: 'sm' | 'md' }>): React.JSX.Element {
  const ctx = useBackgroundMusicContext();
  if (!ctx) {
    return <></>;
  }
  const { isPlaying, currentSound } = ctx;
  return (
    <Avatar radius="md" size={size}>
      <Box
        className={
          isPlaying && currentSound
            ? 'background-music-equalizer background-music-equalizer-playing'
            : 'background-music-equalizer'
        }
      >
        <span className="background-music-equalizer-bar" />
        <span className="background-music-equalizer-bar" />
        <span className="background-music-equalizer-bar" />
      </Box>
    </Avatar>
  );
}

function TrackInfo(): React.JSX.Element {
  const ctx = useBackgroundMusicContext();
  const isMobile = useMediaQuery('(max-width: 48em)');
  if (!ctx) {
    return <></>;
  }
  const { currentSound } = ctx;
  return (
    <Group gap="xs" align="flex-start" wrap="nowrap">
      <EqualizerAvatar size={isMobile ? 'sm' : 'md'} />
      <Stack gap="3" justify="flex-start" align="flex-start" ta="left" w="100%">
        <Text size="xs" c="dimmed" ta="left" className="background-music-track-title">
          {currentSound?.name ?? currentSound?.filename ?? 'No track playing'}
        </Text>
        {currentSound?.credit && (
          <Text
            size="xs"
            c="dimmed"
            fs="italic"
            truncate
            dangerouslySetInnerHTML={{ __html: sanitizeCreditHtml(currentSound.credit) }}
          />
        )}
      </Stack>
    </Group>
  );
}

function FullTransport(): React.JSX.Element {
  const ctx = useBackgroundMusicContext();
  const isMobile = useMediaQuery('(max-width: 48em)');
  if (!ctx) {
    return <></>;
  }
  const { isPlaying, handleStop, handleNext, progress, handleSeek, volume, handleVolumeChange } =
    ctx;
  const iconSize = isMobile ? 16 : 18;
  return (
    <Box bg="dark.8" px="15" style={{ borderRadius: 8 }}>
      <Group gap="xs" align="flex-start" wrap="nowrap">
        <PlayPauseButton iconSize={iconSize} actionSize={isMobile ? 'sm' : 'md'} />
        <ActionIcon
          size={isMobile ? 'sm' : 'md'}
          variant="subtle"
          onClick={handleStop}
          disabled={!isPlaying}
        >
          <IconPlayerStop size={iconSize} />
        </ActionIcon>
        <ActionIcon
          size={isMobile ? 'sm' : 'md'}
          variant="subtle"
          onClick={handleNext}
          disabled={!isPlaying}
        >
          <IconPlayerSkipForward size={iconSize} />
        </ActionIcon>
        <Box
          mt={15}
          style={{ cursor: 'pointer', flex: 1, minWidth: 120, maxWidth: '100%' }}
          onClick={handleSeek}
          className="background-music-progress-wrap"
        >
          <Progress value={progress} size="sm" radius="xs" color="maroon" />
        </Box>
        <Group gap={6} mt={8}>
          <IconVolume size={isMobile ? 16 : 20} color="var(--mantine-color-dimmed)" />
          <Slider
            size="xs"
            w={isMobile ? 70 : 100}
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={handleVolumeChange}
            label={isMobile ? null : (v) => `${Math.round(v * 100)}%`}
          />
        </Group>
      </Group>
    </Box>
  );
}

/** Full strip (desktop, and anywhere the compact bar is not used). */
function FullStrip(): React.JSX.Element {
  const isMobile = useMediaQuery('(max-width: 48em)');
  const height = isMobile
    ? SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE
    : SETTINGS.BACKGROUND_MUSIC_HEIGHT;
  return (
    <Box
      px="xs"
      h={height}
      style={{ height, minHeight: height, maxHeight: height, overflow: 'hidden' }}
    >
      <Grid gap={isMobile ? 6 : 'sm'}>
        <Grid.Col span={{ base: 12, md: 5 }}>
          <TrackInfo />
          <Group gap={3} wrap="wrap">
            <CategoryButtons withCounts />
            <ContextFilter />
          </Group>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 7 }} ta="center">
          <FullTransport />
        </Grid.Col>
      </Grid>
    </Box>
  );
}

function BackgroundMusicView({
  variant,
}: Readonly<{ variant: 'full' | 'compact' }>): React.JSX.Element {
  const isMobile = useMediaQuery('(max-width: 48em)');
  if (variant === 'compact' && isMobile) {
    return <CompactBar />;
  }
  return <FullStrip />;
}

/**
 * Player view wrapped in the shared playback provider.
 *
 * When no provider is mounted above (standalone usage, tests), a dedicated
 * provider is created so the view still works. Applications should mount one
 * BackgroundMusicProvider high in the tree so all views share the same
 * playback state.
 */
export function BackgroundMusic({
  userId = null,
  variant = 'full',
}: Readonly<BackgroundMusicProps>): React.JSX.Element {
  const ctx = useBackgroundMusicContext();

  if (!ctx) {
    return (
      <BackgroundMusicProvider userId={userId}>
        <BackgroundMusicView variant={variant} />
      </BackgroundMusicProvider>
    );
  }

  return <BackgroundMusicView variant={variant} />;
}
