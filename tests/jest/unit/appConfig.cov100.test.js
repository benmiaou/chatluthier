/**
 * appConfig coverage — getAppConfig() is evaluated once at require time and
 * dotenv.config() re-applies .env on every load, so each env-var branch needs a
 * fresh module registry (jest.resetModules) plus a no-op dotenv mock to control
 * whether the variable is present or not.
 */

// dotenv must not re-apply .env on each re-require
jest.mock('dotenv', () => ({ config: jest.fn() }));

const ENV_KEYS = [
  'VITE_API_BASE_URL',
  'VITE_WS_HOST',
  'PORT',
  'WS_PORT',
  'CORS_ORIGINS',
  'NODE_ENV',
  'LOG_LEVEL',
  'LOG_FILE',
  'MAX_LOG_FILE_SIZE',
  'MAX_LOG_FILES',
  'WS_ORIGINS',
];

function clearEnv() {
  for (const k of ENV_KEYS) delete process.env[k];
}

describe('appConfig — env-var branches', () => {
  let saved;

  beforeEach(() => {
    saved = {};
    for (const k of ENV_KEYS) {
      saved[k] = process.env[k];
    }
    clearEnv();
    jest.resetModules();
  });

  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    jest.resetModules();
  });

  it('falls back to defaults when no env var is set', () => {
    const config = require('../../../srv/config/appConfig');

    expect(config.frontend.apiBaseUrl).toBe('');
    expect(config.frontend.wsHost).toBe('');
    expect(config.backend.port).toBe(3000);
    expect(config.backend.wsPort).toBeNull();
    expect(config.backend.nodeEnv).toBe('development');
    expect(config.backend.logLevel).toBe('info');
    expect(config.backend.logFile).toBe('./logs/app.log');
    expect(config.backend.maxLogFileSize).toBe('10m');
    expect(config.backend.maxLogFiles).toBe(5);
    expect(config.backend.allowedOrigins).toEqual([
      'http://localhost:5173',
      'http://localhost:3000',
    ]);
    expect(config.security.cors.allowedOrigins).toEqual([
      'http://localhost:5173',
      'http://localhost:3000',
    ]);
    expect(config.security.contentSecurityPolicy['connect-src']).toEqual([
      "'self'",
      'ws://localhost:3001',
      'wss://localhost:3001',
    ]);
  });

  it('uses the env vars when they are set (lists split + trimmed)', () => {
    process.env.VITE_API_BASE_URL = 'https://api.example.com';
    process.env.VITE_WS_HOST = 'ws.example.com';
    process.env.PORT = '4567';
    process.env.WS_PORT = '4568';
    process.env.CORS_ORIGINS = 'https://a.example, https://b.example ,https://c.example';
    process.env.NODE_ENV = 'production';
    process.env.LOG_LEVEL = 'debug';
    process.env.LOG_FILE = '/tmp/custom.log';
    process.env.MAX_LOG_FILE_SIZE = '5m';
    process.env.MAX_LOG_FILES = '3';
    process.env.WS_ORIGINS = 'wss://x.example, wss://y.example';

    const config = require('../../../srv/config/appConfig');

    expect(config.frontend.apiBaseUrl).toBe('https://api.example.com');
    expect(config.frontend.wsHost).toBe('ws.example.com');
    expect(config.backend.port).toBe('4567');
    expect(config.backend.wsPort).toBe('4568');
    expect(config.backend.nodeEnv).toBe('production');
    expect(config.backend.logLevel).toBe('debug');
    expect(config.backend.logFile).toBe('/tmp/custom.log');
    expect(config.backend.maxLogFileSize).toBe('5m');
    expect(config.backend.maxLogFiles).toBe('3');
    expect(config.backend.allowedOrigins).toEqual([
      'https://a.example',
      'https://b.example',
      'https://c.example',
    ]);
    expect(config.security.cors.allowedOrigins).toEqual([
      'https://a.example',
      'https://b.example',
      'https://c.example',
    ]);
    expect(config.security.contentSecurityPolicy['connect-src']).toEqual([
      "'self'",
      'wss://x.example',
      'wss://y.example',
    ]);
  });
});
