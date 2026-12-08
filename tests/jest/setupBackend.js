/**
 * Jest setup for the backend project — runs before every test file.
 *
 * Provides default test secrets so srv/config/secret.js can load in any
 * environment: CI checks out the repo without .env and without the
 * gitignored srv/Tokens file, which used to make loadSecrets() throw at
 * require time. Real environment variables always win over these defaults.
 */
process.env.ACCESS_TOKEN_SECRET = process.env.ACCESS_TOKEN_SECRET || 'jest-test-access-secret';
process.env.REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET || 'jest-test-refresh-secret';
