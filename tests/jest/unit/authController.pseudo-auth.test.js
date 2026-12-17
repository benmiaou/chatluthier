/**
 * Pseudo/password auth flows: register, login, password reset, change-password.
 *
 * Regression guard for the changePassword authz fix: the target userId must come
 * from the verified JWT, never from the request body — previously any caller
 * could pass an arbitrary userId and attempt to change that user's password.
 */

jest.mock('../../../srv/config/secret', () => () => ({
  accessTokenSecret: 'test-access-secret-12345678901234567890',
  refreshTokenSecret: 'test-refresh-secret-12345678901234567890',
}));

jest.mock('../../../srv/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  access: jest.fn(),
  debug: jest.fn(),
}));

jest.mock('../../../srv/database/db');

const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const fs = require('node:fs');
const { createMockRequest, createMockResponse } = require('../utils/testHelpers');
const db = require('../../../srv/database/db');
const authController = require('../../../srv/controllers/authController');

const ACCESS_SECRET = 'test-access-secret-12345678901234567890';

function tokenFor(userId, extra = {}) {
  return jwt.sign({ userId, pseudo: 'tester', isAdmin: false, ...extra }, ACCESS_SECRET, {
    expiresIn: '1h',
  });
}

const PASSWORD = 'correct horse battery staple';
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);
const ANSWER_HASH = bcrypt.hashSync('blue', 4);

function setupDb({ user = null } = {}) {
  db.queryOne = jest.fn().mockResolvedValue(user);
  db.query = jest.fn().mockResolvedValue([]);
  db.execute = jest.fn().mockResolvedValue({ changes: 1 });
}

describe('registerWithPseudo', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupDb();
    // registerWithPseudo writes into srv/user_data — spy so the FS stays untouched
    jest.spyOn(fs, 'existsSync').mockReturnValue(false);
    jest.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined);
    jest.spyOn(fs, 'writeFileSync').mockImplementation(() => undefined);
  });

  afterEach(() => {
    fs.existsSync.mockRestore();
    fs.mkdirSync.mockRestore();
    fs.writeFileSync.mockRestore();
  });

  const validBody = {
    pseudo: 'NewUser',
    password: PASSWORD,
    secretQuestion: 'Favorite color?',
    secretAnswer: 'blue',
  };

  it('returns 400 when a required field is missing', async () => {
    const res = createMockResponse();
    await authController.registerWithPseudo(createMockRequest({ body: { pseudo: 'x' } }), res);
    expect(res.statusCode).toBe(400);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('returns 409 when the pseudo is already taken (case-insensitive check)', async () => {
    setupDb({ user: { id: 'existing' } });
    const res = createMockResponse();
    await authController.registerWithPseudo(
      createMockRequest({ body: { ...validBody, pseudo: 'newuser' } }),
      res
    );
    expect(res.statusCode).toBe(409);
    expect(res.body.error).toMatch(/already taken/i);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('returns 409 (not 500) when the UNIQUE constraint fires on a race', async () => {
    setupDb(); // existence check passes...
    db.execute.mockRejectedValueOnce(new Error('UNIQUE constraint failed: users.pseudo'));
    const res = createMockResponse();
    await authController.registerWithPseudo(createMockRequest({ body: validBody }), res);
    expect(res.statusCode).toBe(409);
    expect(res.body.error).toMatch(/already taken/i);
  });

  it('creates the user and returns 201', async () => {
    const res = createMockResponse();
    await authController.registerWithPseudo(createMockRequest({ body: validBody }), res);
    expect(res.statusCode).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.userId).toMatch(/^user_/);
    // password and secret answer must be stored hashed, never in clear
    const insertParams = db.execute.mock.calls[0][1];
    expect(insertParams[1]).toBe('NewUser');
    expect(insertParams[2]).not.toBe(PASSWORD);
    expect(bcrypt.compareSync(PASSWORD, insertParams[2])).toBe(true);
    expect(bcrypt.compareSync('blue', insertParams[4])).toBe(true);
  });
});

describe('checkPseudoAvailable', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupDb();
  });

  it('returns 400 on empty pseudo', async () => {
    const res = createMockResponse();
    await authController.checkPseudoAvailable(createMockRequest({ body: { pseudo: '  ' } }), res);
    expect(res.statusCode).toBe(400);
  });

  it('returns available:true when no user matches', async () => {
    const res = createMockResponse();
    await authController.checkPseudoAvailable(createMockRequest({ body: { pseudo: 'free' } }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body.available).toBe(true);
  });

  it('returns available:false when the pseudo exists', async () => {
    setupDb({ user: { id: 'u1' } });
    const res = createMockResponse();
    await authController.checkPseudoAvailable(
      createMockRequest({ body: { pseudo: 'taken' } }),
      res
    );
    expect(res.body.available).toBe(false);
  });
});

