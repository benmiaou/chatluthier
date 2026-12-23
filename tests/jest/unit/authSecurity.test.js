/**
 * Anti-bot hardening tests: server-side input validation on the auth endpoints,
 * the registration honeypot, and the HTTP sliding-window rate limiter.
 *
 * The logger is intentionally NOT mocked here (auth regression rule): a missing
 * logger method must surface as a real failure, not a mock.
 */

jest.mock('../../../srv/database/db');

const fs = require('node:fs');
const db = require('../../../srv/database/db');
const authController = require('../../../srv/controllers/authController');
const { createRateLimiter } = require('../../../srv/utils/httpRateLimiter');
const { createMockRequest, createMockResponse } = require('../utils/testHelpers');

const VALID_BODY = {
  pseudo: 'ValidUser',
  password: 'correct horse battery staple',
  secretQuestion: 'Favorite color?',
  secretAnswer: 'blue',
};

function setupDb({ user = null } = {}) {
  db.queryOne = jest.fn().mockResolvedValue(user);
  db.query = jest.fn().mockResolvedValue([]);
  db.execute = jest.fn().mockResolvedValue({ changes: 1 });
}

describe('registerWithPseudo — input validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupDb();
    jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    jest.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined);
    jest.spyOn(fs, 'writeFileSync').mockImplementation(() => undefined);
  });

  afterEach(() => {
    fs.existsSync.mockRestore();
    fs.mkdirSync.mockRestore();
    fs.writeFileSync.mockRestore();
  });

  it.each([
    ['too short', 'ab'],
    ['too long', 'a'.repeat(21)],
    ['invalid characters', 'bad pseudo!'],
    ['empty after trim', '   '],
  ])('rejects a pseudo that is %s with 400 and writes nothing', async (_label, pseudo) => {
    const res = createMockResponse();
    await authController.registerWithPseudo(
      createMockRequest({ body: { ...VALID_BODY, pseudo } }),
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/Pseudo must be 3-20 characters/);
    expect(db.execute).not.toHaveBeenCalled();
    expect(fs.writeFileSync).not.toHaveBeenCalled();
  });

  it.each([
    ['too short', 'short'],
    ['too long', 'x'.repeat(73)],
    ['not a string', 12345678],
  ])('rejects a password that is %s with 400', async (_label, password) => {
    const res = createMockResponse();
    await authController.registerWithPseudo(
      createMockRequest({ body: { ...VALID_BODY, password } }),
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/Password must be 8-72 characters/);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('rejects a too-short secret question with 400', async () => {
    const res = createMockResponse();
    await authController.registerWithPseudo(
      createMockRequest({ body: { ...VALID_BODY, secretQuestion: 'ab' } }),
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/Secret question must be 3-200 characters/);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('rejects a too-short secret answer with 400', async () => {
    const res = createMockResponse();
    await authController.registerWithPseudo(
      createMockRequest({ body: { ...VALID_BODY, secretAnswer: 'a' } }),
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/Secret answer must be 2-200 characters/);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('accepts boundary values: 3-char pseudo, 8-char password, 2-char answer', async () => {
    const res = createMockResponse();
    await authController.registerWithPseudo(
      createMockRequest({
        body: { pseudo: 'abc', password: '12345678', secretQuestion: 'abc', secretAnswer: 'ab' },
      }),
      res
    );
    expect(res.statusCode).toBe(201);
    expect(db.execute).toHaveBeenCalled();
  });
});

describe('registerWithPseudo — honeypot', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupDb();
    jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    jest.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined);
    jest.spyOn(fs, 'writeFileSync').mockImplementation(() => undefined);
  });

  afterEach(() => {
    fs.existsSync.mockRestore();
    fs.mkdirSync.mockRestore();
    fs.writeFileSync.mockRestore();
  });

  it('returns a fake 201 but creates nothing when the honeypot field is filled', async () => {
    const res = createMockResponse();
    await authController.registerWithPseudo(
      createMockRequest({ body: { ...VALID_BODY, email: 'spam@example.com' }, ip: '1.2.3.4' }),
      res
    );
    expect(res.statusCode).toBe(201);
    expect(res.body.success).toBe(true);
    // nothing must reach the database or the filesystem
    expect(db.queryOne).not.toHaveBeenCalled();
    expect(db.execute).not.toHaveBeenCalled();
    expect(fs.writeFileSync).not.toHaveBeenCalled();
  });

  it('accepts an empty honeypot field like a normal registration', async () => {
    const res = createMockResponse();
    await authController.registerWithPseudo(
      createMockRequest({ body: { ...VALID_BODY, email: '' } }),
      res
    );
    expect(res.statusCode).toBe(201);
    expect(db.execute).toHaveBeenCalled();
  });
});

