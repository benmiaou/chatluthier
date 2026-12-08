/**
 * Coverage tests for srv/routes/soundRoutes.js (target: 100%)
 *
 * The existing suites cover the happy paths and the resolveUserId guard.
 * The remaining gaps are the three catch blocks of the GET data routes
 * (getData throwing => 500 JSON). The controller is mocked at module level
 * because soundRoutes destructures its handlers at require time.
 */

jest.mock('../../../srv/controllers/soundController.sql', () => ({
  getData: jest.fn(),
  updateMainPlaylist: jest.fn((req, res) => res.json({ ok: true })),
  updateUserSound: jest.fn((req, res) => res.json({ ok: true })),
  savePreset: jest.fn((req, res) => res.json({ ok: true })),
  loadPresets: jest.fn((req, res) => res.json({ ok: true })),
  deletePreset: jest.fn((req, res) => res.json({ ok: true })),
  getSoundOrderV2: jest.fn((req, res) => res.json({ ok: true })),
  saveSoundOrderV2: jest.fn((req, res) => res.json({ ok: true })),
  addSound: jest.fn((req, res) => res.json({ ok: true })),
  deleteSound: jest.fn((req, res) => res.json({ ok: true })),
  updateUserSoundsBatch: jest.fn((req, res) => res.json({ ok: true })),
  getAllContexts: jest.fn((req, res) => res.json({ ok: true })),
  verifyUserAccess: jest.fn(),
}));

jest.mock('../../../srv/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  access: jest.fn(),
  debug: jest.fn(),
}));

const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const soundRoutes = require('../../../srv/routes/soundRoutes');
const { getData, verifyUserAccess } = require('../../../srv/controllers/soundController.sql');
const logger = require('../../../srv/utils/logger');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(soundRoutes);
  return app;
}

describe('soundRoutes cov100 - GET data routes error handling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /backgroundMusic returns 500 JSON when getData throws', async () => {
    getData.mockRejectedValue(new Error('db down'));
    const res = await request(buildApp()).get('/backgroundMusic');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to get background music data' });
    expect(logger.error).toHaveBeenCalledWith(
      'Error getting background music',
      expect.objectContaining({ error: 'db down' })
    );
  });

  it('GET /ambianceSounds returns 500 JSON when getData throws', async () => {
    getData.mockRejectedValue(new Error('db down'));
    const res = await request(buildApp()).get('/ambianceSounds');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to get ambiance sounds data' });
    expect(logger.error).toHaveBeenCalledWith(
      'Error getting ambiance sounds',
      expect.objectContaining({ error: 'db down' })
    );
  });

  it('GET /soundboard returns 500 JSON when getData throws', async () => {
    getData.mockRejectedValue(new Error('db down'));
    const res = await request(buildApp()).get('/soundboard');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to get soundboard data' });
    expect(logger.error).toHaveBeenCalledWith(
      'Error getting soundboard data',
      expect.objectContaining({ error: 'db down' })
    );
  });

  it('GET /backgroundMusic serves data when getData resolves', async () => {
    getData.mockResolvedValue([{ filename: 'a.mp3' }]);
    const res = await request(buildApp()).get('/backgroundMusic');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ filename: 'a.mp3' }]);
    expect(getData).toHaveBeenCalledWith(null, 'backgroundMusic');
  });
});

describe('soundRoutes cov100 - resolveUserId guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns the access error status when verifyUserAccess denies access', async () => {
    verifyUserAccess.mockResolvedValue({ ok: false, status: 403, error: 'Forbidden' });
    const res = await request(buildApp()).get('/soundboard?userId=someone-else');
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'Forbidden' });
    expect(getData).not.toHaveBeenCalled();
  });

  it('returns 401 when verifyUserAccess reports unauthenticated', async () => {
    verifyUserAccess.mockResolvedValue({ ok: false, status: 401, error: 'No token' });
    const res = await request(buildApp()).get('/ambianceSounds?userId=u1');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'No token' });
  });

  it('passes the resolved userId to getData when access is granted', async () => {
    verifyUserAccess.mockResolvedValue({ ok: true });
    getData.mockResolvedValue([]);
    const res = await request(buildApp()).get('/soundboard?userId=u42');
    expect(res.status).toBe(200);
    expect(verifyUserAccess).toHaveBeenCalled();
    expect(getData).toHaveBeenCalledWith('u42', 'soundboard');
  });
});
