/**
 * types/sound tests — bgMatchesCategoryAndContext and bgScenes branch coverage.
 */

import { bgMatchesCategoryAndContext, bgScenes } from '../../../src/types/sound';
import type { Sound } from '../../../src/types/sound';

const makeSound = (contexts?: [string, string][]): Sound => ({
  id: '1',
  name: 'Test',
  filename: 't.mp3',
  category: 'background',
  contexts,
});

describe('bgMatchesCategoryAndContext', () => {
  it('matches only when both category and context are all for a sound without contexts', () => {
    const s = makeSound(undefined);
    expect(bgMatchesCategoryAndContext(s, 'all', 'all')).toBe(true);
    expect(bgMatchesCategoryAndContext(s, 'all', 'calm')).toBe(false);
    expect(bgMatchesCategoryAndContext(s, 'combat', 'all')).toBe(false);
  });

  it('matches on any tuple when category and context are all', () => {
    const s = makeSound([
      ['calm', 'rain'],
      ['combat', 'battle'],
    ]);
    expect(bgMatchesCategoryAndContext(s, 'all', 'all')).toBe(true);
  });

  it('matches category only, context only, and is case-insensitive on context', () => {
    const s = makeSound([
      ['calm', 'Rain'],
      ['combat', 'battle'],
    ]);
    expect(bgMatchesCategoryAndContext(s, 'calm', 'all')).toBe(true);
    expect(bgMatchesCategoryAndContext(s, 'all', 'rain')).toBe(true);
    expect(bgMatchesCategoryAndContext(s, 'calm', 'RAIN')).toBe(true);
    expect(bgMatchesCategoryAndContext(s, 'calm', 'battle')).toBe(false);
    expect(bgMatchesCategoryAndContext(s, 'combat', 'rain')).toBe(false);
  });
});

describe('bgScenes', () => {
  it('returns an empty array without contexts', () => {
    expect(bgScenes(makeSound(undefined))).toEqual([]);
    expect(bgScenes(makeSound([]))).toEqual([]);
  });

  it('extracts the scene part of every tuple', () => {
    expect(
      bgScenes(
        makeSound([
          ['calm', 'rain'],
          ['combat', 'battle'],
        ])
      )
    ).toEqual(['rain', 'battle']);
  });
});
