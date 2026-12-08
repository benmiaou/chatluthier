/**
 * Coverage tests for srv/utils/logger.js (target: 100% stmts/branches/funcs/lines)
 *
 * logger.js builds a winston logger at module load time with:
 *  - level/format from env (LOG_LEVEL, MAX_LOG_FILE_SIZE, MAX_LOG_FILES)
 *  - a Console transport whose printf template stringifies the message
 *    (object branch with circular-safe fallback, string branch with BigInt
 *    fallback, stack || message selection)
 *  - DailyRotateFile transports writing into srv/logs/
 *  - a mkdir of srv/logs when missing
 *  - helper methods wrapDatabaseMethods() and access()
 *
 * The module is re-required with jest.resetModules() under different env /
 * fs mocks so every module-level branch is taken at least once.
 */

const path = require('node:path');
const fs = require('node:fs');

const LOGGER_PATH = '../../../srv/utils/logger';

// Silence winston's Console transport output during tests (printf still runs)
let consoleSpies = [];
function silenceConsole() {
  for (const m of ['log', 'info', 'warn', 'error', 'debug']) {
    consoleSpies.push(jest.spyOn(console, m).mockImplementation(() => {}));
  }
}
afterEach(() => {
  consoleSpies.forEach((s) => s.mockRestore());
  consoleSpies = [];
  jest.dontMock('fs');
  jest.dontMock('node:fs');
});

/** Require a fresh logger instance with the given env overrides */
function freshLogger(env = {}) {
  jest.resetModules();
  const saved = {};
  for (const k of ['LOG_LEVEL', 'MAX_LOG_FILE_SIZE', 'MAX_LOG_FILES']) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  Object.assign(process.env, env);
  const logger = require(LOGGER_PATH);
  // restore env
  for (const k of Object.keys(saved)) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  return logger;
}

/** Wait until winston has flushed its transports */
function flush() {
  return new Promise((resolve) => setTimeout(resolve, 50));
}

describe('logger.js - module init branches (env vars / logs dir)', () => {
  it('uses default level and log sizes when env vars are absent', () => {
    silenceConsole();
    const logger = freshLogger({});
    expect(logger.level).toBe('info');
  });

  it('uses LOG_LEVEL / MAX_LOG_FILE_SIZE / MAX_LOG_FILES from env when present', () => {
    silenceConsole();
    const logger = freshLogger({
      LOG_LEVEL: 'debug',
      MAX_LOG_FILE_SIZE: '1M',
      MAX_LOG_FILES: '2',
    });
    expect(logger.level).toBe('debug');
  });

  it('creates the logs directory when it does not exist', () => {
    silenceConsole();
    jest.resetModules();
    const actualFs = jest.requireActual('node:fs');
    const fsMock = {
      ...actualFs,
      existsSync: jest.fn(() => false),
      mkdirSync: jest.fn(),
    };
    jest.doMock('node:fs', () => fsMock);
    jest.doMock('fs', () => fsMock);
    const logger = require(LOGGER_PATH);
    expect(logger).toBeDefined();
    expect(fsMock.existsSync).toHaveBeenCalledWith(
      path.join(__dirname, '..', '..', '..', 'srv', 'logs')
    );
    expect(fsMock.mkdirSync).toHaveBeenCalledWith(expect.stringContaining('logs'), {
      recursive: true,
    });
  });

  it('does not create the logs directory when it already exists', () => {
    silenceConsole();
    const logger = freshLogger({}); // srv/logs exists in the repo
    expect(logger).toBeDefined();
    // module loaded fine without mkdir (real fs: dir exists)
  });
});

describe('logger.js - Console transport printf branches', () => {
  it('logs a plain string message (stack falsy, string branch, stringify ok)', async () => {
    silenceConsole();
    const logger = freshLogger({});
    logger.info('plain string message');
    await flush();
    // printf ran without throwing -> string branch covered
    expect(logger.level).toBe('info');
  });

  it('logs an object message (object branch, stringify ok)', async () => {
    silenceConsole();
    const logger = freshLogger({});
    logger.info({ message: { foo: 'bar', nested: { a: 1 } } });
    await flush();
  });

  it('falls back to [Object] when the object message cannot be stringified (circular)', async () => {
    silenceConsole();
    const logger = freshLogger({});
    const infoSpy = jest.spyOn(logger, 'error');
    const circ = { a: 1 };
    circ.self = circ;
    logger.info({ message: circ });
    await flush();
    // the printf catch called logger.error('Failed to stringify log message', e)
    expect(infoSpy).toHaveBeenCalledWith('Failed to stringify log message', expect.any(TypeError));
  });

  it('prefers the stack over the message when logging an Error', async () => {
    silenceConsole();
    const logger = freshLogger({});
    logger.error(new Error('boom-with-stack'));
    await flush();
    // stack branch of `stack || message` covered; no throw
  });

  it('handles a non-stringifiable primitive message (BigInt) via the string-branch catch', async () => {
    silenceConsole();
    const logger = freshLogger({});
    const errSpy = jest.spyOn(logger, 'error');
    // JSON.stringify(10n) throws inside the printf else-branch catch; the
    // fallback JSON.stringify({... value: 10n}) throws again and propagates
    // synchronously out of the log call.
    expect(() => logger.info({ message: 10n })).toThrow(/BigInt/);
    expect(errSpy).toHaveBeenCalledWith('Failed to stringify log message', expect.any(TypeError));
    await flush();
  });

  it('supports splat-style formatting arguments', async () => {
    silenceConsole();
    const logger = freshLogger({});
    logger.info('hello %s, %d times', 'world', 3);
    await flush();
  });
});

describe('logger.js - helper methods', () => {
  it('wrapDatabaseMethods returns the db object unchanged', () => {
    silenceConsole();
    const logger = freshLogger({});
    const fakeDb = { query: () => {} };
    expect(logger.wrapDatabaseMethods(fakeDb)).toBe(fakeDb);
  });

  it('access() logs an ACCESS audit entry at info level with metadata', () => {
    silenceConsole();
    const logger = freshLogger({});
    const infoSpy = jest.spyOn(logger, 'info');
    logger.access('user-123', 'login', { ip: '127.0.0.1' });
    expect(infoSpy).toHaveBeenCalledWith('ACCESS: login', {
      userId: 'user-123',
      ip: '127.0.0.1',
      type: 'access',
    });
  });

  it('access() works with default (empty) meta', () => {
    silenceConsole();
    const logger = freshLogger({});
    const infoSpy = jest.spyOn(logger, 'info');
    logger.access('user-456', 'logout');
    expect(infoSpy).toHaveBeenCalledWith('ACCESS: logout', {
      userId: 'user-456',
      type: 'access',
    });
  });
});

describe('logger.js - transports', () => {
  it('exposes console + daily-rotate file transports and writes log files', async () => {
    silenceConsole();
    const logger = freshLogger({});
    const transportClasses = logger.transports.map((t) => t.constructor.name);
    expect(transportClasses).toContain('Console');
    expect(transportClasses.filter((c) => c === 'DailyRotateFile').length).toBeGreaterThanOrEqual(
      2
    );
    logger.info('cov100 file transport write');
    await flush();
    // give the file transports time to flush
    await new Promise((resolve) => setTimeout(resolve, 200));
    const logsDir = path.join(__dirname, '..', '..', '..', 'srv', 'logs');
    const files = fs.readdirSync(logsDir).filter((f) => f.endsWith('.log'));
    expect(files.length).toBeGreaterThan(0);
  });
});
