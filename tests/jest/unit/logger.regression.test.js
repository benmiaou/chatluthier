/**
 * Regression tests for logger.js
 *
 * These tests use the REAL logger module (not mocked) to catch
 * missing methods that would cause runtime TypeError in production.
 *
 * Bug fixed: logger.access() was missing, causing checkSession,
 * refreshToken, logout (and authenticateToken middleware) to throw
 * "logger.access is not a function" inside try/catch, returning 401.
 */

describe('logger - regression: all methods used in production exist', () => {
  let logger;

  beforeEach(() => {
    jest.resetModules();
    // Require the REAL logger — no mock
    logger = require('../../../srv/utils/logger');
  });

  it('should have access() method (used by authController and authMiddleware)', () => {
    expect(typeof logger.access).toBe('function');
  });

  it('should have info() method', () => {
    expect(typeof logger.info).toBe('function');
  });

  it('should have error() method', () => {
    expect(typeof logger.error).toBe('function');
  });

  it('should have warn() method', () => {
    expect(typeof logger.warn).toBe('function');
  });

  it('should have debug() method', () => {
    expect(typeof logger.debug).toBe('function');
  });

  it('should have wrapDatabaseMethods() method', () => {
    expect(typeof logger.wrapDatabaseMethods).toBe('function');
  });

  it('access() should not throw when called with valid args', () => {
    expect(() => {
      logger.access('user123', 'TEST_ACTION', { path: '/test', ip: '127.0.0.1' });
    }).not.toThrow();
  });

  it('access() should not throw when called with minimal args', () => {
    expect(() => {
      logger.access('user123', 'LOGOUT');
    }).not.toThrow();
  });

  it('access() should delegate to info() (spy on info)', () => {
    const infoSpy = jest.spyOn(logger, 'info');
    logger.access('user456', 'SESSION_CHECK', { extra: 'data' });
    expect(infoSpy).toHaveBeenCalledWith(
      expect.stringContaining('SESSION_CHECK'),
      expect.objectContaining({ userId: 'user456', type: 'access' })
    );
    infoSpy.mockRestore();
  });

  it('all production logger calls should not throw', () => {
    // Simulate every logger.X call found in srv/
    expect(() => {
      logger.info('test info');
      logger.error('test error', { context: 'test' });
      logger.warn('test warn');
      logger.debug('test debug');
      logger.access('user1', 'AUTHENTICATED', { path: '/api', ip: '::1' });
      logger.access('user2', 'TOKEN_REFRESH', { userId: 'user2' });
      logger.access('user3', 'SESSION_CHECK', { pseudo: 'test' });
      logger.access('user4', 'LOGOUT');
    }).not.toThrow();
  });
});
