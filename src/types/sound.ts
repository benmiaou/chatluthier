export interface Sound {
  id: string;
  name: string;
  filename: string | null;
  category: string;
  imageFile?: string;
  credit?: string;
  creditUrl?: string;
  display_name?: string;
  contexts?: string[];
  isEnabled?: boolean;
  /** true for sounds coming from external sources (e.g. shared playlists) — hidden from editors */
  isExternal?: boolean;
}

/**
 * Returns true if a sound has at least one tuple where BOTH intensity and context match.
 * This is the correct way to filter — prevents a sound with [dynamic,nature]+[calm,test]
 * from appearing under "dynamic" when filtering by context "test".
 */
export function bgMatchesCategoryAndContext(
  sound: Sound,
  category: BackgroundMusicCategory,
  context: string
): boolean {
  const allContext = context.toLowerCase() === 'all';
  const allCategory = category === 'all';

  if (!sound.contexts?.length) {
    return allContext && allCategory;
  }

  return (sound.contexts as unknown as [string, string][]).some(([cat, scene]) => {
    const categoryMatch = allCategory || cat === category;
    const contextMatch = allContext || scene.toLowerCase() === context.toLowerCase();
    return categoryMatch && contextMatch;
  });
}

/** Returns scene labels from a background music sound's tuple contexts */
export function bgScenes(sound: Sound): string[] {
  if (!sound.contexts?.length) {
    return [];
  }
  return (sound.contexts as unknown as [string, string][]).map(([, scene]) => scene);
}

export type SoundCategory = 'background' | 'ambiance' | 'soundboard';

export type BackgroundMusicCategory = 'calm' | 'dynamic' | 'intense' | 'all';

// Runtime object for BackgroundMusicCategory values
export const BackgroundMusicCategories = {
  CALM: 'calm' as BackgroundMusicCategory,
  DYNAMIC: 'dynamic' as BackgroundMusicCategory,
  INTENSE: 'intense' as BackgroundMusicCategory,
  ALL: 'all' as BackgroundMusicCategory,
};
