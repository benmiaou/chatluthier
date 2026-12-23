/**
 * Central registry of backend API routes.
 * The server mounts routers under /api (see srv/app.js) and apiFetch() prefixes
 * the base URL, so these constants are the route paths without the /api prefix.
 */
export const EP = {
  // auth
  checkSession: '/check-session',
  refreshToken: '/refresh-token',
  register: '/register',
  login: '/login',
  requestPasswordReset: '/request-password-reset',
  getSecretQuestion: '/get-secret-question',
  checkPseudoAvailable: '/check-pseudo-available',
  // sound requests
  requestSound: '/request-sound',
  getRequests: '/get-requests',
  closeRequest: '/close-request',
  // sound library (admin/user editing)
  addSound: '/add-sound',
  updateMainPlaylist: '/update-main-playlist',
  updateUserSoundsBatch: '/update-user-sounds-batch',
  contexts: '/contexts',
  // per-category sound lists + user data
  soundboard: '/soundboard',
  ambianceSounds: '/ambianceSounds',
  backgroundMusic: '/backgroundMusic',
  getSoundOrder: '/get-sound-order',
  saveSoundOrder: '/save-sound-order',
  loadPresets: '/load-presets',
  savePreset: '/save-preset',
  deletePreset: '/delete-preset',
} as const;

export type Endpoint = (typeof EP)[keyof typeof EP];

/** Append query params to a route: withQuery(EP.soundboard, { userId }) → '/soundboard?userId=…' */
export function withQuery(route: string, params: Record<string, string>): string {
  return `${route}?${new URLSearchParams(params).toString()}`;
}
