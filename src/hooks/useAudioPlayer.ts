import { useCallback, useRef } from 'react';
import type { RefObject } from 'react';
import * as Sentry from '@sentry/react';
import { logWarning } from '../utils/logger';

const CACHE_NAME = 'audio-cache-v1';
// Cap the number of URLs precached in one call to avoid hammering the network
const MAX_PRECACHE_URLS = 50;

interface AudioPlayerHook {
  player: RefObject<AudioPlayer>;
  play: (url: string, volume?: number) => Promise<void>;
  stop: () => void;
  setVolume: (volume: number) => void;
}

export class AudioPlayer {
  private readonly audio: HTMLAudioElement;

  constructor() {
    this.audio = new Audio();
  }

  async play(url: string, volume = 1, onEnded?: () => void, startTime = 0): Promise<void> {
    // Refactored into small private helpers to keep cognitive complexity (S3776)
    // under the threshold; behaviour is unchanged.
    if (this.isAlreadyPlaying(url)) {
      this.syncVolume(volume);
      return;
    }

    this.prepareSource(url, onEnded);

    try {
      await this.startPlayback(volume, startTime);
    } catch (error) {
      this.handlePlayError(error, url, volume, startTime);
    }
  }

  /** True when this exact URL is already loaded and actively playing. */
  private isAlreadyPlaying(url: string): boolean {
    return (
      this.audio.src === url &&
      !this.audio.paused &&
      !this.audio.ended &&
      this.audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
    );
  }

  private syncVolume(volume: number): void {
    if (Math.abs(this.audio.volume - volume) > 0.01) {
      this.audio.volume = Math.max(0, Math.min(1, volume));
    }
  }

  /** Reset handlers and switch the source URL when needed. */
  private prepareSource(url: string, onEnded?: () => void): void {
    // Same URL but ended: restart from the beginning
    if (this.audio.src === url && this.audio.ended) {
      this.audio.currentTime = 0;
    }

    // Clear any existing event handlers to avoid conflicts
    this.audio.onended = null;
    this.audio.onerror = null;

    // Switching to a different URL: reset the audio element
    if (this.audio.src !== url) {
      this.audio.src = url;
      this.audio.currentTime = 0;
    }

    if (onEnded) {
      this.audio.onended = onEnded;
    }
  }

  private async startPlayback(volume: number, startTime: number): Promise<void> {
    this.audio.volume = Math.max(0, Math.min(1, volume));

    if (startTime > 0) {
      await this.seekWhenReady(startTime);
    }

    await this.audio.play();

    if (this.audio.paused) {
      logWarning('Audio element is still paused after play() call', 'AudioPlayer');
    }

    // Double-check seeking after play starts (some browsers need this)
    if (startTime > 0 && Math.abs(this.audio.currentTime - startTime) > 0.1) {
      this.audio.currentTime = startTime;
    }
  }

  /** Wait for metadata before seeking, with a timeout fallback. */
  private async seekWhenReady(startTime: number): Promise<void> {
    if (this.audio.readyState < HTMLMediaElement.HAVE_METADATA) {
      await new Promise((resolve) => {
        this.audio.addEventListener('loadedmetadata', resolve, { once: true });
        setTimeout(resolve, 2000);
      });
    }
    this.audio.currentTime = startTime;
  }

  /** Abort errors are swallowed (a newer play request superseded this one);
   *  anything else is reported to Sentry and rethrown. */
  private handlePlayError(error: unknown, url: string, volume: number, startTime: number): void {
    if (error instanceof Error && error.name === 'AbortError') {
      logWarning('Playback aborted (likely by a new play request)', 'AudioPlayer');
      return;
    }
    try {
      Sentry.captureException(error, {
        contexts: {
          audioPlayer: {
            url,
            volume,
            startTime,
            currentTime: this.audio.currentTime,
            readyState: this.audio.readyState,
          },
        },
      });
    } catch {
      // Failed to capture audio error in Sentry — ignore
    }
    throw error;
  }

  stop(): void {
    this.audio.pause();
    this.audio.currentTime = 0;

    // Clear any existing event handlers to avoid conflicts
    this.audio.onended = null;
    this.audio.onerror = null;
  }

  pause(): void {
    this.audio.pause();
  }

  setVolume(volume: number): void {
    this.audio.volume = Math.max(0, Math.min(1, volume));
  }

  getElement(): HTMLAudioElement {
    return this.audio;
  }

  get currentTime(): number {
    return this.audio.currentTime;
  }

  set currentTime(value: number) {
    this.audio.currentTime = value;
  }

  get duration(): number {
    return this.audio.duration || 0;
  }
}

export function useAudioPlayer(): AudioPlayerHook {
  const playerRef = useRef<AudioPlayer>(new AudioPlayer());

  const play = useCallback(async (url: string, volume?: number) => {
    await playerRef.current.play(url, volume);
  }, []);

  const stop = useCallback(() => {
    playerRef.current.stop();
  }, []);

  const setVolume = useCallback((volume: number) => {
    playerRef.current.setVolume(volume);
  }, []);

  return { player: playerRef, play, stop, setVolume };
}

/** Pre-cache a list of audio URLs using the Cache API */
export async function precacheAudio(urls: string[]): Promise<void> {
  if (!('caches' in globalThis)) {
    return;
  }
  try {
    const cache = await caches.open(CACHE_NAME);
    // Each URL is cached independently: one failure must not affect the others
    await Promise.allSettled(
      urls.slice(0, MAX_PRECACHE_URLS).map(async (url) => {
        try {
          await cache.add(url);
        } catch (error) {
          logWarning(`Failed to precache ${url}: ${String(error)}`, 'precacheAudio');
        }
      })
    );
  } catch {
    /* ignore caching errors */
  }
}
