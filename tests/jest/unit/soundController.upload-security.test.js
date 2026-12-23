/**
 * Upload security tests: path traversal + extension whitelist.
 *
 * Bug fixed: addSound / updateMainPlaylist used `originalname.replaceAll(' ', '_')`
 * and `path.join(assetsDir, ..., name)` — a name like `../../evil.html` escaped
 * the assets directory and any extension (e.g. .html served under /assets) was
 * accepted, enabling stored XSS via statically served files.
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

const AUDIO = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.wma']);
const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);

describe('sanitizeUploadedFileName', () => {
  const { sanitizeUploadedFileName: sanitize } = soundController;

  it.each([
    ['../../etc/passwd.mp3'],
    ['..\\..\\evil.mp3'],
    ['/etc/passwd.png'],
    ['..'],
    ['.'],
    [''],
    [null],
    [undefined],
    ['evil.html'],
    ['evil.js'],
    ['evil.svg'],
    ['with space.mp3'],
    ['semi;colon.mp3'],
    ['$(whoami).mp3'],
    ['a'.repeat(200) + '.mp3'],
  ])('rejects unsafe name %p', (name) => {
    expect(sanitize(name, AUDIO)).toBeNull();
    expect(sanitize(name, IMAGE)).toBeNull();
  });

  it.each([
    ['sound.mp3', 'sound.mp3'],
    ['My_Sound-01.WAV', 'My_Sound-01.WAV'],
    ['image.png', 'image.png'],
  ])('accepts safe name %p -> %p', (name, expected) => {
    const set = expected.endsWith('.png') ? IMAGE : AUDIO;
    expect(sanitize(name, set)).toBe(expected);
  });

  it('rejects an audio name when only images are allowed and vice versa', () => {
    expect(sanitize('sound.mp3', IMAGE)).toBeNull();
    expect(sanitize('image.png', AUDIO)).toBeNull();
  });
});

describe('addSound - upload sanitization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
    db.query = jest.fn().mockResolvedValue([]);
    db.queryOne = jest.fn().mockResolvedValue(null);
    db.execute = jest.fn().mockResolvedValue({ changes: 1, lastID: 1 });
    db.beginTransaction = jest.fn().mockResolvedValue(undefined);
    db.commit = jest.fn().mockResolvedValue(undefined);
    db.rollback = jest.fn().mockResolvedValue(undefined);
  });

  afterEach(() => {
    fs.renameSync.mockRestore();
  });

  function adminReq(fileOriginalname, imageOriginalname = null) {
    const token = makeToken('admin1', true);
    const files = { file: [{ originalname: fileOriginalname, path: '/tmp/up1' }] };
    if (imageOriginalname) {
      files.imageFile = [{ originalname: imageOriginalname, path: '/tmp/up2' }];
    }
    return createMockRequest({
      cookies: { accessToken: token },
      body: { category: 'soundboard', display_name: 'T', contexts: '[]', credit: '' },
      files,
    });
  }

  it('rejects path traversal in audio file name (400, no file moved)', async () => {
    const res = createMockResponse();
    await soundController.addSound(adminReq('../../evil.mp3'), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/invalid audio file/i);
    expect(fs.renameSync).not.toHaveBeenCalled();
  });

  it('rejects non-audio extension (.html) even for admin', async () => {
    const res = createMockResponse();
    await soundController.addSound(adminReq('evil.html'), res);
    expect(res.statusCode).toBe(400);
    expect(fs.renameSync).not.toHaveBeenCalled();
  });

  it('rejects path traversal in image file name', async () => {
    const res = createMockResponse();
    await soundController.addSound(adminReq('ok.mp3', '../../../evil.png'), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/invalid image file/i);
    expect(fs.renameSync).not.toHaveBeenCalled();
  });

  it('accepts a safe audio file name', async () => {
    const res = createMockResponse();
    await soundController.addSound(adminReq('cool_sound.mp3'), res);
    expect(res.statusCode).toBe(200);
    expect(fs.renameSync).toHaveBeenCalled();
    const dest = fs.renameSync.mock.calls[0][1];
    expect(dest).toMatch(/soundboard[/\\]cool_sound\.mp3$/);
  });
});

describe('updateMainPlaylist - image upload sanitization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
    jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    jest.spyOn(fs, 'mkdirSync').mockImplementation(() => {});
    db.query = jest.fn().mockResolvedValue([]);
    db.execute = jest.fn().mockResolvedValue({ changes: 1 });
    db.beginTransaction = jest.fn().mockResolvedValue(undefined);
    db.commit = jest.fn().mockResolvedValue(undefined);
    db.rollback = jest.fn().mockResolvedValue(undefined);
  });

  afterEach(() => {
    fs.renameSync.mockRestore();
    fs.existsSync.mockRestore();
    fs.mkdirSync.mockRestore();
  });

  function adminReq(imageOriginalname) {
    const token = makeToken('admin1', true);
    return createMockRequest({
      cookies: { accessToken: token },
      headers: { 'content-type': 'multipart/form-data' },
      body: {
        soundsType: 'ambianceSounds',
        sounds: JSON.stringify([{ filename: 'a.mp3', display_name: 'A' }]),
        fileMapping: JSON.stringify({ [imageOriginalname]: 'a.mp3' }),
      },
      files: { imageFiles: [{ originalname: imageOriginalname, path: '/tmp/img1' }] },
    });
  }

  it('rejects traversal in image name (400, nothing written outside assets)', async () => {
    const res = createMockResponse();
    await soundController.updateMainPlaylist(adminReq('../../evil.png'), res);
    expect(res.statusCode).toBe(400);
    expect(fs.renameSync).not.toHaveBeenCalled();
  });

  it('rejects non-image extension', async () => {
    const res = createMockResponse();
    await soundController.updateMainPlaylist(adminReq('evil.html'), res);
    expect(res.statusCode).toBe(400);
    expect(fs.renameSync).not.toHaveBeenCalled();
  });
});

describe('isPathInsideDir', () => {
  const { isPathInsideDir } = soundController;
  const path = require('node:path');

  it('allows files directly inside the dir', () => {
    expect(isPathInsideDir(path.join('/a/b', 'x.mp3'), '/a/b')).toBe(true);
  });

  it('rejects files outside the dir', () => {
    expect(isPathInsideDir(path.join('/a/b', '..', 'evil.mp3'), '/a/b')).toBe(false);
    expect(isPathInsideDir('/etc/passwd', '/a/b')).toBe(false);
  });

  it('rejects sibling dir with common prefix', () => {
    expect(isPathInsideDir('/a/bc/x.mp3', '/a/b')).toBe(false);
  });
});