describe('changePassword / requestPasswordReset — password rules', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupDb();
  });

  it('changePassword rejects a new password shorter than 8 characters', async () => {
    const res = createMockResponse();
    await authController.changePassword(
      createMockRequest({
        body: { currentPassword: 'whatever1', newPassword: 'short' },
        cookies: { accessToken: 'unused-token' },
      }),
      res
    );
    // validation fires before any token/db work
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/New password must be 8-72 characters/);
    expect(db.queryOne).not.toHaveBeenCalled();
  });

  it('requestPasswordReset rejects a short new password with 400', async () => {
    const res = createMockResponse();
    await authController.requestPasswordReset(
      createMockRequest({
        body: { pseudo: 'ValidUser', secretAnswer: 'blue', newPassword: 'short' },
      }),
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/New password must be 8-72 characters/);
    expect(db.queryOne).not.toHaveBeenCalled();
  });

  it('requestPasswordReset rejects an invalid pseudo with 400', async () => {
    const res = createMockResponse();
    await authController.requestPasswordReset(
      createMockRequest({
        body: { pseudo: 'bad pseudo!', secretAnswer: 'blue', newPassword: 'longenough1' },
      }),
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/Pseudo must be 3-20 characters/);
    expect(db.queryOne).not.toHaveBeenCalled();
  });
});

describe('httpRateLimiter', () => {
  function mockReq(ip) {
    return { ip };
  }

  it('allows up to max requests per key, then answers 429 with Retry-After', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 3, message: 'slow down' });
    const next = jest.fn();
    for (let i = 0; i < 3; i++) {
      const res = createMockResponse();
      limiter(mockReq('10.0.0.1'), res, next);
      expect(res.statusCode).toBe(200); // untouched
    }
    expect(next).toHaveBeenCalledTimes(3);

    const res = createMockResponse();
    limiter(mockReq('10.0.0.1'), res, next);
    expect(res.statusCode).toBe(429);
    expect(res.body).toEqual({ error: 'slow down' });
    expect(res.headers['Retry-After']).toBeGreaterThan(0);
    expect(next).toHaveBeenCalledTimes(3); // not called again
  });

  it('tracks keys independently (one IP being limited does not affect another)', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1 });
    const next = jest.fn();
    limiter(mockReq('10.0.0.1'), createMockResponse(), next);
    const blocked = createMockResponse();
    limiter(mockReq('10.0.0.1'), blocked, next);
    expect(blocked.statusCode).toBe(429);

    const other = createMockResponse();
    limiter(mockReq('10.0.0.2'), other, next);
    expect(other.statusCode).toBe(200);
    expect(next).toHaveBeenCalledTimes(2);
  });

  it('lets requests through again once the window has passed', () => {
    jest.useFakeTimers();
    try {
      const limiter = createRateLimiter({ windowMs: 1000, max: 1 });
      const next = jest.fn();
      limiter(mockReq('10.0.0.1'), createMockResponse(), next);
      const blocked = createMockResponse();
      limiter(mockReq('10.0.0.1'), blocked, next);
      expect(blocked.statusCode).toBe(429);

      jest.advanceTimersByTime(1001);
      const res = createMockResponse();
      limiter(mockReq('10.0.0.1'), res, next);
      expect(res.statusCode).toBe(200);
      expect(next).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('skip option bypasses the limiter entirely', () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      max: 1,
      skip: () => true,
    });
    const next = jest.fn();
    for (let i = 0; i < 5; i++) {
      limiter(mockReq('10.0.0.1'), createMockResponse(), next);
    }
    expect(next).toHaveBeenCalledTimes(5);
  });

  it('falls back to socket remoteAddress then unknown when ip is missing', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1 });
    const next = jest.fn();

    // No ip, socket.remoteAddress present: used as the key
    limiter({ socket: { remoteAddress: '192.168.1.1' } }, createMockResponse(), next);
    const blocked = createMockResponse();
    limiter({ socket: { remoteAddress: '192.168.1.1' } }, blocked, next);
    expect(blocked.statusCode).toBe(429);

    // No ip and no socket at all: 'unknown' key
    limiter({}, createMockResponse(), next);
    const blockedUnknown = createMockResponse();
    limiter({}, blockedUnknown, next);
    expect(blockedUnknown.statusCode).toBe(429);
  });

  it('sweeper keeps entries that are still fresh', () => {
    jest.useFakeTimers();
    try {
      const limiter = createRateLimiter({ windowMs: 1000, max: 5 });
      const next = jest.fn();
      jest.advanceTimersByTime(999);
      limiter(mockReq('10.0.0.1'), createMockResponse(), next); // hit at t=999
      jest.advanceTimersByTime(1); // t=1000: sweeper runs, hit is 1ms old -> kept

      const res = createMockResponse();
      limiter(mockReq('10.0.0.1'), res, next);
      expect(res.statusCode).toBe(200);
    } finally {
      jest.useRealTimers();
    }
  });
});
