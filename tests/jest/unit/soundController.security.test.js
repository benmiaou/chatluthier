/**
 * Security regression tests for soundController.sql.js
 *
 * Bugs fixed:
 * - addSound crashed when no file uploaded (req.files['file'][0] on undefined)
 * - updateUserSoundsBatch had NO auth check → anyone could modify any user's sounds
 * - updateUserSound had NO auth check
 * - savePreset/loadPresets/getSoundOrderV2/saveSoundOrderV2 had NO auth check
 * - /delete-preset route was missing entirely (frontend called a 404)
 */

jest.mock('../../../srv/database/db');
jest.mock('../../../srv/utils/audioProcessor', () => ({
  processUploadedAudio: jest.fn(),
  ffmpegAvailable: false,
}));

// Use REAL authController for verifyjwt (so we test the real JWT verification)
// but mock the db and config
jest.mock('../../../srv/database/config', () => ({
  soundCategories: {
    ambianceSounds: 1,
    backgroundMusic: 2,
    soundboard: 3,
  },
}));

const jwt = require('jsonwebtoken');
const { createMockRequest, createMockResponse } = require('../utils/testHelpers');
const soundController = require('../../../srv/controllers/soundController.sql');
const db = require('../../../srv/database/db');
const { accessTokenSecret } = require('../../../srv/config/secret')();

function makeToken(userId, isAdmin = false) {
  return jwt.sign({ userId, pseudo: 'test', isAdmin }, accessTokenSecret, { expiresIn: '1h' });
}