describe('getSecretQuestion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupDb();
  });

  it('returns 400 without pseudo', async () => {
    const res = createMockResponse();
    await authController.getSecretQuestion(createMockRequest({ body: {} }), res);
    expect(res.statusCode).toBe(400);
  });

  it('returns 404 when the user does not exist', async () => {
    const res = createMockResponse();
    await authController.getSecretQuestion(createMockRequest({ body: { pseudo: 'ghost' } }), res);
    expect(res.statusCode).toBe(404);
  });

  it('returns the secret question', async () => {
    setupDb({ user: { secret_question: 'Favorite color?' } });
    const res = createMockResponse();
    await authController.getSecretQuestion(createMockRequest({ body: { pseudo: 'tester' } }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body.secretQuestion).toBe('Favorite color?');
  });
});

describe('loginWithPseudo', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupDb({
      user: { id: 'u1', pseudo: 'Tester', password_hash: PASSWORD_HASH, is_admin: 1 },
    });
  });

  it('returns 401 for an unknown pseudo (same message as wrong password)', async () => {
    setupDb({ user: null });
    const res = createMockResponse();
    await authController.loginWithPseudo(
      createMockRequest({ hostname: 'localhost', body: { pseudo: 'ghost', password: PASSWORD } }),
      res
    );
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe('Invalid credentials');
  });

  it('returns 401 for a wrong password (same message as unknown user)', async () => {
    const res = createMockResponse();
    await authController.loginWithPseudo(
      createMockRequest({ hostname: 'localhost', body: { pseudo: 'Tester', password: 'wrong' } }),
      res
    );
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe('Invalid credentials');
    expect(res.cookieCalls.find((c) => c.name === 'accessToken')).toBeUndefined();
  });

  it('sets httpOnly cookies and returns user info on success', async () => {
    const res = createMockResponse();
    await authController.loginWithPseudo(
      createMockRequest({
        hostname: 'localhost',
        body: { pseudo: 'tester', password: PASSWORD, rememberMe: true },
      }),
      res
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ userId: 'u1', pseudo: 'Tester', isAdmin: 1 });
    const access = res.cookieCalls.find((c) => c.name === 'accessToken');
    const refresh = res.cookieCalls.find((c) => c.name === 'refreshToken');
    expect(access.options.httpOnly).toBe(true);
    expect(refresh.options.httpOnly).toBe(true);
    // rememberMe extends the refresh cookie to 365 days
    expect(refresh.options.maxAge).toBe(365 * 24 * 60 * 60 * 1000);
    // the access token must be verifiable and carry the admin flag
    const payload = jwt.verify(access.value, ACCESS_SECRET);
    expect(payload.userId).toBe('u1');
    expect(payload.isAdmin).toBe(1);
  });

  it('uses a 7-day refresh cookie without rememberMe', async () => {
    const res = createMockResponse();
    await authController.loginWithPseudo(
      createMockRequest({ hostname: 'localhost', body: { pseudo: 'Tester', password: PASSWORD } }),
      res
    );
    const refresh = res.cookieCalls.find((c) => c.name === 'refreshToken');
    expect(refresh.options.maxAge).toBe(7 * 24 * 60 * 60 * 1000);
  });
});

