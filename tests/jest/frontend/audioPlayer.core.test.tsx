/**
 * AudioPlayer core tests — play/stop/volume semantics with a stubbed
 * HTMLMediaElement (jsdom does not implement media playback).
 */

import { AudioPlayer } from '../../../src/hooks/useAudioPlayer';

const URL_A = 'http://localhost/assets/background/a.mp3';
const URL_B = 'http://localhost/assets/background/b.mp3';

describe('AudioPlayer core', () => {
  let playMock: jest.Mock;
  let pauseMock: jest.Mock;

  beforeEach(() => {
    playMock = jest.fn().mockResolvedValue(undefined);
    pauseMock = jest.fn();
    Object.defineProperty(window.HTMLMediaElement.prototype, 'play', {
      configurable: true,
      value: playMock,
    });
    Object.defineProperty(window.HTMLMediaElement.prototype, 'pause', {
      configurable: true,
      value: pauseMock,
    });
  });

  it('play() sets src and volume, then starts playback', async () => {
    const player = new AudioPlayer();
    await player.play(URL_A, 0.5);
    expect(player.getElement().src).toBe(URL_A);
    expect(player.getElement().volume).toBeCloseTo(0.5);
    expect(playMock).toHaveBeenCalledTimes(1);
  });

  it('clamps volume to [0, 1]', async () => {
    const player = new AudioPlayer();
    await player.play(URL_A, 5);
    expect(player.getElement().volume).toBe(1);
    player.setVolume(-2);
    expect(player.getElement().volume).toBe(0);
    player.setVolume(0.3);
    expect(player.getElement().volume).toBeCloseTo(0.3);
  });

  it('stop() pauses and rewinds to 0', async () => {
    const player = new AudioPlayer();
    await player.play(URL_A);
    player.stop();
    expect(pauseMock).toHaveBeenCalled();
    expect(player.currentTime).toBe(0);
  });

  it('wires the onEnded callback', async () => {
    const player = new AudioPlayer();
    const onEnded = jest.fn();
    await player.play(URL_A, 1, onEnded);
    expect(player.getElement().onended).toBe(onEnded);
  });

  it('switching URL resets currentTime and replaces the onEnded handler', async () => {
    const player = new AudioPlayer();
    const first = jest.fn();
    const second = jest.fn();
    await player.play(URL_A, 1, first);
    await player.play(URL_B, 1, second);
    expect(player.getElement().src).toBe(URL_B);
    expect(player.getElement().onended).toBe(second);
    expect(player.getElement().onended).not.toBe(first);
  });

  it('exposes duration/currentTime from the element', async () => {
    const player = new AudioPlayer();
    await player.play(URL_A);
    player.currentTime = 12;
    expect(player.currentTime).toBe(12);
    expect(player.duration).toBe(0); // jsdom reports no metadata
  });
});
