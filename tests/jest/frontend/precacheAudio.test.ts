/**
 * precacheAudio tests: per-URL failure isolation and cache cap.
 *
 * Regression guard: a single failing URL must not prevent the other URLs from
 * being cached, and one call must not precache an unbounded number of URLs.
 */

import { precacheAudio } from '../../../src/hooks/useAudioPlayer';

describe('precacheAudio', () => {
  const addMock = jest.fn();
  const openMock = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    addMock.mockResolvedValue(undefined);
    openMock.mockResolvedValue({ add: addMock });
    (globalThis as unknown as { caches: unknown }).caches = { open: openMock };
  });

  afterEach(() => {
    delete (globalThis as unknown as { caches?: unknown }).caches;
  });

  it('caches every URL when all succeed', async () => {
    await precacheAudio(['/assets/background/a.mp3', '/assets/background/b.mp3']);
    expect(openMock).toHaveBeenCalledTimes(1);
    expect(addMock).toHaveBeenCalledTimes(2);
    expect(addMock).toHaveBeenCalledWith('/assets/background/a.mp3');
    expect(addMock).toHaveBeenCalledWith('/assets/background/b.mp3');
  });

  it('isolates failures: one bad URL does not prevent caching the others', async () => {
    addMock.mockImplementation((url: string) =>
      url.includes('bad') ? Promise.reject(new Error('404')) : Promise.resolve(undefined)
    );
    await expect(precacheAudio(['/bad.mp3', '/good.mp3'])).resolves.toBeUndefined();
    expect(addMock).toHaveBeenCalledTimes(2);
  });

  it('caps the number of precached URLs per call', async () => {
    const urls = Array.from({ length: 120 }, (_, i) => `/assets/background/s${i}.mp3`);
    await precacheAudio(urls);
    expect(addMock).toHaveBeenCalledTimes(50);
  });

  it('does nothing when the Cache API is unavailable', async () => {
    delete (globalThis as unknown as { caches?: unknown }).caches;
    await expect(precacheAudio(['/a.mp3'])).resolves.toBeUndefined();
    expect(openMock).not.toHaveBeenCalled();
  });

  it('does not throw when opening the cache fails', async () => {
    openMock.mockRejectedValue(new Error('denied'));
    await expect(precacheAudio(['/a.mp3'])).resolves.toBeUndefined();
  });
});
