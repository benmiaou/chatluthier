/**
 * Coverage tests for srv/controllers/authController.js (target: 100%)
 *
 * Uses REAL jwt (test secrets via mocked config/secret) and the REAL logger
 * (per AGENTS.md convention for auth tests), mocked db, and spied fs for the
 * register file-system branch.
 *
 * Gaps covered here:
 * - refreshToken: payload without pseudo (email fallback, then userId fallback)
 * - cookie options derived from the REQUEST PROTOCOL, not NODE_ENV/hostname:
 *   HTTPS (req.secure or x-forwarded-proto: https) => secure + sameSite 'none',
 *   plain HTTP => lax + non-secure (pm2 deploys over HTTP; Secure cookies would
 *   be dropped by browsers and every authed call would fail with 401)
 * - checkSession: expired access token + refresh cookie => 401 token_expired (logger.info path)
 * - logout: token payload with and without userId (`|| 'unknown'`)
 * - register: user dir already exists (skip mkdir), UNIQUE race => 409, other error => 500
 * - requestPasswordReset / getSecretQuestion / checkPseudoAvailable / login /
 *   changePassword: db throwing => 500 catch blocks
 */

jest.mock('../../../srv/database/db');
jest.mock('../../../srv/config/secret', () => {
  return () => ({
    accessTokenSecret: 'cov100-access-secret-0123456789abcdef',
    refreshTokenSecret: 'cov100-refresh-secret-0123456789abcdef',
  });
});

const jwt = require('jsonwebtoken');
const fs = require('node:fs');
const db = require('../../../srv/database/db');
const { createMockRequest, createMockResponse, decodeToken } = require('../utils/testHelpers');
const authController = require('../../../srv/controllers/authController');
const { accessTokenSecret, refreshTokenSecret } = require('../../../srv/config/secret')();

function signAccess(payload, options) {
  return jwt.sign(payload, accessTokenSecret, options || { expiresIn: '1h' });
}

function signRefresh(payload, options) {
  return jwt.sign(payload, refreshTokenSecret, options || { expiresIn: '7d' });
}

function expiredAccessToken(payload) {
  // exp in the past => jwt.verify throws TokenExpiredError
  return jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, accessTokenSecret);
}

