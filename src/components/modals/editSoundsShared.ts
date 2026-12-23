import type { Sound, SoundCategory } from '../../types/sound';
import { EP, type Endpoint } from '../../services/endpoints';

// Backend sound data type (raw API response shape)
export interface BackendSound {
  id?: number | string;
  display_name?: string;
  name?: string;
  filename: string;
  contexts?: string[];
  isEnabled?: boolean;
  credit?: string;
  imageFile?: string;
  image_file?: string;
}

export interface SoundEdit extends Sound {
  filename: string;
  display_name?: string;
  contextEdits?: string[];
  creditEdits?: string;
}

// Maps UI category to backend soundsType value
export const SOUNDS_TYPE: Record<SoundCategory, string> = {
  background: 'backgroundMusic',
  ambiance: 'ambianceSounds',
  soundboard: 'soundboard',
};

// REST endpoint path for each category (from the central EP registry)
export const ENDPOINT: Record<SoundCategory, Endpoint> = {
  background: EP.backgroundMusic,
  ambiance: EP.ambianceSounds,
  soundboard: EP.soundboard,
};

export const BACKGROUND_INTENSITY_OPTIONS = ['calm', 'dynamic', 'intense'];

// All categories in display order, with their UI labels
export const SOUND_CATEGORIES: SoundCategory[] = ['background', 'ambiance', 'soundboard'];

export const CATEGORY_LABELS: Record<SoundCategory, string> = {
  background: 'Background music',
  ambiance: 'Ambiance',
  soundboard: 'Soundboard',
};

/**
 * Parse raw backend contexts into [intensity, context] tuples for background music.
 * Accepts both array tuples (["calm", "rain"]) and legacy string form ("(calm, rain)").
 */
export function parseRawContexts(contexts: unknown[]): [string, string][] {
  return contexts.flatMap((c) => {
    if (Array.isArray(c) && c.length >= 2) {
      return [[String(c[0]), String(c[1])] as [string, string]];
    }
    if (typeof c === 'string') {
      // No `\s*` between the groups: two adjacent variable-length quantifiers
      // caused super-linear backtracking (S8786). Whitespace is removed by the
      // trim() calls below, so behaviour is unchanged.
      const m = /^\(([^,]+),([^)]+)\)$/.exec(c);
      if (m) {
        return [[m[1].trim(), m[2].trim()] as [string, string]];
      }
    }
    return [];
  });
}

/** Map a raw backend payload to a SoundEdit ready for the UI */
export function mapBackendSound(sound: BackendSound, category: SoundCategory): SoundEdit {
  return {
    id: String(sound.id || sound.filename),
    name: sound.display_name || sound.name || sound.filename,
    filename: sound.filename,
    category,
    imageFile: sound.imageFile || sound.image_file,
    contexts: Array.isArray(sound.contexts) ? sound.contexts : [],
    credit: sound.credit || '',
    isEnabled: sound.isEnabled ?? true,
  };
}

/** Build the asset URL for previewing a sound */
export function getSoundAssetUrl(filename: string, category: SoundCategory): string {
  switch (category) {
    case 'background':
      return `/assets/background/${filename}`;
    case 'ambiance':
      return `/assets/ambiance/${filename}`;
    case 'soundboard':
      return `/assets/soundboard/${filename}`;
    default:
      return `/assets/${SOUNDS_TYPE[category]}/${filename}`;
  }
}
