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
  isAdmin?: boolean;
  variant?: 'full' | 'compact';
}

const CATEGORIES: { value: BackgroundMusicCategory; label: string }[] = [
  { value: 'calm', label: 'Calm' },
  { value: 'dynamic', label: 'Dynamic' },
  { value: 'intense', label: 'Intense' },
  { value: 'all', label: 'All' },
];

/**
 * Presentational player view. Reads the shared playback state from
 * BackgroundMusicContext so every mounted view (compact bar, full tab,
 * desktop strip) shows and controls the same playback.
 */
function BackgroundMusicView({
  variant,
}: Readonly<{ variant: 'full' | 'compact' }>): React.JSX.Element {
  const ctx = useBackgroundMusicContext();
  const isMobile = useMediaQuery('(max-width: 48em)');

  if (!ctx) {
    return <></>;
  }

  const {
    currentSound,
    activeCategory,
    isPlaying,
    volume,
    progress,
    filterContext,
    contexts,
    handlePlayCategory,
    handleTogglePlay,
    handleStop,
    handleNext,
    handleVolumeChange,
    handleSeek,
    handleFilterContextChange,
    countForCategory,
  } = ctx;

  const playPauseButton = (iconSize: number, actionSize: 'sm' | 'md') => (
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

  // Mobile bar: 3 lines — track credit / transport controls / categories+context.
  // Replaces the former dedicated Background tab.
  if (variant === 'compact' && isMobile) {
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
          {playPauseButton(16, 'sm')}
          <ActionIcon size="sm" variant="subtle" onClick={handleStop} disabled={!isPlaying}>
            <IconPlayerStop size={16} />
          </ActionIcon>
          <ActionIcon size="sm" variant="subtle" onClick={handleNext} disabled={!isPlaying}>
            <IconPlayerSkipForward size={16} />
          </ActionIcon>
          <Box
            style={{ cursor: 'pointer', flex: 1, minWidth: 60 }}
            onClick={handleSeek}
            className="background-music-progress-wrap"
          >
            <Progress value={progress} size="sm" radius="xs" color="maroon" />
          </Box>
          <Group gap={4} wrap="nowrap">
            <IconVolume size={14} color="var(--mantine-color-dimmed)" />
            <Slider
              size="xs"
              w={50}
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={handleVolumeChange}
            />
          </Group>
        </Group>

        {/* Line 3: category buttons + context selector (no counts on mobile
            to save space) */}
        <Group gap={4} wrap="nowrap" style={{ overflowX: 'auto' }}>
          {CATEGORIES.map(({ value, label }) => (
            <Button
              key={value}
              size="compact-xs"
              variant={activeCategory === value ? 'filled' : 'light'}
              className="background-music-category-btn"
              onClick={() => handlePlayCategory(value)}
              px={6}
            >
              {label}
            </Button>
          ))}
          <CustomCombobox
            value={filterContext}
            onChange={handleFilterContextChange}
            data={contexts}
            placeholder="Context"
            size="compact-xs"
          />
        </Group>
      </Box>
    );
  }

  return (
    <Box
      px="xs"
      h={isMobile ? SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE : SETTINGS.BACKGROUND_MUSIC_HEIGHT}
      style={{
        height: isMobile
          ? SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE
          : SETTINGS.BACKGROUND_MUSIC_HEIGHT,
        minHeight: isMobile
          ? SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE
          : SETTINGS.BACKGROUND_MUSIC_HEIGHT,
        maxHeight: isMobile
          ? SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE
          : SETTINGS.BACKGROUND_MUSIC_HEIGHT,
        overflow: 'hidden',
      }}
    >
      <Grid gap={isMobile ? 6 : 'sm'}>
        <Grid.Col span={{ base: 12, md: 5 }}>
          {/* Current track info */}
          <Group gap="xs" align="flex-start" wrap="nowrap">
            <Avatar radius="md" size={isMobile ? 'sm' : 'md'}>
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
          {/* Category buttons + context filter */}
          <Group gap={3} wrap="wrap">
            {CATEGORIES.map(({ value, label }) => {
              const count = countForCategory(value);
              return (
                <Button
                  key={value}
                  size="compact-xs"
                  variant={activeCategory === value ? 'filled' : 'light'}
                  className="background-music-category-btn"
                  onClick={() => handlePlayCategory(value)}
                >
                  Play {label} ({count})
                </Button>
              );
            })}
            <CustomCombobox
              value={filterContext}
              onChange={handleFilterContextChange}
              data={contexts}
              placeholder="Context"
              size="compact-xs"
            />
          </Group>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 7 }} ta="center">
          <Box bg="dark.8" px="15" style={{ borderRadius: 8 }}>
            <Group gap="xs" align="flex-start" wrap="nowrap">
              {playPauseButton(isMobile ? 16 : 18, isMobile ? 'sm' : 'md')}
              <ActionIcon
                size={isMobile ? 'sm' : 'md'}
                variant="subtle"
                onClick={handleStop}
                disabled={!isPlaying}
              >
                <IconPlayerStop size={isMobile ? 16 : 18} />
              </ActionIcon>
              <ActionIcon
                size={isMobile ? 'sm' : 'md'}
                variant="subtle"
                onClick={handleNext}
                disabled={!isPlaying}
              >
                <IconPlayerSkipForward size={isMobile ? 16 : 18} />
              </ActionIcon>
              {/* Progress bar */}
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
        </Grid.Col>
      </Grid>
    </Box>
  );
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
  isAdmin,
  variant = 'full',
}: Readonly<BackgroundMusicProps>): React.JSX.Element {
  const ctx = useBackgroundMusicContext();

  if (!ctx) {
    return (
      <BackgroundMusicProvider userId={userId} isAdmin={isAdmin}>
        <BackgroundMusicView variant={variant} />
      </BackgroundMusicProvider>
    );
  }

  return <BackgroundMusicView variant={variant} />;
}
