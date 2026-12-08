/**
 * Cache & payload-validation tests for the SQL sound controller.
 *
 * Covers the perf lot:
 * - getData caches the base SELECT per category table for 30s (in-memory) and the
 *   cache is invalidated by addSound / updateMainPlaylist / deleteSound so admin
 *   edits are visible immediately (no stale listings).
 * - updateMainPlaylist rejects duplicate/missing filenames with a clear 400
 *   (the table has a UNIQUE constraint on filename; the delete-all/insert-all
 *   would otherwise crash with a SQL error) and rejects non-array payloads.
 * - addSound returns 409 on duplicate filename BEFORE moving any file, so a
 *   duplicate upload leaves no orphan file on disk.
 */

jest.mock('../../../srv/database/db');
jest.mock('../../../srv/utils/audioProcessor', () => ({
  processUploadedAudio: jest.fn(),
  ffmpegAvailable: false,
}));
jest.mock('../../../srv/database/config', () => ({
  soundCategories: {
    ambianceSounds: 1,
    backgroundMusic: 2,
    soundboard: 3,
  },
}));

const jwt = require('jsonwebtoken');
const fs = require('node:fs');
const { createMockRequest, createMockResponse } = require('../utils/testHelpers');
const soundController = require('../../../srv/controllers/soundController.sql');
const db = require('../../../srv/database/db');
const { accessTokenSecret } = require('../../../srv/config/secret')();

function makeToken(userId, isAdmin = false) {
  return jwt.sign({ userId, pseudo: 'test', isAdmin }, accessTokenSecret, { expiresIn: '1h' });
}

const BASE_ROWS = [
  {
    id: 1,
    filename: 'a.mp3',
    display_name: 'A',
    image_file: null,
    contexts: '["General"]',
    credit: '',
    is_enabled: 1,
  },
];

function adminToken() {
  return makeToken('admin1', true);
}

function adminJsonReq(body) {
  return createMockRequest({
    cookies: { accessToken: adminToken() },
    headers: { 'content-type': 'application/json' },
    body,
  });
}

function setupDbMocks({ baseRows = BASE_ROWS, existingRows = [] } = {}) {
  db.query = jest.fn().mockImplementation((sql) =>
    // addSound's duplicate check looks like "SELECT id FROM <table> WHERE filename = ?"
    Promise.resolve(
      typeof sql === 'string' && sql.includes('SELECT id FROM') ? existingRows : baseRows
    )
  );
  db.queryOne = jest.fn().mockResolvedValue(null);
  db.execute = jest.fn().mockResolvedValue({ changes: 1, lastID: 1 });
  db.beginTransaction = jest.fn().mockResolvedValue(undefined);
  db.commit = jest.fn().mockResolvedValue(undefined);
  db.rollback = jest.fn().mockResolvedValue(undefined);
}

