import type { Sound } from '../types/sound';
import { apiFetch } from './api';
import { withQuery } from './endpoints';

/**
 * Fetch a category's base sound list and merge the user's overrides on top
 * (matched by filename), normalizing `name` from display_name/filename.
 * Disabled sounds are filtered out. Shared by the soundboard / ambiance /
 * background-music hooks.
 */
export async function fetchMergedSounds(userId: string | null, endpoint: string): Promise<Sound[]> {
  const main = await apiFetch<Sound[]>(endpoint);
  let userSounds: Sound[] = [];
  if (userId) {
    userSounds = await apiFetch<Sound[]>(withQuery(endpoint, { userId }));
  }
  return main
    .map((s) => {
      const u = userSounds.find((us) => us.filename === s.filename);
      const base = u ? { ...s, ...u } : s;
      return { ...base, name: base.name ?? base.display_name ?? base.filename };
    })
    .filter((s) => s.isEnabled !== false);
}