describe('soundController - Security Regression Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.query = jest.fn().mockResolvedValue([]);
    db.queryOne = jest.fn().mockResolvedValue(null);
    db.execute = jest.fn().mockResolvedValue({ changes: 1, lastID: 1 });
    db.beginTransaction = jest.fn().mockResolvedValue(undefined);
    db.commit = jest.fn().mockResolvedValue(undefined);
    db.rollback = jest.fn().mockResolvedValue(undefined);
    db.getSoundByFilename = jest.fn().mockResolvedValue({
      id: 1,
      filename: 'test.mp3',
      is_enabled: 1,
      contexts: '[]',
    });
  });

  // ─── addSound ────────────────────────────────────────────────────────────────

  describe('addSound', () => {
    it('should return 400 when no audio file is provided (regression: was crashing)', async () => {
      const token = makeToken('admin1', true);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: { category: 'soundboard', display_name: 'Test', contexts: '[]', credit: '' },
        files: {}, // no files
      });
      const res = createMockResponse();

      await soundController.addSound(req, res);

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toContain('No audio file');
    });

    it('should return 400 when req.files is undefined', async () => {
      const token = makeToken('admin1', true);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: { category: 'soundboard', display_name: 'Test', contexts: '[]' },
        // no files property at all
      });
      const res = createMockResponse();

      await soundController.addSound(req, res);

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toContain('No audio file');
    });

    it('should return 403 when non-admin tries to add sound', async () => {
      const token = makeToken('user1', false);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: { category: 'soundboard', display_name: 'Hack', contexts: '[]' },
        files: { file: [{ originalname: 'hack.mp3', path: '/tmp/hack.mp3' }] },
      });
      const res = createMockResponse();

      await soundController.addSound(req, res);

      expect(res.statusCode).toBe(403);
      expect(res.body.error).toContain('not authorized');
    });

    it('should return 400 when no access token', async () => {
      const req = createMockRequest({
        body: { category: 'soundboard', display_name: 'Test', contexts: '[]' },
        files: { file: [{ originalname: 'test.mp3', path: '/tmp/test.mp3' }] },
      });
      const res = createMockResponse();

      await soundController.addSound(req, res);

      expect(res.statusCode).toBe(400);
    });
  });

  // ─── updateUserSoundsBatch ───────────────────────────────────────────────────

  describe('updateUserSoundsBatch - auth checks (regression: was missing)', () => {
    it('should return 403 when non-admin tries to modify another user', async () => {
      const token = makeToken('user1', false);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: {
          userId: 'victim_user',
          soundsType: 'soundboard',
          changes: [{ filename: 'cat.mp3', isEnabled: false }],
        },
      });
      const res = createMockResponse();

      await soundController.updateUserSoundsBatch(req, res);

      expect(res.statusCode).toBe(403);
      expect(res.body.error).toContain('Not authorized');
    });

    it('should return 401 when token is invalid', async () => {
      const req = createMockRequest({
        cookies: { accessToken: 'invalid.token.here' },
        body: {
          userId: 'user1',
          soundsType: 'soundboard',
          changes: [{ filename: 'cat.mp3', isEnabled: false }],
        },
      });
      const res = createMockResponse();

      await soundController.updateUserSoundsBatch(req, res);

      expect(res.statusCode).toBe(401);
    });

    it('should succeed when user modifies their own sounds', async () => {
      const token = makeToken('user1', false);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: {
          userId: 'user1',
          soundsType: 'soundboard',
          changes: [{ filename: 'test.mp3', isEnabled: false, contexts: ['animal'] }],
        },
      });
      const res = createMockResponse();

      await soundController.updateUserSoundsBatch(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('should succeed when admin modifies any user', async () => {
      const token = makeToken('admin1', true);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: {
          userId: 'any_user',
          soundsType: 'soundboard',
          changes: [{ filename: 'test.mp3', isEnabled: true, contexts: [] }],
        },
      });
      const res = createMockResponse();

      await soundController.updateUserSoundsBatch(req, res);

      expect(res.statusCode).toBe(200);
    });

    it('should return 400 for invalid request data', async () => {
      const token = makeToken('user1', false);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: { userId: 'user1', soundsType: 'soundboard', changes: [] },
      });
      const res = createMockResponse();

      await soundController.updateUserSoundsBatch(req, res);

      expect(res.statusCode).toBe(400);
    });
  });

  // ─── updateUserSound ─────────────────────────────────────────────────────────

  describe('updateUserSound - auth checks (regression: was missing)', () => {
    it('should return 403 when non-admin modifies another user', async () => {
      const token = makeToken('user1', false);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: {
          userId: 'victim',
          soundsType: 'soundboard',
          filename: 'test.mp3',
          isEnabled: false,
        },
      });
      const res = createMockResponse();

      await soundController.updateUserSound(req, res);

      expect(res.statusCode).toBe(403);
    });

    it('should succeed for own userId', async () => {
      const token = makeToken('user1', false);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: {
          userId: 'user1',
          soundsType: 'soundboard',
          filename: 'test.mp3',
          isEnabled: false,
          contexts: ['animal'],
        },
      });
      const res = createMockResponse();

      await soundController.updateUserSound(req, res);

      // Should not be 403
      expect(res.statusCode).not.toBe(403);
    });
  });

  // ─── updateMainPlaylist ──────────────────────────────────────────────────────

  describe('updateMainPlaylist - admin only', () => {
    it('should return 403 when non-admin tries to update main playlist', async () => {
      const token = makeToken('user1', false);
      const req = createMockRequest({
        cookies: { accessToken: token },
        headers: { 'content-type': 'application/json' },
        body: { soundsType: 'soundboard', sounds: [] },
      });
      const res = createMockResponse();

      await soundController.updateMainPlaylist(req, res);

      expect(res.statusCode).toBe(403);
      expect(res.body.error).toContain('not authorized');
    });

    it('should return 400 when no token', async () => {
      const req = createMockRequest({
        headers: { 'content-type': 'application/json' },
        body: { soundsType: 'soundboard', sounds: [] },
      });
      const res = createMockResponse();

      await soundController.updateMainPlaylist(req, res);

      expect(res.statusCode).toBe(400);
    });

    it('should succeed for admin with valid JSON body', async () => {
      const token = makeToken('admin1', true);
      db.query = jest.fn().mockResolvedValue([]);
      const req = createMockRequest({
        cookies: { accessToken: token },
        headers: { 'content-type': 'application/json' },
        body: {
          soundsType: 'soundboard',
          sounds: [
            {
              filename: 'test.mp3',
              display_name: 'Test',
              isEnabled: true,
              contexts: ['general'],
              credit: '',
            },
          ],
        },
      });
      const res = createMockResponse();

      await soundController.updateMainPlaylist(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.message).toContain('updated successfully');
    });
  });

  // ─── deletePreset ────────────────────────────────────────────────────────────

  describe('deletePreset (regression: route was missing)', () => {
    it('should be exported from the controller', () => {
      expect(typeof soundController.deletePreset).toBe('function');
    });

    it('should return 400 when userId or presetName missing', async () => {
      const req = createMockRequest({ body: { userId: 'user1' } });
      const res = createMockResponse();

      await soundController.deletePreset(req, res);

      expect(res.statusCode).toBe(400);
    });

    it('should return 403 when non-admin deletes another user preset', async () => {
      const token = makeToken('user1', false);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: { userId: 'victim', presetName: 'my-preset' },
      });
      const res = createMockResponse();

      await soundController.deletePreset(req, res);

      expect(res.statusCode).toBe(403);
    });

    it('should return 200 when deleting own preset', async () => {
      const token = makeToken('user1', false);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: { userId: 'user1', presetName: 'my-preset' },
      });
      const res = createMockResponse();

      await soundController.deletePreset(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('should return 404 when preset not found', async () => {
      const token = makeToken('user1', false);
      db.execute = jest.fn().mockResolvedValue({ changes: 0 });
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: { userId: 'user1', presetName: 'nonexistent' },
      });
      const res = createMockResponse();

      await soundController.deletePreset(req, res);

      expect(res.statusCode).toBe(404);
    });
  });

  // ─── savePreset / loadPresets auth ──────────────────────────────────────────

  describe('savePreset - auth check (regression: was missing)', () => {
    it('should return 403 when non-admin saves preset for another user', async () => {
      const token = makeToken('user1', false);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: { userId: 'victim', presetName: 'p', presetData: {} },
      });
      const res = createMockResponse();

      await soundController.savePreset(req, res);

      expect(res.statusCode).toBe(403);
    });
  });

  describe('loadPresets - auth check (regression: was missing)', () => {
    it('should return 403 when non-admin loads another user presets', async () => {
      const token = makeToken('user1', false);
      const req = createMockRequest({
        cookies: { accessToken: token },
        query: { userId: 'victim' },
      });
      const res = createMockResponse();

      await soundController.loadPresets(req, res);

      expect(res.statusCode).toBe(403);
    });
  });

  // ─── deleteSound ─────────────────────────────────────────────────────────────

  describe('deleteSound - admin only', () => {
    it('should return 403 when non-admin tries to delete', async () => {
      const token = makeToken('user1', false);
      const req = createMockRequest({
        cookies: { accessToken: token },
        body: { soundType: 'soundboard', filename: 'test.mp3' },
      });
      const res = createMockResponse();

      await soundController.deleteSound(req, res);

      expect(res.statusCode).toBe(403);
    });
  });

  // ─── verifyUserAccess: NO token must be rejected (regression: used to allow) ─

  describe('verifyUserAccess - missing token is rejected (regression)', () => {
    it('should return 401 when no access token is present', async () => {
      const req = createMockRequest({ body: { userId: 'user1' } });

      const access = await soundController.verifyUserAccess(req, 'user1');

      expect(access.ok).toBe(false);
      expect(access.status).toBe(401);
    });

    it('savePreset should return 401 without token', async () => {
      const req = createMockRequest({
        body: { userId: 'user1', presetName: 'p', presetData: { a: 1 } },
      });
      const res = createMockResponse();

      await soundController.savePreset(req, res);

      expect(res.statusCode).toBe(401);
    });

    it('loadPresets should return 401 without token', async () => {
      const req = createMockRequest({ query: { userId: 'user1' } });
      const res = createMockResponse();

      await soundController.loadPresets(req, res);

      expect(res.statusCode).toBe(401);
    });

    it('deletePreset should return 401 without token', async () => {
      const req = createMockRequest({ body: { userId: 'user1', presetName: 'p' } });
      const res = createMockResponse();

      await soundController.deletePreset(req, res);

      expect(res.statusCode).toBe(401);
    });

    it('getSoundOrderV2 should return 401 without token', async () => {
      const req = createMockRequest({ query: { userId: 'user1', soundType: 'soundboard' } });
      const res = createMockResponse();

      await soundController.getSoundOrderV2(req, res);

      expect(res.statusCode).toBe(401);
    });

    it('saveSoundOrderV2 should return 401 without token', async () => {
      const req = createMockRequest({
        body: { userId: 'user1', soundType: 'soundboard', order: ['a.mp3'] },
      });
      const res = createMockResponse();

      await soundController.saveSoundOrderV2(req, res);

      expect(res.statusCode).toBe(401);
    });

    it('updateUserSound should return 401 without token', async () => {
      const req = createMockRequest({
        body: { userId: 'user1', soundsType: 'soundboard', filename: 'test.mp3' },
      });
      const res = createMockResponse();

      await soundController.updateUserSound(req, res);

      expect(res.statusCode).toBe(401);
    });

    it('updateUserSoundsBatch should return 401 without token', async () => {
      const req = createMockRequest({
        body: {
          userId: 'user1',
          soundsType: 'soundboard',
          changes: [{ filename: 'test.mp3', isEnabled: false }],
        },
      });
      const res = createMockResponse();

      await soundController.updateUserSoundsBatch(req, res);

      expect(res.statusCode).toBe(401);
    });
  });
});
