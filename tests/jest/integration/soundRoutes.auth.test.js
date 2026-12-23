/**
 * Auth regression tests for the public GET sound routes.
 *
 * Bug fixed: /backgroundMusic, /ambianceSounds, /soundboard accepted
 * `?userId=` (or a spoofable `user-id` header) with NO authentication and
 * returned any user's overrides. Now:
 * - userId comes only from the query string
 * - when userId is present, a valid accessToken matching that user (or an
 *   admin) is required → 401 without token, 403 for another user
 * - without userId, only the public base data is served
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

const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const db = require('../../../srv/database/db');
const router = require('../../../srv/routes/soundRoutes');
const { accessTokenSecret } = require('../../../srv/config/secret')();

function makeToken(userId, isAdmin = false) {
  return jwt.sign({ userId, pseudo: 'test', isAdmin }, accessTokenSecret, { expiresIn: '1h' });
}

function buildApp() {
  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use(router);
  return app;
}

describe('soundRoutes GET - userId access control (regression)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.query = jest.fn().mockResolvedValue([
      {
        id: 1,
        filename: 'test.mp3',
        display_name: 'Test',
        image_file: null,
        credit: '',
        contexts: '["general"]',
        is_enabled: 1,
      },
    ]);
    db.queryOne = jest.fn().mockResolvedValue(null);
  });

  const endpoints = ['/backgroundMusic', '/ambianceSounds', '/soundboard'];

  endpoints.forEach((endpoint) => {
    it(`GET ${endpoint} without userId serves public base data (200)`, async () => {
      const res = await request(buildApp()).get(endpoint);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body[0].filename).toBe('test.mp3');
    });

    it(`GET ${endpoint}?userId=x without token returns 401`, async () => {
      const res = await request(buildApp()).get(`${endpoint}?userId=user1`);
      expect(res.status).toBe(401);
      expect(res.body.error).toMatch(/authentication required/i);
    });

    it(`GET ${endpoint}?userId=x with another user's token returns 403`, async () => {
      const token = makeToken('someone-else', false);
      const res = await request(buildApp())
        .get(`${endpoint}?userId=user1`)
        .set('Cookie', [`accessToken=${token}`]);
      expect(res.status).toBe(403);
    });

    it(`GET ${endpoint}?userId=x with the user's own token returns 200`, async () => {
      const token = makeToken('user1', false);
      const res = await request(buildApp())
        .get(`${endpoint}?userId=user1`)
        .set('Cookie', [`accessToken=${token}`]);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });

    it(`GET ${endpoint}?userId=x with an admin token returns 200`, async () => {
      const token = makeToken('admin1', true);
      const res = await request(buildApp())
        .get(`${endpoint}?userId=user1`)
        .set('Cookie', [`accessToken=${token}`]);
      expect(res.status).toBe(200);
    });

    it(`GET ${endpoint} ignores the spoofable user-id header (401 when userId query present, header not used)`, async () => {
      // Header alone must NOT grant access nor select a user: no userId query → public data
      const res = await request(buildApp()).get(endpoint).set('user-id', 'user1');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });

    it(`GET ${endpoint}?userId=x with an invalid token returns 401`, async () => {
      const res = await request(buildApp())
        .get(`${endpoint}?userId=user1`)
        .set('Cookie', ['accessToken=invalid.token.here']);
      expect(res.status).toBe(401);
    });
  });
});
