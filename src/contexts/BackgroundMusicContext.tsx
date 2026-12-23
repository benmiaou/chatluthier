import { createContext, useContext, useState, useCallback, useEffect, useMemo } from 'react';
import type React from 'react';
import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useBackgroundMusic } from '../hooks/useBackgroundMusic';
import { useSocketContext, type WsMessage } from './SocketContext';
import { dispatchSocketMessage } from '../utils/socketDispatch';
import type { BackgroundMusicCategory, Sound } from '../types/sound';
import { bgScenes, bgMatchesCategoryAndContext } from '../types/sound';
import { ignoreRejection } from '../utils/ignoreRejection';

/**
 * Single source of truth for background music playback.
 *
 * The provider owns the useBackgroundMusic hook (one AudioPlayer) and all the
 * socket/session logic, so every view of the player (compact bar, full tab,
 * desktop strip) stays in sync — previously each mounted view had its own
 * independent audio state.
 */

export interface BackgroundMusicContextValue {
  // Playback state
  readonly currentSound: Sound | null;
  readonly activeCategory: BackgroundMusicCategory | null;
  readonly isPlaying: boolean;
  readonly volume: number;
  readonly progress: number;
  readonly sounds: Sound[];
  // UI state
  readonly autoplayBlocked: boolean;
  readonly modalOpened: boolean;
  readonly filterContext: string;
  readonly contexts: string[];
  // Actions
  readonly handlePlayCategory: (category: BackgroundMusicCategory) => Promise<void>;
  readonly handleTogglePlay: () => void;
  readonly handleStop: () => void;
  readonly handleNext: () => void;
  readonly handleVolumeChange: (v: number) => void;
  readonly handleSeek: (e: React.MouseEvent<HTMLDivElement>) => void;
  readonly handleFilterContextChange: (v: string) => void;
  readonly countForCategory: (category: BackgroundMusicCategory) => number;
  readonly allowAudio: () => void;
  readonly dismissAutoplayModal: () => void;
}

const BackgroundMusicContext = createContext<BackgroundMusicContextValue | null>(null);

export function useBackgroundMusicContext(): BackgroundMusicContextValue | null {
  return useContext(BackgroundMusicContext);
}

/**
 * Like useBackgroundMusicContext but throws when no provider is mounted.
 * Views use this instead of defensive null checks: a missing provider is a
 * programming error and should fail fast rather than silently render nothing.
 */
export function useRequiredBackgroundMusicContext(): BackgroundMusicContextValue {
  const ctx = useContext(BackgroundMusicContext);
  if (!ctx) {
    throw new Error('BackgroundMusic views must be mounted inside a BackgroundMusicProvider');
  }
  return ctx;
}

interface BackgroundMusicProviderProps {
  readonly userId?: string | null;
  readonly children: React.ReactNode;
}

