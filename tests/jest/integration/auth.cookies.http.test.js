/**
 * Regression test for the "401 Authentication required." bug on pm2 HTTP deploys.
 *
 * Cookie attributes used to be derived from NODE_ENV (secure:true in
 * production), but the app is served over plain HTTP — browsers silently drop
 * Secure cookies, so the accessToken cookie never existed and every
 * user-scoped call (/get-sound-order, /ambianceSounds?userId=...) returned 401.
 *
 * Cookie attributes must follow the ACTUAL request protocol:
 * - plain HTTP  => non-secure, SameSite=Lax (stored by the browser, same-origin app)
 * - HTTPS (req.secure or x-forwarded-proto: https) => Secure + SameSite=None
 */

jest.mock('../../../srv/database/db');
jest.mock('../../../srv/utils/audioProcessor', () => ({
  processUploadedAudio: jest.fn(),
  ffmpegAvailable: false,
}));

const request = require('supertest');
const bcrypt = require('bcrypt');
const app = require('../../../srv/app');
const db = require('../../../srv/database/db');

const PASSWORD = 'password123';
const USER = {
  id: 'user_http_1',
  pseudo: 'HttpUser',
  password_hash: bcrypt.hashSync(PASSWORD, 4),
  is_admin: 0,
};

describe('auth cookies follow the request protocol (regression: Secure cookie dropped on HTTP => 401)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.queryOne = jest.fn((sql) => {
      if (String(sql).includes('user_sound_orders')) return Promise.resolve(null);
      if (String(sql).includes('FROM users')) return Promise.resolve(USER);
      return Promise.resolve(null);
    });
    db.query = jest.fn().mockResolvedValue([]);
  });

  it('login over plain HTTP sets non-secure SameSite=Lax cookies, and the stored cookie authenticates /get-sound-order (the originally failing call)', async () => {
    const agent = request.agent(app); // persists cookies like a browser would

    const loginRes = await agent.post('/login').send({ pseudo: 'HttpUser', password: PASSWORD });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.userId).toBe(USER.id);

    const setCookies = loginRes.headers['set-cookie'] || [];
    const accessCookie = setCookies.find((c) => c.startsWith('accessToken='));
    const refreshCookie = setCookies.find((c) => c.startsWith('refreshToken='));
    expect(accessCookie).toBeDefined();
    expect(refreshCookie).toBeDefined();
    // The actual bug: on plain HTTP a Secure cookie is silently dropped by the
    // browser, so no accessToken ever reached the API => 401 on every call.
    expect(accessCookie).not.toMatch(/;\s*Secure/i);
    expect(accessCookie).toMatch(/SameSite=Lax/i);
    expect(accessCookie).toMatch(/HttpOnly/i);
    expect(refreshCookie).not.toMatch(/;\s*Secure/i);
    expect(refreshCookie).toMatch(/SameSite=Lax/i);

    // The browser replays the stored cookie: this used to fail with
    // 401 {"error":"Authentication required."}
    const orderRes = await agent.get(`/get-sound-order?userId=${USER.id}&soundType=soundboard`);
    expect(orderRes.status).toBe(200);
    expect(orderRes.body).toEqual({ order: [] });

    const ambianceRes = await agent.get(`/ambianceSounds?userId=${USER.id}`);
    expect(ambianceRes.status).toBe(200);
  });

  it('without the cookie, /get-sound-order?userId=... still returns 401 (auth is enforced)', async () => {
    const res = await request(app).get(`/get-sound-order?userId=${USER.id}&soundType=soundboard`);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Authentication required.');
  });

  it('login behind a TLS-terminating proxy (x-forwarded-proto: https) sets Secure + SameSite=None cookies', async () => {
    const res = await request(app)
      .post('/login')
      .set('X-Forwarded-Proto', 'https')
      .send({ pseudo: 'HttpUser', password: PASSWORD });

    expect(res.status).toBe(200);
    const setCookies = res.headers['set-cookie'] || [];
    const accessCookie = setCookies.find((c) => c.startsWith('accessToken='));
    expect(accessCookie).toMatch(/;\s*Secure/i);
    expect(accessCookie).toMatch(/SameSite=None/i);
  });
});
