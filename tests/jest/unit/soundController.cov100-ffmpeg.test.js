/**
 * Coverage-completion tests for srv/controllers/soundController.sql.js
 * (ffmpegAvailable = true variant).
 *
 * The controller destructures `ffmpegAvailable` from audioProcessor at require
 * time, so the ffmpeg-enabled branches (processUploadedAudio call, normalized
 * upload message) must live in a separate test file whose module mock sets
 * ffmpegAvailable: true.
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
  ffmpegAvailable: true,
}));
jest.mock('../../../srv/controllers/authController', () => ({
  verifyjwt: jest.fn(),
}));
jest.mock('../../../srv/database/config', () => ({
  soundCategories: {
    ambianceSounds: 1,
    backgroundMusic: 2,
    soundboard: 3,
  },
}));

const fs = require('node:fs');
const soundController = require('../../../srv/controllers/soundController.sql');
const db = require('../../../srv/database/db');
const { verifyjwt } = require('../../../srv/controllers/authController');
const { processUploadedAudio } = require('../../../srv/utils/audioProcessor');
const { createMockRequest, createMockResponse } = require('../utils/testHelpers');

const ADMIN_TOKEN = { userId: 'admin1', email: 'admin@example.com', isAdmin: true };

describe('soundController cov100 (ffmpeg enabled)', () => {
  let renameSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    soundController.invalidateBaseSoundsCache();
    verifyjwt.mockResolvedValue(ADMIN_TOKEN);
    db.query = jest.fn().mockResolvedValue([]);
    db.queryOne = jest.fn().mockResolvedValue(null);
    db.execute = jest.fn().mockResolvedValue({ changes: 1, lastID: 1 });
    db.beginTransaction = jest.fn().mockResolvedValue(undefined);
    db.commit = jest.fn().mockResolvedValue(undefined);
    db.rollback = jest.fn().mockResolvedValue(undefined);
    renameSpy = jest.spyOn(fs, 'renameSync').mockImplementation(() => {});
  });

  afterEach(() => {
    renameSpy.mockRestore();
  });

  function uploadReq() {
    return createMockRequest({
      cookies: { accessToken: 'tok' },
      body: { category: 'soundboard', display_name: 'S', contexts: '[]', credit: '' },
      files: { file: [{ originalname: 'norm.mp3', path: '/tmp/up1' }] },
    });
  }

  it('normalizes the audio via processUploadedAudio and reports it in the response', async () => {
    processUploadedAudio.mockResolvedValue({ normalizedPath: '/tmp/normalized-xyz.mp3' });
    const res = createMockResponse();
    await soundController.addSound(uploadReq(), res);

    expect(res.statusCode).toBe(200);
    expect(res.body.message).toBe('Sound added successfully.');
    expect(res.body.normalized).toBe(true);
    expect(res.body.uploadMessage).toMatch(/-23 LUFS/);
    // the normalized file (not the raw upload) is moved into the assets dir
    expect(processUploadedAudio).toHaveBeenCalledTimes(1);
    expect(renameSpy).toHaveBeenCalledWith(
      '/tmp/normalized-xyz.mp3',
      expect.stringMatching(/soundboard[/\\]norm\.mp3$/)
    );
  });

  it('falls back to the original file when normalization fails', async () => {
    processUploadedAudio.mockRejectedValue(new Error('ffmpeg crashed'));
    const res = createMockResponse();
    await soundController.addSound(uploadReq(), res);

    expect(res.statusCode).toBe(200);
    expect(res.body.normalized).toBe(true); // ffmpegAvailable is still true
    // original upload path is used after the normalization error
    expect(renameSpy).toHaveBeenCalledWith(
      '/tmp/up1',
      expect.stringMatching(/soundboard[/\\]norm\.mp3$/)
    );
    expect(db.commit).toHaveBeenCalled();
  });
});