describe('requestPasswordReset', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupDb({
      user: { id: 'u1', password_hash: PASSWORD_HASH, secret_answer_hash: ANSWER_HASH },
    });
  });

  it('returns 400 when fields are missing', async () => {
    const res = createMockResponse();
    await authController.requestPasswordReset(createMockRequest({ body: { pseudo: 'x' } }), res);
    expect(res.statusCode).toBe(400);
  });

  it('returns 404 for an unknown user', async () => {
    setupDb({ user: null });
    const res = createMockResponse();
    await authController.requestPasswordReset(
      createMockRequest({
        body: { pseudo: 'ghost', secretAnswer: 'blue', newPassword: 'n3wpass1' },
      }),
      res
    );
    expect(res.statusCode).toBe(404);
  });

  it('returns 401 when the secret answer is wrong', async () => {
    const res = createMockResponse();
    await authController.requestPasswordReset(
      createMockRequest({
        body: { pseudo: 'tester', secretAnswer: 'red', newPassword: 'n3wpass1' },
      }),
      res
    );
    expect(res.statusCode).toBe(401);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('updates the password hash on success', async () => {
    const res = createMockResponse();
    await authController.requestPasswordReset(
      createMockRequest({
        body: { pseudo: 'tester', secretAnswer: 'blue', newPassword: 'n3w password' },
      }),
      res
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    const [sql, params] = db.execute.mock.calls[0];
    expect(sql).toMatch(/UPDATE users SET password_hash/);
    expect(params[1]).toBe('u1');
    expect(bcrypt.compareSync('n3w password', params[0])).toBe(true);
  });
});

describe('changePassword — token-derived userId (authz regression)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupDb({ user: { password_hash: PASSWORD_HASH } });
  });

  it('returns 401 without a token', async () => {
    const res = createMockResponse();
    await authController.changePassword(
      createMockRequest({
        body: { userId: 'u1', currentPassword: PASSWORD, newPassword: 'n3wpass1' },
      }),
      res
    );
    expect(res.statusCode).toBe(401);
    expect(db.queryOne).not.toHaveBeenCalled();
  });

  it('returns 401 with an invalid token', async () => {
    const res = createMockResponse();
    await authController.changePassword(
      createMockRequest({
        cookies: { accessToken: 'garbage' },
        body: { userId: 'u1', currentPassword: PASSWORD, newPassword: 'n3wpass1' },
      }),
      res
    );
    expect(res.statusCode).toBe(401);
    expect(db.queryOne).not.toHaveBeenCalled();
  });

  it('returns 400 when passwords are missing', async () => {
    const res = createMockResponse();
    await authController.changePassword(
      createMockRequest({
        cookies: { accessToken: tokenFor('u1') },
        body: { userId: 'u1', currentPassword: PASSWORD },
      }),
      res
    );
    expect(res.statusCode).toBe(400);
  });

  it('ignores the body userId and always uses the token userId', async () => {
    const res = createMockResponse();
    await authController.changePassword(
      createMockRequest({
        cookies: { accessToken: tokenFor('token-user') },
        body: { userId: 'VICTIM', currentPassword: PASSWORD, newPassword: 'n3wpass1' },
      }),
      res
    );
    expect(res.statusCode).toBe(200);
    // the DB lookup must target the token's user, not the body's
    expect(db.queryOne.mock.calls[0][1]).toEqual(['token-user']);
    expect(db.execute.mock.calls[0][1][1]).toBe('token-user');
  });

  it('returns 404 when the token user does not exist', async () => {
    setupDb({ user: null });
    const res = createMockResponse();
    await authController.changePassword(
      createMockRequest({
        cookies: { accessToken: tokenFor('ghost') },
        body: { currentPassword: PASSWORD, newPassword: 'n3wpass1' },
      }),
      res
    );
    expect(res.statusCode).toBe(404);
  });

  it('returns 401 when the current password is wrong', async () => {
    const res = createMockResponse();
    await authController.changePassword(
      createMockRequest({
        cookies: { accessToken: tokenFor('u1') },
        body: { currentPassword: 'nope', newPassword: 'n3wpass1' },
      }),
      res
    );
    expect(res.statusCode).toBe(401);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('changes the password on success', async () => {
    const res = createMockResponse();
    await authController.changePassword(
      createMockRequest({
        cookies: { accessToken: tokenFor('u1') },
        body: { currentPassword: PASSWORD, newPassword: 'brand new' },
      }),
      res
    );
    expect(res.statusCode).toBe(200);
    const [sql, params] = db.execute.mock.calls[0];
    expect(sql).toMatch(/UPDATE users SET password_hash/);
    expect(bcrypt.compareSync('brand new', params[0])).toBe(true);
  });
});

describe('logout', () => {
  it('clears both cookies and returns 200', async () => {
    const res = createMockResponse();
    await authController.logout(
      createMockRequest({ cookies: { accessToken: tokenFor('u1') } }),
      res
    );
    expect(res.statusCode).toBe(200);
    const cleared = res.cookieCalls.filter((c) => c.cleared).map((c) => c.name);
    expect(cleared).toEqual(expect.arrayContaining(['accessToken', 'refreshToken']));
  });
});