export function BackgroundMusicProvider({
  userId = null,
  children,
}: BackgroundMusicProviderProps): React.JSX.Element {
  const { send, addMessageHandler, sessionId } = useSocketContext();
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [modalOpened, { open, close }] = useDisclosure(false);
  const [userInteracted, setUserInteracted] = useState(false);
  const [filterContext, setFilterContext] = useState<string>('All');
  const [isLeader, setIsLeader] = useState(false);

  // Notify server when track ends (if this client is leader)
  const notifyTrackEnded = useCallback(() => {
    if (sessionId && isLeader) {
      send({ type: 'trackEnded', id: sessionId });
    }
  }, [sessionId, isLeader, send]);

  const {
    currentSound,
    activeCategory,
    isPlaying,
    volume,
    progress,
    context,
    playCategory,
    playSpecificSound,
    next,
    stop,
    pause,
    resume,
    setVolume,
    seekTo,
    sounds,
    getCurrentTime,
    handleSetContext,
    setOnTrackEnded,
  } = useBackgroundMusic(
    userId,
    () => {
      if (!autoplayBlocked) {
        setAutoplayBlocked(true);
        open();
      }
    },
    notifyTrackEnded,
    sessionId
  );

  // Set up track ended callback
  useEffect(() => {
    // Only set track ended callback if we're the leader AND in a session
    // This prevents client-side auto-play from interfering with server-controlled playback
    setOnTrackEnded(sessionId && isLeader ? notifyTrackEnded : undefined);
  }, [sessionId, isLeader, setOnTrackEnded, notifyTrackEnded]);

  // Check and set leader status
  const checkLeaderStatus = useCallback(() => {
    if (sessionId) {
      send({ type: 'getLeaderStatus', id: sessionId });
    }
  }, [sessionId, send]);

  // Set this client as leader when playing background music
  const setAsLeader = useCallback(() => {
    if (sessionId) {
      send({ type: 'setLeader', id: sessionId });
    }
  }, [sessionId, send]);

  // Broadcast music change to session peers
  const handlePlayCategory = useCallback(
    async (category: BackgroundMusicCategory) => {
      if (!userInteracted) {
        setUserInteracted(true);
      }

      // Set as leader when playing background music
      setAsLeader();

      // Generate the playlist for this category
      const filteredSounds = sounds.filter((s) =>
        bgMatchesCategoryAndContext(s, category, context)
      );

      // Send the playlist to server if we're in a session
      if (sessionId) {
        const playlist = filteredSounds.map((s) => s.filename);
        send({
          type: 'setPlaylist',
          id: sessionId,
          content: {
            playlist: playlist,
            currentTrackIndex: 0,
          },
        });
      }

      await playCategory(category);
    },
    [playCategory, userInteracted, setAsLeader, sounds, context, sessionId, send]
  );

  // When a track starts, broadcast to session
  useEffect(() => {
    if (currentSound && sessionId && userInteracted) {
      const currentTime = getCurrentTime();
      const content = {
        filename: currentSound.filename,
        credit: currentSound.credit,
        timestamp: Date.now(),
        currentTime,
      };
      send({ type: 'backgroundMusicChange', id: sessionId, content });
    }
  }, [currentSound, sessionId, send, getCurrentTime, userInteracted]);

  // Message handler functions
  const handleLeaderChange = useCallback(
    (_content: { leaderId: string }) => {
      // Check if the new leader is this client
      // For now, we'll just check leader status when we receive this
      checkLeaderStatus();
    },
    [checkLeaderStatus]
  );

  const handleLeaderStatus = useCallback((content: { isLeader: boolean; leaderId?: string }) => {
    setIsLeader(content.isLeader);
  }, []);

  // Convert a server timestamp/currentTime pair into a local start offset,
  // compensating for network delay — used to sync playback position on join
  const adjustedStartTime = useCallback((timestamp?: number, currentTime?: number): number => {
    if (!timestamp || currentTime === undefined) {
      return 0;
    }
    return Math.max(0, currentTime + (Date.now() - timestamp) / 1000);
  }, []);

  const handleBackgroundMusicChange = useCallback(
    (content: {
      filename?: string | null;
      credit?: string;
      timestamp?: number;
      currentTime?: number;
      trackKey?: string;
      isAutoPlay?: boolean;
    }) => {
      // Handle auto-played tracks from server
      if (content.trackKey && content.isAutoPlay) {
        // Find the sound by track key (filename)
        const sound = sounds.find((s) => s.filename === content.trackKey);
        if (sound) {
          playSpecificSound(sound, adjustedStartTime(content.timestamp, content.currentTime)).catch(
            () => {}
          );
        }
        return;
      }

      if (content.filename) {
        const sound = sounds.find((s) => s.filename === content.filename);
        if (sound) {
          // Only play if we're not already playing this sound
          const currentSoundFilename = currentSound?.filename;
          if (currentSoundFilename !== content.filename) {
            playSpecificSound(
              sound,
              adjustedStartTime(content.timestamp, content.currentTime)
            ).catch(ignoreRejection);
          } else {
            // Already playing this sound, ignoring duplicate play request
          }
        }
      }
    },
    [playSpecificSound, sounds, currentSound, adjustedStartTime]
  );

  const handleBackgroundMusicStop = useCallback(() => {
    stop();
  }, [stop]);

  const handleStatusRequest = useCallback(
    (content: { statusType?: string; type?: string }) => {
      // Handle both statusRequest (statusType) and requestStatus (type) formats
      const isBackgroundMusicRequest =
        content.statusType === 'backgroundMusic' || content.type === 'backgroundMusic';
      if (isBackgroundMusicRequest && currentSound) {
        const currentTime = getCurrentTime();
        const statusData = {
          filename: currentSound.filename,
          credit: currentSound.credit || '',
          isPlaying,
          timestamp: Date.now(),
          currentTime,
        };
        send({
          type: 'statusResponse',
          id: sessionId,
          content: { statusType: 'backgroundMusic', statusData },
        });
      }
    },
    [currentSound, isPlaying, sessionId, send, getCurrentTime]
  );

  // Flattened helper (S3776): syncs playback from a peer status when the
  // track is known and not already playing locally.
  const syncFromStatus = useCallback(
    (data: { filename?: string; timestamp?: number; currentTime?: number }) => {
      if (!data.filename) {
        return;
      }
      const sound = sounds.find((s) => s.filename === data.filename);
      if (!sound || currentSound?.filename === data.filename) {
        // Unknown track or already playing: ignore the sync request
        return;
      }
      // Pass the currentTime from status to sync playback position
      playSpecificSound(sound, adjustedStartTime(data.timestamp, data.currentTime)).catch(
        ignoreRejection
      );
    },
    [sounds, currentSound, playSpecificSound, adjustedStartTime]
  );

  const handleStatusResponse = useCallback(
    (content: {
      statusType: string;
      statusData: {
        filename?: string;
        credit?: string;
        isPlaying: boolean;
        timestamp?: number;
        currentTime?: number;
      };
    }) => {
      const data = content.statusData;
      if (content.statusType !== 'backgroundMusic' || !data) {
        return;
      }
      if (!data.isPlaying) {
        stop();
        return;
      }
      syncFromStatus(data);
    },
    [stop, syncFromStatus]
  );

  // Check leader status when session changes or on initial load
  useEffect(() => {
    if (sessionId) {
      checkLeaderStatus();
    }
  }, [sessionId, checkLeaderStatus]);

  useEffect(() => {
    return addMessageHandler((msg: WsMessage) => {
      if (!msg.content && msg.type !== 'backgroundMusicStop') {
        return;
      }

      const handlers: Record<string, (content: unknown) => void> = {
        backgroundMusicChange: (c) =>
          handleBackgroundMusicChange(c as Parameters<typeof handleBackgroundMusicChange>[0]),
        backgroundMusicStop: () => handleBackgroundMusicStop(),
        statusRequest: (c) => handleStatusRequest(c as { statusType: string }),
        requestStatus: (c) => handleStatusRequest(c as { type: string }),
        statusResponse: (c) =>
          handleStatusResponse(c as Parameters<typeof handleStatusResponse>[0]),
        leaderChange: (c) => handleLeaderChange(c as { leaderId: string }),
        leaderStatus: (c) => handleLeaderStatus(c as { isLeader: boolean; leaderId?: string }),
      };

      dispatchSocketMessage(msg, handlers);
    });
  }, [
    addMessageHandler,
    handleBackgroundMusicChange,
    handleBackgroundMusicStop,
    handleStatusRequest,
    handleStatusResponse,
    handleLeaderChange,
    handleLeaderStatus,
  ]);

  const handleVolumeChange = useCallback(
    (v: number) => {
      if (!userInteracted) {
        setUserInteracted(true);
      }
      setVolume(v);
    },
    [setVolume, userInteracted]
  );

  const handleNext = useCallback(() => {
    if (!userInteracted) {
      setUserInteracted(true);
    }
    next();
  }, [next, userInteracted]);

  // Play/pause toggle: pause while playing, resume the current selection
  // otherwise (stop keeps the selection, so play restarts directly).
  const handleTogglePlay = useCallback(() => {
    if (!userInteracted) {
      setUserInteracted(true);
    }
    if (isPlaying) {
      pause();
      return;
    }
    if (currentSound) {
      // Set as leader when playing background music
      setAsLeader();
      resume().catch(ignoreRejection);
    }
  }, [isPlaying, currentSound, pause, resume, userInteracted, setAsLeader]);

  const handleStop = useCallback(() => {
    if (!userInteracted) {
      setUserInteracted(true);
    }
    stop();
    if (sessionId) {
      send({ type: 'backgroundMusicStop', id: sessionId });
    }
  }, [stop, send, sessionId, userInteracted]);

  const handleSeek = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!userInteracted) {
        setUserInteracted(true);
      }
      const rect = e.currentTarget.getBoundingClientRect();
      seekTo(((e.clientX - rect.left) / rect.width) * 100);
    },
    [seekTo, userInteracted]
  );

  const handleFilterContextChange = useCallback(
    (v: string) => {
      setFilterContext(v);
      handleSetContext(v);
    },
    [handleSetContext]
  );

  const contexts = useMemo(
    () => ['All', ...Array.from(new Set(sounds.flatMap((s) => bgScenes(s))))],
    [sounds]
  );

  const countForCategory = useCallback(
    (category: BackgroundMusicCategory) =>
      sounds.filter((s) => bgMatchesCategoryAndContext(s, category, filterContext)).length,
    [sounds, filterContext]
  );

  // Autoplay permission modal actions
  const allowAudio = useCallback(() => {
    if (!userInteracted) {
      setUserInteracted(true);
    }
    if (currentSound) {
      setAsLeader();
      playSpecificSound(currentSound).catch(ignoreRejection);
    }
  }, [currentSound, playSpecificSound, userInteracted, setAsLeader]);

  const dismissAutoplayModal = useCallback(() => {
    close();
    setAutoplayBlocked(false);
  }, [close]);

  // Memoized so the context value only changes when one of its inputs does
  // (S6481) — otherwise every consumer re-renders on each provider render.
  const value = useMemo<BackgroundMusicContextValue>(
    () => ({
      currentSound,
      activeCategory,
      isPlaying,
      volume,
      progress,
      sounds,
      autoplayBlocked,
      modalOpened,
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
      allowAudio,
      dismissAutoplayModal,
    }),
    [
      currentSound,
      activeCategory,
      isPlaying,
      volume,
      progress,
      sounds,
      autoplayBlocked,
      modalOpened,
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
      allowAudio,
      dismissAutoplayModal,
    ]
  );

  return (
    <BackgroundMusicContext.Provider value={value}>
      {children}

      {/* Autoplay Permission Modal — rendered once here so multiple player
          views (compact bar + full tab) never stack duplicate modals */}
      <Modal
        opened={modalOpened}
        onClose={close}
        title="Playback Permission Required"
        centered
        withCloseButton={false}
      >
        <Stack gap="md">
          <Text size="sm">
            The browser blocked automatic playback. Please click &quot;Allow Playback&quot; to
            enable background music.
          </Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={dismissAutoplayModal}>
              Not Now
            </Button>
            <Button variant="filled" onClick={allowAudio}>
              Allow Audio
            </Button>
          </Group>
        </Stack>
      </Modal>
    </BackgroundMusicContext.Provider>
  );
}
