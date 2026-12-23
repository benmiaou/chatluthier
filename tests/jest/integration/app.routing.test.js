/**
 * Regression tests for srv/app.js routing:
 *
 * Bugs fixed:
 * - Unknown API routes (or wrong method on a known API path) used to fall
 *   through to the SPA fallback and return index.html with HTTP 200 — API
 *   errors looked like success to the client.
 * - Duplicate CORS layers (cors() + manual app.options('*') + manual header
 *   middleware) were removed; cors() alone handles preflight.
 * - JSON body limit lowered from 100mb to 1mb (uploads go through multer).
 */

jest.mock('../../../srv/database/db');
jest.mock('../../../srv/utils/audioProcessor', () => ({
  processUploadedAudio: jest.fn(),
  ffmpegAvailable: false,
}));

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../../../srv/app');

describe('app.js - API 404s are JSON, not index.html (regression)', () => {
  it('GET unknown extensionless path returns 404 JSON', async () => {
    const res = await request(app).get('/this-route-does-not-exist');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body.error).toBe('Not found');
    expect(res.text).not.toContain('<html');
  });

  it('wrong method on a known API path returns 404 JSON (e.g. GET /save-preset)', async () => {
    const res = await request(app).get('/save-preset');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Not found');
    expect(res.text).not.toContain('<html');
  });

  it('POST to an unknown API path returns 404 JSON', async () => {
    const res = await request(app).post('/definitely-not-an-endpoint').send({ a: 1 });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Not found');
  });

  it('missing static asset under /assets returns 404, not index.html', async () => {
    const res = await request(app).get('/assets/soundboard/nope.mp3');
    expect(res.status).toBe(404);
    expect(res.text).not.toContain('<html');
  });

  it('GET / serves the SPA (index.html)', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<html');
  });

  // srv_sound_data is gitignored, so CI has no real sound files: write a
  // hermetic fixture for the duration of the test instead of relying on one.
  describe('served /assets files from srv_sound_data', () => {
    const fixtureDir = path.join(__dirname, '..', '..', '..', 'srv_sound_data', 'soundboard');
    const fixturePath = path.join(fixtureDir, 'test-csp-fixture.mp3');

    beforeAll(() => {
      fs.mkdirSync(fixtureDir, { recursive: true });
      fs.writeFileSync(fixturePath, 'fake-mp3');
    });

    afterAll(() => {
      fs.rmSync(fixturePath, { force: true });
    });

    it('carry a sandboxing CSP header', async () => {
      const res = await request(app).get('/assets/soundboard/test-csp-fixture.mp3');
      expect(res.status).toBe(200);
      expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    });
  });
});

describe('app.js - body size limit (regression: 100mb JSON was accepted)', () => {
  it('rejects JSON bodies over 1mb with 413', async () => {
    const big = JSON.stringify({ data: 'x'.repeat(2 * 1024 * 1024) });
    const res = await request(app).post('/login').set('Content-Type', 'application/json').send(big);
    expect(res.status).toBe(413);
  });
});

describe('app.js - CORS preflight handled once by cors()', () => {
  it('OPTIONS preflight on an allowed origin returns 204 with CORS headers', async () => {
    const res = await request(app)
      .options('/login')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST');
    expect([200, 204]).toContain(res.status);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('rejects preflight from a disallowed origin', async () => {
    const res = await request(app)
      .options('/login')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
