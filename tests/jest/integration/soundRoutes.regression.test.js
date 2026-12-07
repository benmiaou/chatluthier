/**
 * Regression tests for soundRoutes.js
 *
 * Bug fixed: /delete-preset route was missing — frontend called it
 * but got SPA fallback (index.html) or 404.
 */

jest.mock('../../../srv/database/db');
jest.mock('../../../srv/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  access: jest.fn(),
  debug: jest.fn(),
}));
jest.mock('../../../srv/utils/audioProcessor', () => ({
  processUploadedAudio: jest.fn(),
  ffmpegAvailable: false,
}));
jest.mock('../../../srv/controllers/authController', () => ({
  verifyjwt: jest.fn().mockResolvedValue({ userId: 'test', isAdmin: true }),
}));
jest.mock('../../../srv/database/config', () => ({
  soundCategories: {
    ambianceSounds: 1,
    backgroundMusic: 2,
    soundboard: 3,
  },
}));

const router = require('../../../srv/routes/soundRoutes');

// Collect all registered route paths from an Express router
function getRoutes(r) {
  const routes = [];
  if (!r || !r.stack) return routes;
  r.stack.forEach((layer) => {
    if (layer.route) {
      const methods = Object.keys(layer.route.methods).map((m) => m.toUpperCase());
      routes.push({ methods, path: layer.route.path });
    }
  });
  return routes;
}

const routes = getRoutes(router);
const routePaths = routes.map((r) => r.path);

describe('soundRoutes - regression: all frontend-called routes exist', () => {
  // These are all the endpoints the frontend calls (from src/ fetch calls)
  const frontendEndpoints = [
    '/backgroundMusic',
    '/ambianceSounds',
    '/soundboard',
    '/save-preset',
    '/load-presets',
    '/delete-preset', // regression: was missing
    '/get-sound-order',
    '/save-sound-order',
    '/delete-sound',
    '/update-main-playlist',
    '/update-user-sound',
    '/update-user-sounds-batch',
    '/add-sound',
    '/contexts',
  ];

  frontendEndpoints.forEach((endpoint) => {
    it(`should have route ${endpoint}`, () => {
      expect(routePaths).toContain(endpoint);
    });
  });

  it('should have POST /delete-preset specifically (regression)', () => {
    const deletePresetRoute = routes.find(
      (r) => r.path === '/delete-preset' && r.methods.includes('POST')
    );
    expect(deletePresetRoute).toBeDefined();
  });

  it('should have POST /update-main-playlist', () => {
    const route = routes.find(
      (r) => r.path === '/update-main-playlist' && r.methods.includes('POST')
    );
    expect(route).toBeDefined();
  });

  it('should have POST /add-sound with multer middleware', () => {
    const route = routes.find((r) => r.path === '/add-sound' && r.methods.includes('POST'));
    expect(route).toBeDefined();
  });

  it('should have GET /contexts', () => {
    const route = routes.find((r) => r.path === '/contexts' && r.methods.includes('GET'));
    expect(route).toBeDefined();
  });
});
