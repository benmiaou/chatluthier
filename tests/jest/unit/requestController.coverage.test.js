/**
 * Coverage tests for requestController handlers (addSoundRequest / getRequests /
 * closeRequest): validation, auth, admin-only access and DB error paths.
 */

jest.mock('../../../srv/config/secret', () => () => ({
  accessTokenSecret: 'test-secret',
  refreshTokenSecret: 'test-refresh-secret',
}));

jest.mock('../../../srv/database/db');
jest.mock('../../../srv/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  access: jest.fn(),
  debug: jest.fn(),
}));

jest.mock('../../../srv/controllers/authController', () => ({
  verifyjwt: jest.fn(),
}));

const { createMockRequest, createMockResponse } = require('../utils/testHelpers');
const requestController = require('../../../srv/controllers/requestController');
const db = require('../../../srv/database/db');
const { verifyjwt } = require('../../../srv/controllers/authController');

function reqWithToken(body = {}, token = 'valid-token') {
  return createMockRequest({ cookies: token ? { accessToken: token } : {}, body });
}

describe('addSoundRequest', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.execute = jest.fn().mockResolvedValue({ changes: 1 });
    verifyjwt.mockResolvedValue({ userId: 'u1', pseudo: 'tester', isAdmin: false });
  });

  const validBody = { category: 'soundboard', file: 'sword.mp3', contexts: ['combat'] };

  it('returns 400 when required fields are missing', async () => {
    const res = createMockResponse();
    await requestController.addSoundRequest(reqWithToken({ category: 'soundboard' }, null), res);
    // missing fields are rejected before any auth check
    expect(res.statusCode).toBe(400);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('returns 400 without a token', async () => {
    const res = createMockResponse();
    await requestController.addSoundRequest(reqWithToken(validBody, null), res);
    expect(res.statusCode).toBe(400);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('creates the request and returns 201', async () => {
    const res = createMockResponse();
    await requestController.addSoundRequest(reqWithToken(validBody), res);
    expect(res.statusCode).toBe(201);
    const [sql, params] = db.execute.mock.calls[0];
    expect(sql).toMatch(/INSERT INTO sound_requests/);
    expect(params[0]).toBe('soundboard');
    expect(params[2]).toBe(JSON.stringify(['combat']));
    expect(params[4]).toBe('tester');
    expect(params[5]).toBe('pending');
  });

  it('returns 500 when the insert fails', async () => {
    db.execute.mockRejectedValueOnce(new Error('db down'));
    const res = createMockResponse();
    await requestController.addSoundRequest(reqWithToken(validBody), res);
    expect(res.statusCode).toBe(500);
  });
});

describe('getRequests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.query = jest.fn().mockResolvedValue([{ id: 1, status: 'pending' }]);
  });

  it('returns 400 without a token', async () => {
    const res = createMockResponse();
    await requestController.getRequests(reqWithToken({}, null), res);
    expect(res.statusCode).toBe(400);
    expect(db.query).not.toHaveBeenCalled();
  });

  it('returns 403 for a non-admin', async () => {
    verifyjwt.mockResolvedValue({ userId: 'u1', isAdmin: false });
    const res = createMockResponse();
    await requestController.getRequests(reqWithToken(), res);
    expect(res.statusCode).toBe(403);
    expect(db.query).not.toHaveBeenCalled();
  });

  it('returns the requests for an admin', async () => {
    verifyjwt.mockResolvedValue({ userId: 'admin', isAdmin: true });
    const res = createMockResponse();
    await requestController.getRequests(reqWithToken(), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual([{ id: 1, status: 'pending' }]);
  });

  it('returns 500 when the query fails', async () => {
    verifyjwt.mockResolvedValue({ userId: 'admin', isAdmin: true });
    db.query.mockRejectedValueOnce(new Error('db down'));
    const res = createMockResponse();
    await requestController.getRequests(reqWithToken(), res);
    expect(res.statusCode).toBe(500);
  });
});

describe('closeRequest', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.execute = jest.fn().mockResolvedValue({ changes: 1 });
  });

  it('returns 400 without token or requestId', async () => {
    const res = createMockResponse();
    await requestController.closeRequest(reqWithToken({ requestId: 5 }, null), res);
    expect(res.statusCode).toBe(400);

    const res2 = createMockResponse();
    await requestController.closeRequest(reqWithToken({}, 'valid-token'), res2);
    expect(res2.statusCode).toBe(400);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('returns 403 for a non-admin', async () => {
    verifyjwt.mockResolvedValue({ userId: 'u1', isAdmin: false });
    const res = createMockResponse();
    await requestController.closeRequest(reqWithToken({ requestId: 5 }), res);
    expect(res.statusCode).toBe(403);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('closes the request for an admin', async () => {
    verifyjwt.mockResolvedValue({ userId: 'admin', isAdmin: true });
    const res = createMockResponse();
    await requestController.closeRequest(reqWithToken({ requestId: 42 }), res);
    expect(res.statusCode).toBe(200);
    const [sql, params] = db.execute.mock.calls[0];
    expect(sql).toMatch(/UPDATE sound_requests SET status = 'closed'/);
    expect(params).toEqual([42]);
  });

  it('returns 500 when the update fails', async () => {
    verifyjwt.mockResolvedValue({ userId: 'admin', isAdmin: true });
    db.execute.mockRejectedValueOnce(new Error('db down'));
    const res = createMockResponse();
    await requestController.closeRequest(reqWithToken({ requestId: 42 }), res);
    expect(res.statusCode).toBe(500);
  });
});
