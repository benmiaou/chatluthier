/**
 * Coverage-completion tests for srv/controllers/soundController.sql.js
 * (ffmpegAvailable = false variant).
 *
 * Goal: drive every exported handler through all of its reachable branches —
 * success paths, DB errors, validation errors, auth failures (anonymous /
 * other-user / admin / invalid token) and edge-case payloads.
 *
 * Mocking strategy (same as the existing soundController.*.test.js files):
 *  - srv/database/db is automocked; each test reassigns the methods it needs.
 *  - authController is mocked so verifyjwt can be resolved/rejected per test.
 *  - config is mocked with the real category ids PLUS a `weirdCategory: 99`
 *    entry so the `default:` arms of the categoryId switches (truthy but
 *    unknown id) can be reached.
 *  - audioProcessor is mocked with ffmpegAvailable: false (the `true` variant
 *    lives in soundController.cov100-ffmpeg.test.js because the controller
 *    destructures ffmpegAvailable at require time).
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
  verifyjwt: jest.fn(),
}));
jest.mock('../../../srv/database/config', () => ({
  soundCategories: {
    ambianceSounds: 1,
    backgroundMusic: 2,
    soundboard: 3,
    weirdCategory: 99, // truthy id with no switch case -> exercises `default:` arms
  },
}));

const fs = require('node:fs');
const soundController = require('../../../srv/controllers/soundController.sql');
const db = require('../../../srv/database/db');
const { verifyjwt } = require('../../../srv/controllers/authController');
const { createMockRequest, createMockResponse } = require('../utils/testHelpers');

const USER_TOKEN = { userId: 'u1', email: 'u1@example.com', isAdmin: false };
const ADMIN_TOKEN = { userId: 'admin1', email: 'admin@example.com', isAdmin: true };

function reqWithToken(tokenPayload, overrides = {}) {
  verifyjwt.mockResolvedValue(tokenPayload);
  return createMockRequest({ cookies: { accessToken: 'tok' }, ...overrides });
}

function adminReq(overrides = {}) {
  return reqWithToken(ADMIN_TOKEN, overrides);
}

function userReq(overrides = {}) {
  return reqWithToken(USER_TOKEN, overrides);
}

function setupDb(overrides = {}) {
  db.query = jest.fn().mockResolvedValue([]);
  db.queryOne = jest.fn().mockResolvedValue(null);
  db.execute = jest.fn().mockResolvedValue({ changes: 1, lastID: 1 });
  db.beginTransaction = jest.fn().mockResolvedValue(undefined);
  db.commit = jest.fn().mockResolvedValue(undefined);
  db.rollback = jest.fn().mockResolvedValue(undefined);
  db.getSoundByFilename = jest
    .fn()
    .mockResolvedValue({ id: 1, filename: 'known.mp3', is_enabled: 1, contexts: '["a"]' });
  Object.assign(db, overrides);
}

describe('soundController cov100 (ffmpeg disabled)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    soundController.invalidateBaseSoundsCache();
    verifyjwt.mockResolvedValue(USER_TOKEN);
    setupDb();
  });

  // ─── getData / getUserSoundsWithOverrides ──────────────────────────────────

  describe('getData', () => {
    const baseRows = [
      {
        id: 1,
        filename: 'a.mp3',
        display_name: 'A',
        image_file: 'a.png',
        contexts: '["x","y"]',
        credit: 'c1',
        is_enabled: 1,
      },
      {
        id: 2,
        filename: 'b.mp3',
        display_name: 'B',
        image_file: null,
        contexts: null,
        credit: '',
        is_enabled: 0,
      },
      {
        id: 3,
        filename: 'c.mp3',
        display_name: 'C',
        image_file: null,
        contexts: 'bad-json',
        credit: '',
        is_enabled: 1,
      },
      {
        id: 4,
        filename: 'd.mp3',
        display_name: 'D',
        image_file: null,
        contexts: '["z"]',
        credit: '',
        is_enabled: 1,
      },
      {
        id: 5,
        filename: 'e.mp3',
        display_name: 'E',
        image_file: null,
        contexts: null,
        credit: '',
        is_enabled: 0,
      },
    ];
    const overrideRows = [
      { sound_id: 1, is_enabled: 0, contexts: '["o"]' }, // override contexts valid, is_enabled 0
      { sound_id: 2, is_enabled: null, contexts: 'bad-json' }, // override contexts unparsable
      { sound_id: 3, is_enabled: 1, contexts: null }, // override contexts null -> fall back to server
    ];

    function mockGetDataQueries() {
      db.query = jest.fn().mockImplementation((sql) => {
        if (typeof sql === 'string' && sql.includes('user_sound_overrides')) {
          return Promise.resolve(overrideRows);
        }
        return Promise.resolve(baseRows);
      });
    }

    it.each(['ambianceSounds', 'backgroundMusic', 'soundboard'])(
      'maps server defaults for %s (no user)',
      async (category) => {
        db.query = jest.fn().mockResolvedValue(baseRows);
        const result = await soundController.getData(null, category);
        expect(result).toHaveLength(5);
        expect(result[0]).toEqual({
          filename: 'a.mp3',
          display_name: 'A',
          imageFile: 'a.png',
          contexts: ['x', 'y'],
          credit: 'c1',
          isEnabled: true,
        });
        // malformed contexts fall back to []
        expect(result[2].contexts).toEqual([]);
        expect(result[1].isEnabled).toBe(false);
      }
    );

    it('returns [] for a category with an unknown (truthy) id — getData switch default', async () => {
      const result = await soundController.getData(null, 'weirdCategory');
      expect(result).toEqual([]);
      expect(db.query).not.toHaveBeenCalled();
    });

    it.each(['ambianceSounds', 'backgroundMusic', 'soundboard'])(
      'applies user overrides for %s (all override/context combinations)',
      async (category) => {
        mockGetDataQueries();
        const result = await soundController.getData('u1', category);
        expect(result).toHaveLength(5);
        // sound 1: override contexts parsed, is_enabled 0 -> false
        expect(result[0].contexts).toEqual(['o']);
        expect(result[0].isEnabled).toBe(false);
        // sound 2: override contexts unparsable -> [], is_enabled null -> server (0)
        expect(result[1].contexts).toEqual([]);
        expect(result[1].isEnabled).toBe(false);
        // sound 3: override contexts null -> server contexts unparsable -> []
        expect(result[2].contexts).toEqual([]);
        expect(result[2].isEnabled).toBe(true);
        // sound 4: no override -> server contexts, server enabled
        expect(result[3].contexts).toEqual(['z']);
        expect(result[3].isEnabled).toBe(true);
        // sound 5: no override, server contexts null -> []
        expect(result[4].contexts).toEqual([]);
      }
    );

    it('handles a user with no overrides at all', async () => {
      db.query = jest.fn().mockImplementation((sql) => {
        if (typeof sql === 'string' && sql.includes('user_sound_overrides')) {
          return Promise.resolve([]);
        }
        return Promise.resolve(baseRows);
      });
      const result = await soundController.getData('u1', 'soundboard');
      expect(result).toHaveLength(5);
      expect(result[0].contexts).toEqual(['x', 'y']);
    });
  });

  // ─── deleteSound ───────────────────────────────────────────────────────────

  describe('deleteSound', () => {
    it('returns 400 when the access token is missing', async () => {
      const res = createMockResponse();
      await soundController.deleteSound(
        createMockRequest({ body: { soundType: 'soundboard', filename: 'a.mp3' } }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Missing ID token.');
    });

    it('returns 500 when verifyjwt throws (outer catch)', async () => {
      verifyjwt.mockRejectedValue(new Error('bad token'));
      const res = createMockResponse();
      await soundController.deleteSound(
        createMockRequest({
          cookies: { accessToken: 'tok' },
          body: { soundType: 'soundboard', filename: 'a.mp3' },
        }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Failed to delete sound.');
    });

    it('returns 400 for an unknown sound category', async () => {
      const res = createMockResponse();
      await soundController.deleteSound(
        adminReq({ body: { soundType: 'nope', filename: 'a.mp3' } }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid sound category.');
    });

    it('returns 400 for a category id with no table mapping (switch default)', async () => {
      const res = createMockResponse();
      await soundController.deleteSound(
        adminReq({ body: { soundType: 'weirdCategory', filename: 'a.mp3' } }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid category ID.');
    });

    it.each(['ambianceSounds', 'backgroundMusic', 'soundboard'])(
      'deletes a sound from the %s table',
      async (soundType) => {
        const res = createMockResponse();
        await soundController.deleteSound(
          adminReq({ body: { soundType, filename: 'a.mp3' } }),
          res
        );
        expect(res.statusCode).toBe(200);
        expect(res.body.message).toBe('Sound deleted successfully.');
        expect(db.commit).toHaveBeenCalled();
        expect(db.execute).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM'), ['a.mp3']);
      }
    );

    it('rolls back and returns 404 when the sound does not exist (changes = 0)', async () => {
      db.execute = jest.fn().mockResolvedValue({ changes: 0 });
      const res = createMockResponse();
      await soundController.deleteSound(
        adminReq({ body: { soundType: 'soundboard', filename: 'ghost.mp3' } }),
        res
      );
      expect(res.statusCode).toBe(404);
      expect(res.body.error).toBe('Sound not found.');
      expect(db.rollback).toHaveBeenCalled();
      expect(db.commit).not.toHaveBeenCalled();
    });

    it('rolls back and returns 500 when the DELETE throws (inner catch)', async () => {
      db.execute = jest.fn().mockRejectedValue(new Error('SQLITE_BUSY'));
      const res = createMockResponse();
      await soundController.deleteSound(
        adminReq({ body: { soundType: 'soundboard', filename: 'a.mp3' } }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Failed to delete sound.');
      expect(db.rollback).toHaveBeenCalled();
    });
  });

  // ─── addSound ──────────────────────────────────────────────────────────────

  describe('addSound', () => {
    let renameSpy;
    beforeEach(() => {
      renameSpy = jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
    });
    afterEach(() => {
      renameSpy.mockRestore();
    });

    function uploadReq(body, files) {
      return adminReq({ body, files });
    }

    it('returns 400 for an unknown category', async () => {
      const res = createMockResponse();
      await soundController.addSound(
        uploadReq(
          { category: 'nope', display_name: 'X', contexts: '[]' },
          { file: [{ originalname: 'x.mp3', path: '/tmp/x' }] }
        ),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid sound category.');
    });

    it('returns 400 when the category string has no switch arm (default arm)', async () => {
      const res = createMockResponse();
      await soundController.addSound(
        uploadReq(
          { category: 'weirdCategory', display_name: 'X', contexts: '[]' },
          { file: [{ originalname: 'x.mp3', path: '/tmp/x' }] }
        ),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid sound category.');
      expect(renameSpy).not.toHaveBeenCalled();
    });

    it('adds a backgroundMusic sound (table with image_file, credit provided)', async () => {
      db.query = jest.fn().mockResolvedValue([]); // no duplicate
      const res = createMockResponse();
      await soundController.addSound(
        uploadReq(
          { category: 'backgroundMusic', display_name: 'BG', contexts: '["c1"]', credit: 'me' },
          { file: [{ originalname: 'bg.mp3', path: '/tmp/bg' }] }
        ),
        res
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.message).toBe('Sound added successfully.');
      expect(res.body.normalized).toBe(false);
      expect(renameSpy).toHaveBeenCalledWith(
        '/tmp/bg',
        expect.stringMatching(/background[/\\]bg\.mp3$/)
      );
      const insert = db.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO'));
      expect(insert[0]).toContain('background_sounds');
      expect(insert[1]).toEqual(['bg.mp3', 'BG', null, 'me', '["c1"]', true]);
    });

    it('adds an ambiance sound with an image and no credit (image rename + credit fallback)', async () => {
      db.query = jest.fn().mockResolvedValue([]);
      const res = createMockResponse();
      await soundController.addSound(
        uploadReq(
          { category: 'ambianceSounds', display_name: 'Amb', contexts: '[]' },
          {
            file: [{ originalname: 'amb.wav', path: '/tmp/amb' }],
            imageFile: [{ originalname: 'pic.png', path: '/tmp/pic' }],
          }
        ),
        res
      );
      expect(res.statusCode).toBe(200);
      expect(renameSpy).toHaveBeenCalledWith(
        '/tmp/amb',
        expect.stringMatching(/ambiance[/\\]amb\.wav$/)
      );
      expect(renameSpy).toHaveBeenCalledWith(
        '/tmp/pic',
        expect.stringMatching(/images[/\\]backgrounds[/\\]pic\.png$/)
      );
      const insert = db.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO'));
      expect(insert[0]).toContain('ambiance_sounds');
      // sanitizedImageFileName present, credit || '' -> ''
      expect(insert[1]).toEqual(['amb.wav', 'Amb', 'pic.png', '', '[]', true]);
    });

    it('adds an ambiance sound without an image (imageFilePath stays unset)', async () => {
      db.query = jest.fn().mockResolvedValue([]);
      const res = createMockResponse();
      await soundController.addSound(
        uploadReq(
          { category: 'ambianceSounds', display_name: 'Amb2', contexts: '[]', credit: 'c' },
          { file: [{ originalname: 'amb2.ogg', path: '/tmp/amb2' }] }
        ),
        res
      );
      expect(res.statusCode).toBe(200);
      expect(renameSpy).toHaveBeenCalledTimes(1); // audio only
      const insert = db.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO'));
      expect(insert[1]).toEqual(['amb2.ogg', 'Amb2', null, 'c', '[]', true]);
    });

    it('returns 409 when the in-transaction duplicate check finds the filename', async () => {
      db.query = jest
        .fn()
        .mockResolvedValueOnce([]) // early check: no duplicate
        .mockResolvedValueOnce([{ id: 9 }]); // in-transaction check: duplicate
      const res = createMockResponse();
      await soundController.addSound(
        uploadReq(
          { category: 'soundboard', display_name: 'S', contexts: '[]' },
          { file: [{ originalname: 'dup.mp3', path: '/tmp/dup' }] }
        ),
        res
      );
      expect(res.statusCode).toBe(409);
      expect(res.body.error).toMatch(/already exists/);
      expect(db.rollback).toHaveBeenCalled();
      expect(db.execute).not.toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO'),
        expect.anything()
      );
    });

    it('returns 400 when contexts is not valid JSON', async () => {
      db.query = jest.fn().mockResolvedValue([]);
      const res = createMockResponse();
      await soundController.addSound(
        uploadReq(
          { category: 'soundboard', display_name: 'S', contexts: '{oops' },
          { file: [{ originalname: 'ctx.mp3', path: '/tmp/ctx' }] }
        ),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid contexts format.');
      expect(res.body.details).toBeDefined();
    });

    it('rolls back and returns 500 when the INSERT fails (inner catch)', async () => {
      db.query = jest.fn().mockResolvedValue([]);
      db.execute = jest.fn().mockRejectedValue(new Error('UNIQUE constraint failed'));
      const res = createMockResponse();
      await soundController.addSound(
        uploadReq(
          { category: 'soundboard', display_name: 'S', contexts: '[]' },
          { file: [{ originalname: 'fail.mp3', path: '/tmp/fail' }] }
        ),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Failed to add sound.');
      expect(db.rollback).toHaveBeenCalled();
    });

    it('returns 500 when verifyjwt throws (outer catch)', async () => {
      verifyjwt.mockRejectedValue(new Error('bad token'));
      const res = createMockResponse();
      await soundController.addSound(
        createMockRequest({
          cookies: { accessToken: 'tok' },
          body: { category: 'soundboard', display_name: 'S', contexts: '[]' },
          files: { file: [{ originalname: 'x.mp3', path: '/tmp/x' }] },
        }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Failed to add sound.');
    });
  });

  // ─── updateMainPlaylist ────────────────────────────────────────────────────

  describe('updateMainPlaylist', () => {
    it('returns 400 for an unknown soundsType (categoryId falsy)', async () => {
      const res = createMockResponse();
      await soundController.updateMainPlaylist(
        adminReq({
          headers: { 'content-type': 'application/json' },
          body: { soundsType: 'nope', sounds: [] },
        }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid sound category.');
    });

    it('returns 400 when the category id has no table (getCategoryIdAndTableName default)', async () => {
      const res = createMockResponse();
      await soundController.updateMainPlaylist(
        adminReq({
          headers: { 'content-type': 'application/json' },
          body: { soundsType: 'weirdCategory', sounds: [] },
        }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid sound category.');
    });

    it('replaces the whole playlist (backgroundMusic, varied sound fields)', async () => {
      const res = createMockResponse();
      await soundController.updateMainPlaylist(
        adminReq({
          headers: { 'content-type': 'application/json' },
          body: {
            soundsType: 'backgroundMusic',
            sounds: [
              {
                filename: 'a.mp3',
                display_name: 'A',
                contexts: ['x'],
                credit: 'c',
                imageFile: 'a.png',
                isEnabled: false,
              },
              { filename: 'b.mp3', display_name: 'B' }, // no contexts/credit/image/isEnabled
            ],
          },
        }),
        res
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.message).toBe('Main playlist updated successfully.');
      expect(db.execute).toHaveBeenCalledWith('DELETE FROM background_sounds');
      const inserts = db.execute.mock.calls.filter(([sql]) => sql.includes('INSERT INTO'));
      expect(inserts).toHaveLength(2);
      expect(inserts[0][0]).toContain('background_sounds');
      expect(inserts[0][1]).toEqual(['a.mp3', 'A', 'a.png', 'c', '["x"]', false]);
      // defaults: imageFile null, credit '', contexts [], isEnabled true
      expect(inserts[1][1]).toEqual(['b.mp3', 'B', null, '', '[]', true]);
      expect(db.commit).toHaveBeenCalled();
    });

    describe('with image uploads (multipart)', () => {
      let renameSpy, existsSpy, mkdirSpy;
      beforeEach(() => {
        renameSpy = jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
        existsSpy = jest.spyOn(fs, 'existsSync').mockReturnValue(false); // -> mkdirSync branch
        mkdirSpy = jest.spyOn(fs, 'mkdirSync').mockImplementation(() => {});
      });
      afterEach(() => {
        renameSpy.mockRestore();
        existsSpy.mockRestore();
        mkdirSpy.mockRestore();
      });

      function multipartReq({ exists = false, fileMapping, imageFiles }) {
        existsSpy.mockReturnValue(exists);
        return adminReq({
          headers: { 'content-type': 'multipart/form-data' },
          body: {
            soundsType: 'ambianceSounds',
            sounds: JSON.stringify([
              { filename: 'a.mp3', display_name: 'A' },
              { filename: 'b.mp3', display_name: 'B' },
            ]),
            fileMapping: fileMapping ? JSON.stringify(fileMapping) : undefined,
          },
          files: { imageFiles },
        });
      }

      it('moves images, creates the dir when missing, applies fileMapping', async () => {
        const res = createMockResponse();
        await soundController.updateMainPlaylist(
          multipartReq({
            exists: false,
            fileMapping: { 'img1.png': 'a.mp3' }, // img2.png unmapped, third file has no originalname
            imageFiles: [
              { originalname: 'img1.png', path: '/tmp/i1' },
              { originalname: 'img2.png', path: '/tmp/i2' },
              { path: '/tmp/i3' }, // no originalname -> skipped
            ],
          }),
          res
        );
        expect(res.statusCode).toBe(200);
        expect(mkdirSpy).toHaveBeenCalled(); // imageDir did not exist
        expect(renameSpy).toHaveBeenCalledWith('/tmp/i1', expect.stringMatching(/img1\.png$/));
        expect(renameSpy).toHaveBeenCalledWith('/tmp/i2', expect.stringMatching(/img2\.png$/));
        expect(renameSpy).toHaveBeenCalledTimes(2);
        // a.mp3 gets the newly uploaded image, b.mp3 does not
        const inserts = db.execute.mock.calls.filter(([sql]) => sql.includes('INSERT INTO'));
        expect(inserts[0][1][2]).toBe('img1.png'); // image_file column for a.mp3
        expect(inserts[1][1][2]).toBe(null); // b.mp3 keeps null
      });

      it('skips mkdirSync when the image dir already exists', async () => {
        const res = createMockResponse();
        await soundController.updateMainPlaylist(
          multipartReq({
            exists: true,
            fileMapping: {},
            imageFiles: [{ originalname: 'img1.png', path: '/tmp/i1' }],
          }),
          res
        );
        expect(res.statusCode).toBe(200);
        expect(mkdirSpy).not.toHaveBeenCalled();
        expect(renameSpy).toHaveBeenCalledTimes(1);
      });
    });

    it('rolls back and returns 500 when a statement fails (inner catch)', async () => {
      db.execute = jest.fn().mockRejectedValue(new Error('SQLITE_ERROR'));
      const res = createMockResponse();
      await soundController.updateMainPlaylist(
        adminReq({
          headers: { 'content-type': 'application/json' },
          body: {
            soundsType: 'soundboard',
            sounds: [{ filename: 'a.mp3', display_name: 'A' }],
          },
        }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Failed to update main playlist.');
      expect(db.rollback).toHaveBeenCalled();
    });

    it('returns 500 when verifyjwt throws (outer catch)', async () => {
      verifyjwt.mockRejectedValue(new Error('bad token'));
      const res = createMockResponse();
      await soundController.updateMainPlaylist(
        createMockRequest({
          cookies: { accessToken: 'tok' },
          headers: { 'content-type': 'application/json' },
          body: { soundsType: 'soundboard', sounds: [] },
        }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Failed to update main playlist.');
    });
  });

  // ─── updateUserSound ───────────────────────────────────────────────────────

  describe('updateUserSound', () => {
    it.each([
      [{ soundsType: 'soundboard', filename: 'a.mp3' }, 'userId'],
      [{ userId: 'u1', filename: 'a.mp3' }, 'soundsType'],
      [{ userId: 'u1', soundsType: 'soundboard' }, 'filename'],
    ])('returns 400 when %s is missing', async (body, missing) => {
      const res = createMockResponse();
      await soundController.updateUserSound(userReq({ body }), res);
      expect(res.statusCode).toBe(400);
      expect(res.body).toBe('Invalid data');
      expect(missing).toBeDefined();
    });

    it('returns 400 for an unknown soundsType', async () => {
      const res = createMockResponse();
      await soundController.updateUserSound(
        userReq({ body: { userId: 'u1', soundsType: 'nope', filename: 'a.mp3' } }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid sound category.');
    });

    it('returns 404 when the sound does not exist', async () => {
      db.getSoundByFilename = jest.fn().mockResolvedValue(null);
      const res = createMockResponse();
      await soundController.updateUserSound(
        userReq({ body: { userId: 'u1', soundsType: 'soundboard', filename: 'ghost.mp3' } }),
        res
      );
      expect(res.statusCode).toBe(404);
      expect(res.body.error).toBe('Sound not found.');
    });

    it('returns 400 when the category id has no sound-type mapping (switch default)', async () => {
      const res = createMockResponse();
      await soundController.updateUserSound(
        userReq({ body: { userId: 'u1', soundsType: 'weirdCategory', filename: 'known.mp3' } }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid category ID.');
    });

    it('returns 400 when contexts is a malformed JSON string', async () => {
      const res = createMockResponse();
      await soundController.updateUserSound(
        userReq({
          body: { userId: 'u1', soundsType: 'soundboard', filename: 'known.mp3', contexts: '{bad' },
        }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid contexts format.');
    });

    it('upserts an override for ambianceSounds (isEnabled false -> 0, contexts string)', async () => {
      const res = createMockResponse();
      await soundController.updateUserSound(
        userReq({
          body: {
            userId: 'u1',
            soundsType: 'ambianceSounds',
            filename: 'known.mp3',
            isEnabled: false,
            contexts: '["b"]',
          },
        }),
        res
      );
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe('Data updated successfully');
      const upsert = db.execute.mock.calls.find(([sql]) =>
        sql.includes('INSERT INTO user_sound_overrides')
      );
      expect(upsert[1]).toEqual(['u1', 'ambiance', 1, 0, '["b"]']);
      expect(db.commit).toHaveBeenCalled();
    });

    it('prunes the override when values match the server defaults (DELETE branch)', async () => {
      // server sound: is_enabled 1, contexts '["a"]'; body sends matching contexts only
      const res = createMockResponse();
      await soundController.updateUserSound(
        userReq({
          body: {
            userId: 'u1',
            soundsType: 'backgroundMusic',
            filename: 'known.mp3',
            contexts: '["a"]',
          },
        }),
        res
      );
      expect(res.statusCode).toBe(200);
      const del = db.execute.mock.calls.find(([sql]) =>
        sql.includes('DELETE FROM user_sound_overrides')
      );
      expect(del[1]).toEqual(['u1', 'background', 1]);
      expect(db.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO'))).toBe(false);
    });

    it('accepts contexts as a non-string value and stores it (cond-expr false side)', async () => {
      const res = createMockResponse();
      await soundController.updateUserSound(
        userReq({
          body: {
            userId: 'u1',
            soundsType: 'soundboard',
            filename: 'known.mp3',
            contexts: ['x', 'y'],
          },
        }),
        res
      );
      expect(res.statusCode).toBe(200);
      const upsert = db.execute.mock.calls.find(([sql]) =>
        sql.includes('INSERT INTO user_sound_overrides')
      );
      // isEnabled undefined -> enabledVal null; contexts provided -> JSON
      expect(upsert[1]).toEqual(['u1', 'soundboard', 1, null, '["x","y"]']);
    });

    it('treats contexts: null like "not provided" (parsedContexts stays null)', async () => {
      const res = createMockResponse();
      await soundController.updateUserSound(
        userReq({
          body: {
            userId: 'u1',
            soundsType: 'soundboard',
            filename: 'known.mp3',
            isEnabled: false,
            contexts: null,
          },
        }),
        res
      );
      expect(res.statusCode).toBe(200);
      const upsert = db.execute.mock.calls.find(([sql]) =>
        sql.includes('INSERT INTO user_sound_overrides')
      );
      expect(upsert[1]).toEqual(['u1', 'soundboard', 1, 0, null]);
    });

    it('stores enabledVal = 1 when isEnabled is true and differs from the server default', async () => {
      db.getSoundByFilename = jest
        .fn()
        .mockResolvedValue({ id: 2, filename: 'known.mp3', is_enabled: 0, contexts: null });
      const res = createMockResponse();
      await soundController.updateUserSound(
        userReq({
          body: { userId: 'u1', soundsType: 'soundboard', filename: 'known.mp3', isEnabled: true },
        }),
        res
      );
      expect(res.statusCode).toBe(200);
      const upsert = db.execute.mock.calls.find(([sql]) =>
        sql.includes('INSERT INTO user_sound_overrides')
      );
      expect(upsert[1]).toEqual(['u1', 'soundboard', 2, 1, null]);
    });

    it('tolerates unparsable server contexts when computing defaults (catch arm)', async () => {
      db.getSoundByFilename = jest
        .fn()
        .mockResolvedValue({ id: 3, filename: 'known.mp3', is_enabled: 1, contexts: 'not-json' });
      const res = createMockResponse();
      // no isEnabled/contexts in body -> both match defaults -> DELETE
      await soundController.updateUserSound(
        userReq({ body: { userId: 'u1', soundsType: 'soundboard', filename: 'known.mp3' } }),
        res
      );
      expect(res.statusCode).toBe(200);
      expect(
        db.execute.mock.calls.some(([sql]) => sql.includes('DELETE FROM user_sound_overrides'))
      ).toBe(true);
    });

    it('returns 500 when the override write fails (inner catch)', async () => {
      db.execute = jest.fn().mockRejectedValue(new Error('db down'));
      const res = createMockResponse();
      await soundController.updateUserSound(
        userReq({
          body: { userId: 'u1', soundsType: 'soundboard', filename: 'known.mp3', isEnabled: false },
        }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body).toBe('Failed to update user sound');
      expect(db.rollback).toHaveBeenCalled();
    });

    it('returns 500 when getSoundByFilename throws (outer catch)', async () => {
      db.getSoundByFilename = jest.fn().mockRejectedValue(new Error('db down'));
      const res = createMockResponse();
      await soundController.updateUserSound(
        userReq({ body: { userId: 'u1', soundsType: 'soundboard', filename: 'known.mp3' } }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body).toBe('Internal server error');
    });
  });

  // ─── savePreset ────────────────────────────────────────────────────────────

  describe('savePreset', () => {
    it.each([
      [{ presetName: 'p', presetData: {} }],
      [{ userId: 'u1', presetData: {} }],
      [{ userId: 'u1', presetName: 'p' }],
    ])('returns 400 when a field is missing: %j', async (body) => {
      const res = createMockResponse();
      await soundController.savePreset(userReq({ body }), res);
      expect(res.statusCode).toBe(400);
      expect(res.body).toBe('Invalid data');
    });

    it('inserts a new preset when none exists', async () => {
      db.queryOne = jest.fn().mockResolvedValue(null);
      const res = createMockResponse();
      await soundController.savePreset(
        userReq({ body: { userId: 'u1', presetName: 'p1', presetData: { a: 1 } } }),
        res
      );
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ success: true, message: 'Preset saved successfully' });
      const insert = db.execute.mock.calls.find(([sql]) =>
        sql.includes('INSERT INTO user_presets')
      );
      expect(insert[1]).toEqual(['u1', 'p1', '{"a":1}']);
      expect(db.commit).toHaveBeenCalled();
    });

    it('updates an existing preset', async () => {
      db.queryOne = jest.fn().mockResolvedValue({ id: 42 });
      const res = createMockResponse();
      await soundController.savePreset(
        userReq({ body: { userId: 'u1', presetName: 'p1', presetData: [1, 2] } }),
        res
      );
      expect(res.statusCode).toBe(200);
      const update = db.execute.mock.calls.find(([sql]) => sql.includes('UPDATE user_presets'));
      expect(update[1]).toEqual(['[1,2]', 42]);
    });

    it('rolls back and returns 500 when the write fails (inner catch)', async () => {
      db.queryOne = jest.fn().mockResolvedValue(null);
      db.execute = jest.fn().mockRejectedValue(new Error('db down'));
      const res = createMockResponse();
      await soundController.savePreset(
        userReq({ body: { userId: 'u1', presetName: 'p1', presetData: {} } }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body).toBe('Failed to save preset');
      expect(db.rollback).toHaveBeenCalled();
    });

    it('returns 500 when beginTransaction throws (outer catch)', async () => {
      db.beginTransaction = jest.fn().mockRejectedValue(new Error('no tx'));
      const res = createMockResponse();
      await soundController.savePreset(
        userReq({ body: { userId: 'u1', presetName: 'p1', presetData: {} } }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body).toBe('Internal server error');
    });
  });

  // ─── loadPresets ───────────────────────────────────────────────────────────

  describe('loadPresets', () => {
    it('returns 400 when userId is missing', async () => {
      const res = createMockResponse();
      await soundController.loadPresets(userReq({ query: {} }), res);
      expect(res.statusCode).toBe(400);
      expect(res.body).toBe('User ID is required');
    });

    it('returns parsed presets, falling back to {} for malformed preset_data', async () => {
      db.query = jest.fn().mockResolvedValue([
        { preset_name: 'p1', preset_data: '{"a":1}' },
        { preset_name: 'p2', preset_data: 'not-json' },
      ]);
      const res = createMockResponse();
      await soundController.loadPresets(userReq({ query: { userId: 'u1' } }), res);
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ presets: { p1: { a: 1 }, p2: {} } });
    });

    it('returns 500 when the query fails', async () => {
      db.query = jest.fn().mockRejectedValue(new Error('db down'));
      const res = createMockResponse();
      await soundController.loadPresets(userReq({ query: { userId: 'u1' } }), res);
      expect(res.statusCode).toBe(500);
      expect(res.body).toBe('Failed to load presets');
    });
  });

  // ─── getSoundOrderV2 ───────────────────────────────────────────────────────

  describe('getSoundOrderV2', () => {
    it('returns 400 when userId or soundType is missing', async () => {
      const res1 = createMockResponse();
      await soundController.getSoundOrderV2(userReq({ query: { soundType: 'soundboard' } }), res1);
      expect(res1.statusCode).toBe(400);
      const res2 = createMockResponse();
      await soundController.getSoundOrderV2(userReq({ query: { userId: 'u1' } }), res2);
      expect(res2.statusCode).toBe(400);
      expect(res2.body).toBe('User ID and sound type are required');
    });

    it('returns 400 for an unknown soundType', async () => {
      const res = createMockResponse();
      await soundController.getSoundOrderV2(
        userReq({ query: { userId: 'u1', soundType: 'nope' } }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid sound category.');
    });

    it('returns 400 for a category id with no mapping (switch default)', async () => {
      const res = createMockResponse();
      await soundController.getSoundOrderV2(
        userReq({ query: { userId: 'u1', soundType: 'weirdCategory' } }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid category ID.');
    });

    it.each(['ambianceSounds', 'backgroundMusic', 'soundboard'])(
      'returns the parsed order for %s',
      async (soundType) => {
        db.queryOne = jest.fn().mockResolvedValue({ sound_order: '["a.mp3","b.mp3"]' });
        const res = createMockResponse();
        await soundController.getSoundOrderV2(userReq({ query: { userId: 'u1', soundType } }), res);
        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual({ order: ['a.mp3', 'b.mp3'] });
      }
    );

    it('returns [] when the stored order is malformed JSON', async () => {
      db.queryOne = jest.fn().mockResolvedValue({ sound_order: '{bad' });
      const res = createMockResponse();
      await soundController.getSoundOrderV2(
        userReq({ query: { userId: 'u1', soundType: 'soundboard' } }),
        res
      );
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ order: [] });
    });

    it('returns [] when no order row exists', async () => {
      db.queryOne = jest.fn().mockResolvedValue(null);
      const res = createMockResponse();
      await soundController.getSoundOrderV2(
        userReq({ query: { userId: 'u1', soundType: 'soundboard' } }),
        res
      );
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ order: [] });
    });

    it('returns 500 when the query fails', async () => {
      db.queryOne = jest.fn().mockRejectedValue(new Error('db down'));
      const res = createMockResponse();
      await soundController.getSoundOrderV2(
        userReq({ query: { userId: 'u1', soundType: 'soundboard' } }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body).toBe('Failed to get sound order');
    });
  });

  // ─── saveSoundOrderV2 ──────────────────────────────────────────────────────

  describe('saveSoundOrderV2', () => {
    it('returns 400 when the body is not an object', async () => {
      const res = createMockResponse();
      await soundController.saveSoundOrderV2(userReq({ body: null }), res);
      expect(res.statusCode).toBe(400);
      expect(res.body).toBe('Invalid request body');
    });

    it.each([
      [{ soundType: 'soundboard', order: ['a.mp3'] }], // no userId
      [{ userId: 'u1', order: ['a.mp3'] }], // no soundType
      [{ userId: 'u1', soundType: 'soundboard', order: 'x' }], // order not an array
    ])('returns 400 for invalid params: %j', async (body) => {
      const res = createMockResponse();
      await soundController.saveSoundOrderV2(userReq({ body }), res);
      expect(res.statusCode).toBe(400);
      expect(res.body).toBe('User ID, sound type (string), and order (array) are required');
    });

    it('returns 400 when the order contains non-string items', async () => {
      const res = createMockResponse();
      await soundController.saveSoundOrderV2(
        userReq({ body: { userId: 'u1', soundType: 'soundboard', order: ['a.mp3', 42] } }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body).toBe('Order array must contain only strings');
    });

    it('returns 400 for an unknown soundType', async () => {
      const res = createMockResponse();
      await soundController.saveSoundOrderV2(
        userReq({ body: { userId: 'u1', soundType: 'nope', order: ['a.mp3'] } }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid sound category.');
    });

    it('returns 404 when a filename in the order does not exist', async () => {
      db.getSoundByFilename = jest.fn().mockResolvedValue(null);
      const res = createMockResponse();
      await soundController.saveSoundOrderV2(
        userReq({ body: { userId: 'u1', soundType: 'soundboard', order: ['ghost.mp3'] } }),
        res
      );
      expect(res.statusCode).toBe(404);
      expect(res.body).toBe('Sound not found: ghost.mp3');
    });

    it('returns 400 for a category id with no mapping (switch default)', async () => {
      const res = createMockResponse();
      await soundController.saveSoundOrderV2(
        userReq({ body: { userId: 'u1', soundType: 'weirdCategory', order: ['known.mp3'] } }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid category ID.');
    });

    it.each(['ambianceSounds', 'backgroundMusic', 'soundboard'])(
      'inserts the order for %s when no row exists',
      async (soundType) => {
        db.queryOne = jest.fn().mockResolvedValue(null);
        const res = createMockResponse();
        await soundController.saveSoundOrderV2(
          userReq({ body: { userId: 'u1', soundType, order: ['known.mp3'] } }),
          res
        );
        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual({ success: true, message: 'Sound order saved successfully' });
        const insert = db.execute.mock.calls.find(([sql]) =>
          sql.includes('INSERT INTO user_sound_orders')
        );
        expect(insert).toBeDefined();
      }
    );

    it('updates the order when a row already exists', async () => {
      db.queryOne = jest.fn().mockResolvedValue({ id: 7 });
      const res = createMockResponse();
      await soundController.saveSoundOrderV2(
        userReq({ body: { userId: 'u1', soundType: 'soundboard', order: ['known.mp3', 'b.mp3'] } }),
        res
      );
      expect(res.statusCode).toBe(200);
      const update = db.execute.mock.calls.find(([sql]) =>
        sql.includes('UPDATE user_sound_orders')
      );
      expect(update[1]).toEqual(['["known.mp3","b.mp3"]', 7]);
    });

    it('returns 500 when the write fails (inner catch)', async () => {
      db.execute = jest.fn().mockRejectedValue(new Error('db down'));
      const res = createMockResponse();
      await soundController.saveSoundOrderV2(
        userReq({ body: { userId: 'u1', soundType: 'soundboard', order: ['known.mp3'] } }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body).toBe('Failed to save sound order: db down');
    });

    it('returns 500 when getSoundByFilename throws (outer catch)', async () => {
      db.getSoundByFilename = jest.fn().mockRejectedValue(new Error('db down'));
      const res = createMockResponse();
      await soundController.saveSoundOrderV2(
        userReq({ body: { userId: 'u1', soundType: 'soundboard', order: ['known.mp3'] } }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body).toBe('Internal server error: db down');
    });
  });

  // ─── deletePreset ──────────────────────────────────────────────────────────

  describe('deletePreset', () => {
    it('returns 500 when the DELETE fails', async () => {
      db.execute = jest.fn().mockRejectedValue(new Error('db down'));
      const res = createMockResponse();
      await soundController.deletePreset(
        userReq({ body: { userId: 'u1', presetName: 'p1' } }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Failed to delete preset');
    });
  });

  // ─── getAllContexts ────────────────────────────────────────────────────────

  describe('getAllContexts', () => {
    function mockContextQueries({ perTable, overrides }) {
      db.query = jest.fn().mockImplementation((sql) => {
        if (typeof sql !== 'string') return Promise.resolve([]);
        if (sql.includes('user_sound_overrides')) return Promise.resolve(overrides);
        for (const [table, rows] of Object.entries(perTable)) {
          if (sql.includes(table)) return Promise.resolve(rows);
        }
        return Promise.resolve([]);
      });
    }

    it('collects server + user contexts across all tables when no category is given', async () => {
      mockContextQueries({
        perTable: {
          ambiance_sounds: [
            { contexts: '["str1",["t","scene2"],42,["one"]]' }, // string, tuple, non-string, 1-elem tuple
            { contexts: '{"x":1}' }, // non-array JSON -> skipped
            { contexts: 'bad-json' }, // parse error -> caught
            { contexts: null }, // falsy -> skipped
          ],
          background_sounds: [{ contexts: '[[1,"bg-scene"],[2,"other"]]' }],
          soundboard: [{ contexts: '["sb"]' }],
        },
        overrides: [
          { contexts: '[[0,"ov1"],[1,""],"plain","",7]', sound_type: 'ambiance' },
          { contexts: 'bad-json', sound_type: 'ambiance' }, // parse error -> caught
          { contexts: '"just-a-string"', sound_type: 'ambiance' }, // non-array -> skipped
        ],
      });
      const res = createMockResponse();
      await soundController.getAllContexts(createMockRequest({ query: {} }), res);
      expect(res.statusCode).toBe(200);
      expect(res.body.serverContexts).toEqual(['bg-scene', 'other', 'sb', 'scene2', 'str1'].sort());
      expect(res.body.userContexts).toEqual(['ov1', 'plain']);
      // no category -> user override query has no sound_type filter
      const overrideCall = db.query.mock.calls.find(([sql]) =>
        sql.includes('user_sound_overrides')
      );
      expect(overrideCall[0]).not.toContain('sound_type = ?');
    });

    it.each([
      ['ambiance', ['A', 'sceneA']],
      ['background', ['B-scene', 'x']],
      ['soundboard', ['S']],
    ])('queries only the %s table when a category is given', async (category, expected) => {
      mockContextQueries({
        perTable: {
          // rich row variety so every parsing branch of the category path runs
          ambiance_sounds: [
            { contexts: '["A",["t","sceneA"],42,["one"]]' },
            { contexts: '{"x":1}' },
            { contexts: 'bad-json' },
            { contexts: null },
          ],
          background_sounds: [{ contexts: '[[1,"B-scene"],[2,"x"]]' }, { contexts: 'not-json' }],
          soundboard: [{ contexts: '["S"]' }, { contexts: null }],
        },
        overrides: [{ contexts: '["U"]', sound_type: category }],
      });
      const res = createMockResponse();
      await soundController.getAllContexts(createMockRequest({ query: { category } }), res);
      expect(res.statusCode).toBe(200);
      expect(res.body.serverContexts).toEqual(expected);
      expect(res.body.userContexts).toEqual(['U']);
      // exactly one server-table query + one override query
      expect(db.query).toHaveBeenCalledTimes(2);
      const overrideCall = db.query.mock.calls.find(([sql]) =>
        sql.includes('user_sound_overrides')
      );
      expect(overrideCall[0]).toContain('sound_type = ?');
      expect(overrideCall[1]).toEqual([category]);
    });

    it('returns 500 when a query fails (outer catch)', async () => {
      db.query = jest.fn().mockRejectedValue(new Error('db down'));
      const res = createMockResponse();
      await soundController.getAllContexts(createMockRequest({ query: {} }), res);
      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to get contexts' });
    });
  });

  // ─── updateUserSoundsBatch ─────────────────────────────────────────────────

  describe('updateUserSoundsBatch', () => {
    it('returns 400 when soundsType is missing', async () => {
      const res = createMockResponse();
      await soundController.updateUserSoundsBatch(
        userReq({ body: { userId: 'u1', changes: [{ filename: 'known.mp3' }] } }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid request data');
    });

    it('returns 400 for an unknown soundsType (switch default)', async () => {
      const res = createMockResponse();
      await soundController.updateUserSoundsBatch(
        userReq({
          body: { userId: 'u1', soundsType: 'nope', changes: [{ filename: 'known.mp3' }] },
        }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Invalid sounds type');
    });

    it('skips unknown filenames and upserts the rest (backgroundMusic)', async () => {
      db.getSoundByFilename = jest
        .fn()
        .mockImplementation((filename) =>
          Promise.resolve(
            filename === 'ghost.mp3' ? null : { id: 1, filename, is_enabled: 1, contexts: '["a"]' }
          )
        );
      const res = createMockResponse();
      await soundController.updateUserSoundsBatch(
        userReq({
          body: {
            userId: 'u1',
            soundsType: 'backgroundMusic',
            changes: [
              { filename: 'ghost.mp3', isEnabled: false }, // skipped with a warning
              { filename: 'known.mp3', isEnabled: false, contexts: ['b'] }, // upsert
            ],
          },
        }),
        res
      );
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ success: true, message: 'Sounds updated successfully' });
      const upsert = db.execute.mock.calls.find(([sql]) =>
        sql.includes('INSERT INTO user_sound_overrides')
      );
      expect(upsert[1]).toEqual(['u1', 'background', 1, 0, '["b"]']);
      expect(db.commit).toHaveBeenCalled();
    });

    it('prunes overrides that match the server defaults (ambianceSounds, DELETE branch)', async () => {
      db.getSoundByFilename = jest
        .fn()
        .mockResolvedValue({ id: 5, filename: 'known.mp3', is_enabled: 1, contexts: '["a"]' });
      const res = createMockResponse();
      await soundController.updateUserSoundsBatch(
        userReq({
          body: {
            userId: 'u1',
            soundsType: 'ambianceSounds',
            changes: [{ filename: 'known.mp3' }], // no isEnabled/contexts -> defaults -> DELETE
          },
        }),
        res
      );
      expect(res.statusCode).toBe(200);
      const del = db.execute.mock.calls.find(([sql]) =>
        sql.includes('DELETE FROM user_sound_overrides')
      );
      expect(del[1]).toEqual(['u1', 'ambiance', 5]);
      expect(db.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO'))).toBe(false);
    });

    it('upserts with enabledVal=1 and null contexts when only isEnabled differs', async () => {
      db.getSoundByFilename = jest
        .fn()
        .mockResolvedValue({ id: 6, filename: 'known.mp3', is_enabled: 0, contexts: null });
      const res = createMockResponse();
      await soundController.updateUserSoundsBatch(
        userReq({
          body: {
            userId: 'u1',
            soundsType: 'soundboard',
            changes: [{ filename: 'known.mp3', isEnabled: true }],
          },
        }),
        res
      );
      expect(res.statusCode).toBe(200);
      const upsert = db.execute.mock.calls.find(([sql]) =>
        sql.includes('INSERT INTO user_sound_overrides')
      );
      expect(upsert[1]).toEqual(['u1', 'soundboard', 6, 1, null]);
    });

    it('upserts with enabledVal = null when only contexts differ from the defaults', async () => {
      db.getSoundByFilename = jest
        .fn()
        .mockResolvedValue({ id: 8, filename: 'known.mp3', is_enabled: 1, contexts: '["a"]' });
      const res = createMockResponse();
      await soundController.updateUserSoundsBatch(
        userReq({
          body: {
            userId: 'u1',
            soundsType: 'soundboard',
            changes: [{ filename: 'known.mp3', contexts: ['b'] }], // isEnabled absent -> matches default
          },
        }),
        res
      );
      expect(res.statusCode).toBe(200);
      const upsert = db.execute.mock.calls.find(([sql]) =>
        sql.includes('INSERT INTO user_sound_overrides')
      );
      expect(upsert[1]).toEqual(['u1', 'soundboard', 8, null, '["b"]']);
    });

    it('tolerates unparsable server contexts (catch arm) and upserts', async () => {
      db.getSoundByFilename = jest
        .fn()
        .mockResolvedValue({ id: 7, filename: 'known.mp3', is_enabled: 1, contexts: 'oops' });
      const res = createMockResponse();
      await soundController.updateUserSoundsBatch(
        userReq({
          body: {
            userId: 'u1',
            soundsType: 'soundboard',
            changes: [{ filename: 'known.mp3', isEnabled: false, contexts: ['x'] }],
          },
        }),
        res
      );
      expect(res.statusCode).toBe(200);
      const upsert = db.execute.mock.calls.find(([sql]) =>
        sql.includes('INSERT INTO user_sound_overrides')
      );
      expect(upsert[1]).toEqual(['u1', 'soundboard', 7, 0, '["x"]']);
    });

    it('rolls back and returns 500 when a write fails (catch)', async () => {
      db.execute = jest.fn().mockRejectedValue(new Error('db down'));
      const res = createMockResponse();
      await soundController.updateUserSoundsBatch(
        userReq({
          body: {
            userId: 'u1',
            soundsType: 'soundboard',
            changes: [{ filename: 'known.mp3', isEnabled: false }],
          },
        }),
        res
      );
      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Failed to update sounds');
      expect(res.body.details).toBe('db down');
      expect(db.rollback).toHaveBeenCalled();
    });
  });

  // ─── verifyUserAccess (direct) ─────────────────────────────────────────────

  describe('verifyUserAccess', () => {
    it('allows the owner', async () => {
      const access = await soundController.verifyUserAccess(userReq(), 'u1');
      expect(access).toEqual({ ok: true, payload: USER_TOKEN });
    });

    it('allows an admin for another user', async () => {
      const access = await soundController.verifyUserAccess(adminReq(), 'someone-else');
      expect(access.ok).toBe(true);
    });

    it('rejects another non-admin user with 403', async () => {
      const access = await soundController.verifyUserAccess(userReq(), 'victim');
      expect(access).toEqual({
        ok: false,
        status: 403,
        error: "Not authorized to modify another user's data.",
      });
    });

    it('rejects an invalid token with 401', async () => {
      verifyjwt.mockRejectedValue(new Error('jwt malformed'));
      const access = await soundController.verifyUserAccess(
        createMockRequest({ cookies: { accessToken: 'tok' } }),
        'u1'
      );
      expect(access).toEqual({ ok: false, status: 401, error: 'Invalid or expired token.' });
    });

    it('rejects a missing token with 401', async () => {
      const access = await soundController.verifyUserAccess(createMockRequest(), 'u1');
      expect(access).toEqual({ ok: false, status: 401, error: 'Authentication required.' });
    });
  });
});
