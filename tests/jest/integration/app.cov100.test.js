/**
 * Coverage tests for srv/app.js (target: 100%)
 *
 * Covers the gaps left by app.routing.test.js:
 * - CORS origin callback: non-localhost origin present in allowedOrigins
 *   (CORS_ORIGINS is set below before appConfig is loaded, since dotenv does
 *   not override existing env vars).
 * - The 404 middleware "next()" path + SPA fallback app.get('*') handler,
 *   reached via a GET on an extensioned, non-API, non-static path.
 * - Production-only env validation (L16-L24): requiredEnvVars gets
 *   VITE_API_BASE_URL appended, missing vars trigger logger.error +
 *   process.exit(1). Loaded in an isolated module registry with
 *   NODE_ENV=production and a mocked process.exit.
 */

// Must be set before srv/config/appConfig.js is required (dotenv won't override it)
process.env.CORS_ORIGINS = 'https://app.example.com,https://alt.example.com';

jest.mock('../../../srv/database/db');
jest.mock('../../../srv/utils/audioProcessor', () => ({
  processUploadedAudio: jest.fn(),
  ffmpegAvailable: false,
}));

const request = require('supertest');
const app = require('../../../srv/app');

describe('app.js cov100 - CORS origin callback, allowed non-localhost origin', () => {
  it('reflects an origin listed in CORS_ORIGINS (not localhost) with credentials', async () => {
    const res = await request(app).get('/check-session').set('Origin', 'https://app.example.com');
    expect(res.headers['access-control-allow-origin']).toBe('https://app.example.com');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('preflight from an allowed non-localhost origin is accepted', async () => {
    const res = await request(app)
      .options('/login')
      .set('Origin', 'https://alt.example.com')
      .set('Access-Control-Request-Method', 'POST');
    expect([200, 204]).toContain(res.status);
    expect(res.headers['access-control-allow-origin']).toBe('https://alt.example.com');
  });

  it('still rejects an origin that is neither localhost nor allowed', async () => {
    const res = await request(app).get('/check-session').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('app.js cov100 - 404 middleware next() + SPA fallback (app.get *)', () => {
  it('GET an extensioned non-API path falls through to the SPA fallback (index.html)', async () => {
    const res = await request(app).get('/some-client-page.html');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<html');
  });

  it('GET /assets missing file still returns 404 (static prefix branch)', async () => {
    const res = await request(app).get('/assets/whatever/missing.png');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Not found');
  });
});

describe('app.js cov100 - production env validation (isolated module registry)', () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...ORIGINAL_ENV };
  });

  afterEach(() => {
    process.env = ORIGINAL_ENV;
  });

  function loadAppInIsolation() {
    let loaded;
    jest.isolateModules(() => {
      loaded = require('../../../srv/app');
    });
    return loaded;
  }

  it('in production, missing VITE_API_BASE_URL logs an error and calls process.exit(1)', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.VITE_API_BASE_URL;
    const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});

    loadAppInIsolation();

    expect(exitSpy).toHaveBeenCalledWith(1);
    exitSpy.mockRestore();
  });

  it('in production, all required env vars present => no exit, app loads', () => {
    process.env.NODE_ENV = 'production';
    process.env.VITE_API_BASE_URL = 'https://api.example.com';
    const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});

    const isolatedApp = loadAppInIsolation();

    expect(exitSpy).not.toHaveBeenCalled();
    expect(typeof isolatedApp).toBe('function');
    exitSpy.mockRestore();
  });

  it('outside production, a missing NODE_ENV logs an error but does NOT exit', () => {
    // dotenv would reload NODE_ENV=development from .env — neutralize it so the
    // variable really is missing when app.js runs its env check
    jest.doMock('dotenv', () => ({ config: jest.fn() }));
    delete process.env.NODE_ENV; // nodeEnv falls back to 'development'
    delete process.env.VITE_API_BASE_URL;
    const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});

    const isolatedApp = loadAppInIsolation();

    expect(exitSpy).not.toHaveBeenCalled();
    expect(typeof isolatedApp).toBe('function');
    exitSpy.mockRestore();
    jest.dontMock('dotenv');
  });

  it('in production, a request from an allowed origin is still accepted after reload', async () => {
    process.env.NODE_ENV = 'production';
    process.env.VITE_API_BASE_URL = 'https://api.example.com';
    const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});

    const isolatedApp = loadAppInIsolation();
    const res = await request(isolatedApp)
      .get('/check-session')
      .set('Origin', 'https://app.example.com');

    expect(res.headers['access-control-allow-origin']).toBe('https://app.example.com');
    exitSpy.mockRestore();
  });
});