describe('getData base-sounds cache', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    soundController.invalidateBaseSoundsCache();
    setupDbMocks();
  });

  it('serves repeated getData calls from the cache (single SELECT per table)', async () => {
    const first = await soundController.getData(null, 'soundboard');
    const second = await soundController.getData(null, 'soundboard');
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
    expect(first[0].filename).toBe('a.mp3');
    expect(first[0].isEnabled).toBe(true);
    expect(first[0].contexts).toEqual(['General']);
  });

  it('caches each category table independently', async () => {
    await soundController.getData(null, 'soundboard');
    await soundController.getData(null, 'ambianceSounds');
    await soundController.getData(null, 'soundboard');
    expect(db.query).toHaveBeenCalledTimes(2);
  });

  it('expires the cache after the TTL', async () => {
    const nowSpy = jest.spyOn(Date, 'now');
    const t0 = 1_000_000;
    try {
      nowSpy.mockReturnValue(t0);
      await soundController.getData(null, 'soundboard');
      expect(db.query).toHaveBeenCalledTimes(1);
      // still within TTL -> cached
      nowSpy.mockReturnValue(t0 + soundController.BASE_SOUNDS_CACHE_TTL_MS - 1);
      await soundController.getData(null, 'soundboard');
      expect(db.query).toHaveBeenCalledTimes(1);
      // past TTL -> re-queried
      nowSpy.mockReturnValue(t0 + soundController.BASE_SOUNDS_CACHE_TTL_MS + 1);
      await soundController.getData(null, 'soundboard');
      expect(db.query).toHaveBeenCalledTimes(2);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('does not serve stale data after updateMainPlaylist invalidates the cache', async () => {
    await soundController.getData(null, 'soundboard');
    expect(db.query).toHaveBeenCalledTimes(1);

    const res = createMockResponse();
    await soundController.updateMainPlaylist(
      adminJsonReq({
        soundsType: 'soundboard',
        sounds: [{ filename: 'b.mp3', display_name: 'B' }],
      }),
      res
    );
    expect(res.statusCode).toBe(200);

    await soundController.getData(null, 'soundboard');
    expect(db.query).toHaveBeenCalledTimes(2);
  });

  it('does not serve stale data after deleteSound invalidates the cache', async () => {
    await soundController.getData(null, 'soundboard');
    expect(db.query).toHaveBeenCalledTimes(1);

    const res = createMockResponse();
    await soundController.deleteSound(
      createMockRequest({
        cookies: { accessToken: adminToken() },
        body: { soundType: 'soundboard', filename: 'a.mp3' },
      }),
      res
    );
    expect(res.statusCode).toBe(200);

    await soundController.getData(null, 'soundboard');
    expect(db.query).toHaveBeenCalledTimes(2);
  });

  it('does not serve stale data after addSound invalidates the cache', async () => {
    jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
    try {
      await soundController.getData(null, 'soundboard');
      expect(db.query).toHaveBeenCalledTimes(1);

      const res = createMockResponse();
      await soundController.addSound(
        createMockRequest({
          cookies: { accessToken: adminToken() },
          body: { category: 'soundboard', display_name: 'T', contexts: '[]', credit: '' },
          files: { file: [{ originalname: 'new.mp3', path: '/tmp/up1' }] },
        }),
        res
      );
      expect(res.statusCode).toBe(200);

      await soundController.getData(null, 'soundboard');
      // 1 cached SELECT + 2 existence checks in addSound (early + in-transaction)
      // + 1 re-SELECT after invalidation
      expect(db.query).toHaveBeenCalledTimes(4);
    } finally {
      fs.renameSync.mockRestore();
    }
  });
});

describe('updateMainPlaylist payload validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    soundController.invalidateBaseSoundsCache();
    setupDbMocks({ baseRows: [] });
  });

  it('rejects duplicate filenames with 400 before touching the DB', async () => {
    const res = createMockResponse();
    await soundController.updateMainPlaylist(
      adminJsonReq({
        soundsType: 'soundboard',
        sounds: [
          { filename: 'a.mp3', display_name: 'A' },
          { filename: 'a.mp3', display_name: 'A copy' },
        ],
      }),
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/duplicate filename/i);
    expect(db.beginTransaction).not.toHaveBeenCalled();
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('rejects sounds entries without a filename', async () => {
    const res = createMockResponse();
    await soundController.updateMainPlaylist(
      adminJsonReq({ soundsType: 'soundboard', sounds: [{ display_name: 'NoFile' }] }),
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/must have a filename/i);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('rejects a non-array sounds payload', async () => {
    const res = createMockResponse();
    await soundController.updateMainPlaylist(
      adminJsonReq({ soundsType: 'soundboard', sounds: 'not-an-array' }),
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/expected an array/i);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('rejects invalid JSON in the multipart sounds field with 400 (not 500)', async () => {
    const res = createMockResponse();
    await soundController.updateMainPlaylist(
      createMockRequest({
        cookies: { accessToken: adminToken() },
        headers: { 'content-type': 'multipart/form-data' },
        body: { soundsType: 'soundboard', sounds: '{invalid json' },
      }),
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/valid json/i);
  });

  it('rejects invalid JSON in fileMapping with 400 (not 500)', async () => {
    const res = createMockResponse();
    await soundController.updateMainPlaylist(
      createMockRequest({
        cookies: { accessToken: adminToken() },
        headers: { 'content-type': 'multipart/form-data' },
        body: {
          soundsType: 'soundboard',
          sounds: JSON.stringify([{ filename: 'a.mp3', display_name: 'A' }]),
          fileMapping: '{oops',
        },
        files: { imageFiles: [{ originalname: 'img.png', path: '/tmp/img1' }] },
      }),
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/fileMapping/i);
  });

  it('still updates the playlist for a valid payload', async () => {
    const res = createMockResponse();
    await soundController.updateMainPlaylist(
      adminJsonReq({
        soundsType: 'soundboard',
        sounds: [
          { filename: 'a.mp3', display_name: 'A' },
          { filename: 'b.mp3', display_name: 'B' },
        ],
      }),
      res
    );
    expect(res.statusCode).toBe(200);
    expect(db.commit).toHaveBeenCalled();
  });
});

describe('addSound duplicate filename', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    soundController.invalidateBaseSoundsCache();
    jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
    // existence check finds an existing row
    setupDbMocks({ existingRows: [{ id: 42 }] });
  });

  afterEach(() => {
    fs.renameSync.mockRestore();
  });

  it('returns 409 and moves no file when the filename already exists', async () => {
    const res = createMockResponse();
    await soundController.addSound(
      createMockRequest({
        cookies: { accessToken: adminToken() },
        body: { category: 'soundboard', display_name: 'T', contexts: '[]', credit: '' },
        files: { file: [{ originalname: 'a.mp3', path: '/tmp/up1' }] },
      }),
      res
    );
    expect(res.statusCode).toBe(409);
    expect(res.body.error).toMatch(/already exists/);
    expect(fs.renameSync).not.toHaveBeenCalled();
    expect(db.execute).not.toHaveBeenCalled();
  });
});
