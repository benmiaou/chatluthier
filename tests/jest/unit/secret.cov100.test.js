/**
 * Coverage tests for srv/config/secret.js (target: 100%)
 *
 * secret.js exports loadSecrets() which:
 *  1. returns env vars ACCESS_TOKEN_SECRET / REFRESH_TOKEN_SECRET when BOTH set
 *  2. otherwise reads + parses srv/Tokens (fallback for local dev)
 *  3. on any read/parse error, logs and throws a descriptive Error
 *
 * All branches of the `env && env` condition are exercised:
 * both set / only access set / only refresh set / neither set.
 */

const fs = require('fs'); // same module object as require('node:fs') used inside secret.js
const path = require('node:path');

jest.mock('../../../srv/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
  access: jest.fn(),
}));

const logger = require('../../../srv/utils/logger');
const loadSecrets = require('../../../srv/config/secret');

const ENV_KEYS = ['ACCESS_TOKEN_SECRET', 'REFRESH_TOKEN_SECRET'];
let savedEnv;

// srv/Tokens is gitignored and absent in CI — mock it instead of reading the real file.
const TOKENS_PATH = path.join(__dirname, '..', '..', '..', 'srv', 'Tokens');
const FILE_SECRETS = {
  ACCESS_TOKEN_SECRET: 'file-access-secret',
  REFRESH_TOKEN_SECRET: 'file-refresh-secret',
};

function mockTokensFile() {
  const actualFs = jest.requireActual('fs');
  jest.spyOn(fs, 'readFileSync').mockImplementation((p, ...rest) => {
    if (String(p) === TOKENS_PATH) return JSON.stringify(FILE_SECRETS);
    return actualFs.readFileSync(p, ...rest);
  });
}

beforeEach(() => {
  savedEnv = {};
  for (const k of ENV_KEYS) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
  jest.clearAllMocks();
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  jest.restoreAllMocks();
});

describe('secret.js - environment variable branch', () => {
  it('returns both secrets from env when ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET are set', () => {
    process.env.ACCESS_TOKEN_SECRET = 'env-access';
    process.env.REFRESH_TOKEN_SECRET = 'env-refresh';
    const secrets = loadSecrets();
    expect(secrets).toEqual({
      accessTokenSecret: 'env-access',
      refreshTokenSecret: 'env-refresh',
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('falls back to the Tokens file when only ACCESS_TOKEN_SECRET is set (refresh missing)', () => {
    process.env.ACCESS_TOKEN_SECRET = 'env-access-only';
    // REFRESH_TOKEN_SECRET unset -> condition false on 2nd operand
    mockTokensFile();
    const secrets = loadSecrets();
    expect(secrets).toEqual({
      accessTokenSecret: FILE_SECRETS.ACCESS_TOKEN_SECRET,
      refreshTokenSecret: FILE_SECRETS.REFRESH_TOKEN_SECRET,
    });
  });

  it('falls back to the Tokens file when only REFRESH_TOKEN_SECRET is set (access missing)', () => {
    process.env.REFRESH_TOKEN_SECRET = 'env-refresh-only';
    // ACCESS_TOKEN_SECRET unset -> condition false on 1st operand
    mockTokensFile();
    const secrets = loadSecrets();
    expect(secrets).toEqual({
      accessTokenSecret: FILE_SECRETS.ACCESS_TOKEN_SECRET,
      refreshTokenSecret: FILE_SECRETS.REFRESH_TOKEN_SECRET,
    });
  });

  it('reads and parses the srv/Tokens file when no env vars are set', () => {
    mockTokensFile();
    const secrets = loadSecrets();
    expect(secrets).toEqual({
      accessTokenSecret: FILE_SECRETS.ACCESS_TOKEN_SECRET,
      refreshTokenSecret: FILE_SECRETS.REFRESH_TOKEN_SECRET,
    });
  });
});

describe('secret.js - error branch (catch)', () => {
  it('logs and throws when the Tokens file cannot be read', () => {
    jest.spyOn(fs, 'readFileSync').mockImplementation(() => {
      throw new Error('ENOENT: no such file or directory');
    });
    expect(() => loadSecrets()).toThrow(
      'Failed to load secrets - set ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET in environment or create srv/Tokens file'
    );
    expect(logger.error).toHaveBeenCalledWith(
      'Error loading secrets',
      expect.objectContaining({ error: expect.stringContaining('ENOENT') })
    );
  });

  it('logs and throws when the Tokens file contains invalid JSON', () => {
    jest.spyOn(fs, 'readFileSync').mockReturnValue('this is { not json');
    expect(() => loadSecrets()).toThrow('Failed to load secrets');
    expect(logger.error).toHaveBeenCalledWith(
      'Error loading secrets',
      expect.objectContaining({ error: expect.any(String) })
    );
  });
});