describe('authController cov100 - refreshToken identifier fallback and cookie branches', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('falls back to email when the refresh payload has no pseudo', () => {
    const token = signRefresh({ userId: 'u-email', email: 'e@example.com' });
    const req = createMockRequest({ cookies: { refreshToken: token }, hostname: 'localhost' });
    const res = createMockResponse();

    authController.refreshToken(req, res);

    expect(res.statusCode).toBe(200);
    expect(decodeToken(res.body.accessToken).pseudo).toBe('e@example.com');
  });

  it('falls back to userId when the refresh payload has neither pseudo nor email', () => {
    const token = signRefresh({ userId: 'u-only-id' });
    const req = createMockRequest({ cookies: { refreshToken: token }, hostname: 'localhost' });
    const res = createMockResponse();

    authController.refreshToken(req, res);

    expect(res.statusCode).toBe(200);
    expect(decodeToken(res.body.accessToken).pseudo).toBe('u-only-id');
  });

  it('uses sameSite lax + non-secure cookies on a plain-HTTP request (any hostname)', () => {
    const token = signRefresh({ userId: 'u1', pseudo: 'p' });
    const req = createMockRequest({ cookies: { refreshToken: token }, hostname: 'example.com' });
    const res = createMockResponse();

    authController.refreshToken(req, res);

    const accessCookie = res.cookieCalls.find((c) => c.name === 'accessToken');
    const refreshCookie = res.cookieCalls.find((c) => c.name === 'refreshToken');
    expect(accessCookie.options.sameSite).toBe('lax');
    expect(accessCookie.options.secure).toBe(false);
    expect(refreshCookie.options.sameSite).toBe('lax');
    expect(refreshCookie.options.secure).toBe(false);
  });

  it('uses sameSite none + secure cookies when the request arrived over HTTPS (req.secure)', () => {
    const token = signRefresh({ userId: 'u1', pseudo: 'p' });
    const req = createMockRequest({
      cookies: { refreshToken: token },
      hostname: 'example.com',
      secure: true,
    });
    const res = createMockResponse();

    authController.refreshToken(req, res);

    const accessCookie = res.cookieCalls.find((c) => c.name === 'accessToken');
    const refreshCookie = res.cookieCalls.find((c) => c.name === 'refreshToken');
    expect(accessCookie.options.sameSite).toBe('none');
    expect(accessCookie.options.secure).toBe(true);
    expect(refreshCookie.options.sameSite).toBe('none');
    expect(refreshCookie.options.secure).toBe(true);
  });

  it('treats x-forwarded-proto: https (TLS-terminating proxy) as a secure request', () => {
    const token = signRefresh({ userId: 'u1', pseudo: 'p' });
    const req = createMockRequest({
      cookies: { refreshToken: token },
      hostname: 'example.com',
      headers: { 'x-forwarded-proto': 'https' },
    });
    const res = createMockResponse();

    authController.refreshToken(req, res);

    const accessCookie = res.cookieCalls.find((c) => c.name === 'accessToken');
    expect(accessCookie.options.secure).toBe(true);
    expect(accessCookie.options.sameSite).toBe('none');
  });

  it('regression: NODE_ENV=production over plain HTTP must NOT set Secure (pm2 serves HTTP; Secure cookies get dropped by browsers => 401 on every authed call)', () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const token = signRefresh({ userId: 'u1', pseudo: 'p' });
      const req = createMockRequest({
        cookies: { refreshToken: token },
        hostname: 'example.com',
        headers: { 'x-forwarded-proto': 'http' },
      });
      const res = createMockResponse();

      authController.refreshToken(req, res);

      const accessCookie = res.cookieCalls.find((c) => c.name === 'accessToken');
      const refreshCookie = res.cookieCalls.find((c) => c.name === 'refreshToken');
      expect(accessCookie.options.secure).toBe(false);
      expect(refreshCookie.options.secure).toBe(false);
      expect(accessCookie.options.sameSite).toBe('lax');
      expect(refreshCookie.options.sameSite).toBe('lax');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});

describe('authController cov100 - checkSession expired-token branches', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 401 token_expired when the access token is expired and a refresh cookie exists', () => {
    const req = createMockRequest({
      cookies: {
        accessToken: expiredAccessToken({ userId: 'u1', pseudo: 'p' }),
        refreshToken: signRefresh({ userId: 'u1' }),
      },
    });
    const res = createMockResponse();

    authController.checkSession(req, res);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({
      isSignedIn: false,
      error: 'token_expired',
      message: 'Access token expired, please refresh',
    });
  });

  it('returns plain 401 isSignedIn:false when the access token is expired and no refresh cookie', () => {
    const req = createMockRequest({
      cookies: { accessToken: expiredAccessToken({ userId: 'u1' }) },
    });
    const res = createMockResponse();

    authController.checkSession(req, res);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ isSignedIn: false });
  });

  it('returns plain 401 isSignedIn:false for a malformed token (first && operand false)', () => {
    const req = createMockRequest({
      cookies: { accessToken: 'not-a-jwt', refreshToken: signRefresh({ userId: 'u1' }) },
    });
    const res = createMockResponse();

    authController.checkSession(req, res);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ isSignedIn: false });
  });
});

describe('authController cov100 - logout userId extraction', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('extracts userId from a valid access token cookie', () => {
    const req = createMockRequest({
      cookies: { accessToken: signAccess({ userId: 'u-logout', pseudo: 'p' }) },
    });
    const res = createMockResponse();

    authController.logout(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ message: 'Logged out successfully' });
    expect(res.cookieCalls.filter((c) => c.cleared).map((c) => c.name)).toEqual([
      'accessToken',
      'refreshToken',
    ]);
  });

  it("falls back to 'unknown' when the token payload has no userId", () => {
    const req = createMockRequest({
      cookies: { accessToken: signAccess({ pseudo: 'no-id' }) },
    });
    const res = createMockResponse();

    authController.logout(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ message: 'Logged out successfully' });
  });

  it('still logs out when the access token is invalid', () => {
    const req = createMockRequest({ cookies: { accessToken: 'garbage' } });
    const res = createMockResponse();

    authController.logout(req, res);

    expect(res.statusCode).toBe(200);
  });
});

