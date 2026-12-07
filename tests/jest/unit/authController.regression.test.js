/**
 * Regression tests for authController.js with the REAL logger
 *
 * Bug fixed: logger.access() was missing → checkSession/refreshToken/logout
 * threw TypeError inside try/catch → returned 401 even with valid token.
 *
 * These tests do NOT mock the logger, so they catch this class of bug.
 */

// Mock only the database and secret — use REAL logger and REAL jwt
jest.mock('../../../srv/database/db');
jest.mock('../../../srv/config/secret', () => {
  return () => ({
    accessTokenSecret: 'regression-test-access-secret-abcdefghijklmnop',
    refreshTokenSecret: 'regression-test-refresh-secret-abcdefghijklmnop',
  });
});

const jwt = require('jsonwebtoken');
const { createMockRequest, createMockResponse, createMockUser } = require('../utils/testHelpers');
const authController = require('../../../srv/controllers/authController');
const { accessTokenSecret, refreshTokenSecret } = require('../../../srv/config/secret')();

describe('authController - regression: real logger (no mock)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('checkSession with valid token (regression: was returning 401)', () => {
    it('should return 200 with isSignedIn:true for valid cookie token', () => {
      const user = createMockUser({ isAdmin: true });
      const token = jwt.sign(
        { userId: user.userId, pseudo: user.pseudo, isAdmin: true },
        accessTokenSecret,
        { expiresIn: '1h' }
      );

      const req = createMockRequest({ cookies: { accessToken: token } });
      const res = createMockResponse();

      authController.checkSession(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.isSignedIn).toBe(true);
      expect(res.body.userId).toBe(user.userId);
      expect(res.body.isAdmin).toBe(true);
    });

    it('should return 200 for valid Authorization header token', () => {
      const user = createMockUser();
      const token = jwt.sign(
        { userId: user.userId, pseudo: user.pseudo, isAdmin: false },
        accessTokenSecret,
        { expiresIn: '1h' }
      );

      const req = createMockRequest({ headers: { authorization: `Bearer ${token}` } });
      const res = createMockResponse();

      authController.checkSession(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.isSignedIn).toBe(true);
    });

    it('should return 401 when no token provided', () => {
      const req = createMockRequest();
      const res = createMockResponse();

      authController.checkSession(req, res);

      expect(res.statusCode).toBe(401);
      expect(res.body.isSignedIn).toBe(false);
    });
  });

  describe('refreshToken with valid token (regression: was returning 401)', () => {
    it('should return 200 with new accessToken for valid refresh token in cookie', () => {
      const user = createMockUser({ isAdmin: true });
      const refreshToken = jwt.sign(
        { userId: user.userId, pseudo: user.pseudo, isAdmin: true },
        refreshTokenSecret,
        { expiresIn: '7d' }
      );

      const req = createMockRequest({
        cookies: { refreshToken },
        hostname: 'localhost',
      });
      const res = createMockResponse();

      authController.refreshToken(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.body).toHaveProperty('accessToken');
      // Verify the new token is valid
      const decoded = jwt.verify(res.body.accessToken, accessTokenSecret);
      expect(decoded.userId).toBe(user.userId);
      expect(decoded.isAdmin).toBe(true);
    });

    it('should return 401 when no refresh token provided', () => {
      const req = createMockRequest({ hostname: 'localhost' });
      const res = createMockResponse();

      authController.refreshToken(req, res);

      expect(res.statusCode).toBe(401);
      expect(res.body.error).toContain('No refresh token');
    });
  });

  describe('logout (regression: was throwing on logger.access)', () => {
    it('should clear cookies and return 200 without throwing', () => {
      const req = createMockRequest({
        cookies: { accessToken: 'token', refreshToken: 'refresh' },
        user: { id: 'test-user' },
      });
      const res = createMockResponse();

      expect(() => {
        authController.logout(req, res);
      }).not.toThrow();

      expect(res.statusCode).toBe(200);
      expect(res.body.message).toContain('Logged out');
    });
  });
});
