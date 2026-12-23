/**
 * editSoundsShared unit tests — constants, parseRawContexts, mapBackendSound,
 * getSoundAssetUrl.
 */

import {
  BACKGROUND_INTENSITY_OPTIONS,
  CATEGORY_LABELS,
  ENDPOINT,
  SOUNDS_TYPE,
  SOUND_CATEGORIES,
  getSoundAssetUrl,
  mapBackendSound,
  parseRawContexts,
} from '../../../src/components/modals/editSoundsShared';
import type { SoundCategory } from '../../../src/types/sound';

describe('constants', () => {
  it('maps every category to its backend type, endpoint and label', () => {
    expect(SOUND_CATEGORIES).toEqual(['background', 'ambiance', 'soundboard']);
    for (const cat of SOUND_CATEGORIES) {
      expect(SOUNDS_TYPE[cat]).toBeTruthy();
      expect(ENDPOINT[cat]).toMatch(/^\//);
      expect(CATEGORY_LABELS[cat]).toBeTruthy();
    }
    expect(SOUNDS_TYPE.background).toBe('backgroundMusic');
    expect(ENDPOINT.ambiance).toBe('/ambianceSounds');
    expect(BACKGROUND_INTENSITY_OPTIONS).toEqual(['calm', 'dynamic', 'intense']);
  });
});

describe('parseRawContexts', () => {
  it('parses array tuples of length >= 2', () => {
    expect(
      parseRawContexts([
        ['calm', 'rain'],
        ['intense', 'battle', 'extra'],
      ])
    ).toEqual([
      ['calm', 'rain'],
      ['intense', 'battle'],
    ]);
  });

  it('parses legacy "(intensity, context)" strings', () => {
    expect(parseRawContexts(['(calm, rain)', '( intense , battle )'])).toEqual([
      ['calm', 'rain'],
      ['intense', 'battle'],
    ]);
  });

  it('drops invalid entries (short arrays, non-matching strings, other types)', () => {
    expect(parseRawContexts([['calm'], 'calm,rain', 42, null, {}, '(bad)'])).toEqual([]);
  });

  it('handles an empty array', () => {
    expect(parseRawContexts([])).toEqual([]);
  });
});

describe('mapBackendSound', () => {
  it('maps a full backend sound', () => {
    const s = mapBackendSound(
      {
        id: 7,
        display_name: 'Rain',
        filename: 'rain.mp3',
        contexts: ['rain'],
        isEnabled: false,
        credit: 'Alice',
        imageFile: 'rain.png',
      },
      'ambiance'
    );
    expect(s).toEqual({
      id: '7',
      name: 'Rain',
      filename: 'rain.mp3',
      category: 'ambiance',
      imageFile: 'rain.png',
      contexts: ['rain'],
      credit: 'Alice',
      isEnabled: false,
    });
  });

  it('falls back to name, filename, image_file and defaults', () => {
    const s = mapBackendSound(
      { name: 'Wind', filename: 'wind.mp3', image_file: 'w.png' },
      'soundboard'
    );
    expect(s.id).toBe('wind.mp3');
    expect(s.name).toBe('Wind');
    expect(s.imageFile).toBe('w.png');
    expect(s.contexts).toEqual([]);
    expect(s.credit).toBe('');
    expect(s.isEnabled).toBe(true);
    // display_name wins over name
    expect(
      mapBackendSound({ display_name: 'D', name: 'N', filename: 'f' }, 'background').name
    ).toBe('D');
    // non-array contexts
    expect(
      mapBackendSound({ filename: 'f', contexts: 'nope' as never }, 'background').contexts
    ).toEqual([]);
  });
});

describe('getSoundAssetUrl', () => {
  it('builds the asset URL per category', () => {
    expect(getSoundAssetUrl('a.mp3', 'background')).toBe('/assets/background/a.mp3');
    expect(getSoundAssetUrl('a.mp3', 'ambiance')).toBe('/assets/ambiance/a.mp3');
    expect(getSoundAssetUrl('a.mp3', 'soundboard')).toBe('/assets/soundboard/a.mp3');
  });

  it('falls back to the generic assets path for unknown categories', () => {
    expect(getSoundAssetUrl('a.mp3', 'unknown' as SoundCategory)).toBe('/assets/undefined/a.mp3');
  });
});