describe('authController cov100 - registerWithPseudo branches', () => {
  const validBody = {
    pseudo: 'CovUser',
    password: 'password123',
    secretQuestion: 'Favorite color?',
    secretAnswer: 'blue',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    db.queryOne = jest.fn().mockResolvedValue(null); // pseudo not taken
    db.execute = jest.fn().mockResolvedValue({ changes: 1 });
    jest.spyOn(fs, 'existsSync').mockReturnValue(false);
    jest.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined);
    jest.spyOn(fs, 'writeFileSync').mockImplementation(() => undefined);
  });

  afterEach(() => {
    fs.existsSync.mockRestore();
    fs.mkdirSync.mockRestore();
    fs.writeFileSync.mockRestore();
  });

  it('skips mkdirSync when the user directory already exists', async () => {
    fs.existsSync.mockReturnValue(true);
    const req = createMockRequest({ body: { ...validBody } });
    const res = createMockResponse();

    await authController.registerWithPseudo(req, res);

    expect(res.statusCode).toBe(201);
    expect(fs.mkdirSync).not.toHaveBeenCalled();
    expect(fs.writeFileSync).toHaveBeenCalled();
  });

  it('returns 409 when the INSERT fails on a UNIQUE constraint (race)', async () => {
    db.execute = jest.fn().mockRejectedValue(new Error('UNIQUE constraint failed: users.pseudo'));
    const req = createMockRequest({ body: { ...validBody } });
    const res = createMockResponse();

    await authController.registerWithPseudo(req, res);

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: 'Pseudo already taken' });
  });

  it('returns 500 on a non-UNIQUE database error', async () => {
    db.execute = jest.fn().mockRejectedValue(new Error('disk I/O error'));
    const req = createMockRequest({ body: { ...validBody } });
    const res = createMockResponse();

    await authController.registerWithPseudo(req, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Registration failed' });
  });

  it('returns 500 when the pseudo lookup itself throws', async () => {
    db.queryOne = jest.fn().mockRejectedValue(new Error('db down'));
    const req = createMockRequest({ body: { ...validBody } });
    const res = createMockResponse();

    await authController.registerWithPseudo(req, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Registration failed' });
  });
});

describe('authController cov100 - 500 catch blocks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('requestPasswordReset returns 500 when the db throws', async () => {
    db.queryOne = jest.fn().mockRejectedValue(new Error('db down'));
    const req = createMockRequest({
      body: { pseudo: 'tester', secretAnswer: 'blue', newPassword: 'newpass123' },
    });
    const res = createMockResponse();

    await authController.requestPasswordReset(req, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Password reset failed' });
  });

  it('requestPasswordReset rejects a too-short new password before hitting the db', async () => {
    const req = createMockRequest({
      body: { pseudo: 'tester', secretAnswer: 'blue', newPassword: 'short' },
    });
    const res = createMockResponse();

    await authController.requestPasswordReset(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'New password must be 8-72 characters' });
  });

  it('requestPasswordReset rejects a too-short secret answer before hitting the db', async () => {
    const req = createMockRequest({
      body: { pseudo: 'tester', secretAnswer: 'x', newPassword: 'newpass123' },
    });
    const res = createMockResponse();

    await authController.requestPasswordReset(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Secret answer must be 2-200 characters' });
  });

  it('getSecretQuestion returns 500 when the db throws', async () => {
    db.queryOne = jest.fn().mockRejectedValue(new Error('db down'));
    const req = createMockRequest({ body: { pseudo: 'x' } });
    const res = createMockResponse();

    await authController.getSecretQuestion(req, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to retrieve secret question' });
  });

  it('checkPseudoAvailable returns 500 when the db throws', async () => {
    db.queryOne = jest.fn().mockRejectedValue(new Error('db down'));
    const req = createMockRequest({ body: { pseudo: 'x' } });
    const res = createMockResponse();

    await authController.checkPseudoAvailable(req, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to check pseudo availability' });
  });

  it('loginWithPseudo returns 500 when the db throws', async () => {
    db.queryOne = jest.fn().mockRejectedValue(new Error('db down'));
    const req = createMockRequest({ body: { pseudo: 'x', password: 'y' } });
    const res = createMockResponse();

    await authController.loginWithPseudo(req, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Login failed' });
  });

  it('changePassword returns 500 when the db throws after token verification', async () => {
    db.queryOne = jest.fn().mockRejectedValue(new Error('db down'));
    const req = createMockRequest({
      body: { currentPassword: 'old', newPassword: 'newpass123' },
      cookies: { accessToken: signAccess({ userId: 'u1', pseudo: 'p' }) },
    });
    const res = createMockResponse();

    await authController.changePassword(req, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Password change failed' });
  });
});

describe('authController cov100 - login cookie branches', () => {
  const bcrypt = require('bcrypt');
  const PASSWORD = 'password123';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  async function setupExistingUser() {
    db.queryOne = jest.fn().mockResolvedValue({
      id: 'u-login',
      pseudo: 'LoginUser',
      password_hash: await bcrypt.hash(PASSWORD, 4),
      is_admin: 0,
    });
  }

  it('sets sameSite none + secure cookies when the login request arrived over HTTPS', async () => {
    await setupExistingUser();
    const req = createMockRequest({
      body: { pseudo: 'LoginUser', password: PASSWORD },
      hostname: 'example.com',
      secure: true,
    });
    const res = createMockResponse();

    await authController.loginWithPseudo(req, res);

    expect(res.statusCode).toBe(200);
    const accessCookie = res.cookieCalls.find((c) => c.name === 'accessToken');
    const refreshCookie = res.cookieCalls.find((c) => c.name === 'refreshToken');
    expect(accessCookie.options.secure).toBe(true);
    expect(accessCookie.options.sameSite).toBe('none');
    expect(refreshCookie.options.secure).toBe(true);
    expect(refreshCookie.options.sameSite).toBe('none');
  });

  it('regression: login over plain HTTP sets non-secure lax cookies even when NODE_ENV=production (Secure cookies are dropped on HTTP => 401 on all authed calls)', async () => {
    await setupExistingUser();
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const req = createMockRequest({
        body: { pseudo: 'LoginUser', password: PASSWORD },
        hostname: '192.168.1.10',
      });
      const res = createMockResponse();

      await authController.loginWithPseudo(req, res);

      expect(res.statusCode).toBe(200);
      const accessCookie = res.cookieCalls.find((c) => c.name === 'accessToken');
      const refreshCookie = res.cookieCalls.find((c) => c.name === 'refreshToken');
      expect(accessCookie.options.secure).toBe(false);
      expect(accessCookie.options.sameSite).toBe('lax');
      expect(refreshCookie.options.secure).toBe(false);
      expect(refreshCookie.options.sameSite).toBe('lax');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('login with rememberMe issues a 365d refresh token', async () => {
    await setupExistingUser();
    const req = createMockRequest({
      body: { pseudo: 'LoginUser', password: PASSWORD, rememberMe: true },
      hostname: 'localhost',
    });
    const res = createMockResponse();

    await authController.loginWithPseudo(req, res);

    expect(res.statusCode).toBe(200);
    const refreshCookie = res.cookieCalls.find((c) => c.name === 'refreshToken');
    expect(refreshCookie.options.maxAge).toBe(365 * 24 * 60 * 60 * 1000);
    const payload = decodeToken(refreshCookie.value);
    expect(payload.exp - payload.iat).toBe(365 * 24 * 60 * 60);
  });
});
