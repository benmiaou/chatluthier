/**
 * Coverage tests for srv/database/db.js (target: 100% stmts/branches/funcs/lines)
 *
 * db.js exports a singleton Database instance wrapping sqlite3. The class
 * itself is not exported, so we drive the singleton directly and reset its
 * mutable state (db / config) between tests. Each test points the singleton
 * at a fresh temporary SQLite file so the real srv/database/chatluthier.db
 * is never touched.
 *
 * Error paths that cannot be triggered with a real SQLite connection
 * (PRAGMA failure, close failure, exec failure) are simulated by injecting
 * fake connection objects into `db.db` or by spying on sqlite3.Database.
 */

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

jest.mock('../../../srv/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
  access: jest.fn(),
}));

const logger = require('../../../srv/utils/logger');
const db = require('../../../srv/database/db'); // singleton

let tmpDir;
let tmpDbFile;
let fileCounter = 0;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chatluthier-db-cov100-'));
});

afterAll(() => {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch (e) {
    // ignore cleanup errors
  }
});

beforeEach(async () => {
  jest.clearAllMocks();
  if (db.db) {
    try {
      await db.close();
    } catch (e) {
      // ignore
    }
  }
  db.db = null;
  // Fresh, unique database file per test for full isolation
  fileCounter += 1;
  tmpDbFile = path.join(tmpDir, `test-${fileCounter}.db`);
  db.config = { filename: tmpDbFile, options: {} };
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Database.initialize', () => {
  it('opens a connection on a fresh database and enables foreign keys', async () => {
    const conn = await db.initialize();
    expect(conn).toBe(db.db);
    expect(logger.info).toHaveBeenCalledWith(
      'Database connection established',
      expect.objectContaining({ context: 'database' })
    );
    // PRAGMA ran without error: foreign_keys is ON
    const rows = await db.query('PRAGMA foreign_keys');
    expect(rows[0].foreign_keys).toBe(1);
  });

  it('returns the existing connection when called twice (already initialized)', async () => {
    const first = await db.initialize();
    const second = await db.initialize();
    expect(second).toBe(first);
  });

  it('rejects and logs when the database file cannot be opened (bad path)', async () => {
    db.config = { filename: path.join(tmpDir, 'no-such-dir-xyz', 'db.sqlite'), options: {} };
    await expect(db.initialize()).rejects.toThrow();
    expect(logger.error).toHaveBeenCalledWith(
      'Error opening database connection',
      expect.objectContaining({ context: 'database' })
    );
    expect(db.db).toBeTruthy(); // connection object exists but open failed
    db.db = null; // reset for other tests
  });

  it('still resolves but warns when the PRAGMA statement fails', async () => {
    // Spy on sqlite3.Database (db.js holds the same module object) and return
    // a fake connection whose run() fails on the PRAGMA statement.
    const sqlite3 = require('sqlite3').verbose();
    const spy = jest.spyOn(sqlite3, 'Database').mockImplementation(function (filename, cb) {
      process.nextTick(() => cb(null)); // open succeeds
      return {
        run: (sql, cb2) => process.nextTick(() => cb2(new Error('PRAGMA failed'))),
      };
    });
    const conn = await db.initialize();
    expect(conn).toBe(db.db);
    expect(logger.warn).toHaveBeenCalledWith(
      'Could not enable foreign keys',
      expect.objectContaining({ context: 'database' })
    );
    spy.mockRestore();
    db.db = null;
  });
});

describe('Database.query / queryOne', () => {
  it('auto-initializes the connection when query is called first', async () => {
    expect(db.db).toBeNull();
    const rows = await db.query('SELECT 1 AS one'); // no params -> default-arg branch
    expect(rows).toEqual([{ one: 1 }]);
    expect(db.db).not.toBeNull();
  });

  it('runs queries with parameters', async () => {
    await db.initialize();
    await db.execute('CREATE TABLE IF NOT EXISTS t (id INTEGER, name TEXT)');
    await db.execute('INSERT INTO t (id, name) VALUES (?, ?)', [1, 'foo']);
    const rows = await db.query('SELECT * FROM t WHERE name = ?', ['foo']);
    expect(rows).toEqual([{ id: 1, name: 'foo' }]);
  });

  it('rejects and logs on invalid SQL', async () => {
    await db.initialize();
    await expect(db.query('SELECT * FROM table_that_does_not_exist')).rejects.toThrow();
    expect(logger.error).toHaveBeenCalledWith(
      'Query error',
      expect.objectContaining({ context: 'database' })
    );
  });

  it('queryOne returns the first row when rows exist', async () => {
    await db.initialize();
    await db.execute('CREATE TABLE IF NOT EXISTS t2 (id INTEGER)');
    await db.execute('INSERT INTO t2 (id) VALUES (42)');
    const row = await db.queryOne('SELECT id FROM t2');
    expect(row).toEqual({ id: 42 });
  });

  it('queryOne returns null when no rows (and uses default params)', async () => {
    await db.initialize();
    const row = await db.queryOne('SELECT 1 AS one WHERE 1 = 0'); // no params arg
    expect(row).toBeNull();
  });
});

describe('Database.execute / transactions', () => {
  it('auto-initializes on execute and resolves with lastID/changes', async () => {
    expect(db.db).toBeNull();
    const res = await db.execute('CREATE TABLE t3 (id INTEGER PRIMARY KEY, v TEXT)');
    expect(res).toEqual(expect.objectContaining({ changes: expect.any(Number) }));
    const ins = await db.execute("INSERT INTO t3 (v) VALUES ('a')");
    expect(ins.lastID).toBe(1);
    expect(ins.changes).toBe(1);
  });

  it('rejects and logs on invalid SQL', async () => {
    await db.initialize();
    await expect(db.execute('INSERT INTO nope (x) VALUES (1)')).rejects.toThrow();
    expect(logger.error).toHaveBeenCalledWith(
      'Execute error',
      expect.objectContaining({ context: 'database' })
    );
  });

  it('supports beginTransaction / commit', async () => {
    await db.initialize();
    await db.execute('CREATE TABLE IF NOT EXISTS tx (id INTEGER)');
    await db.beginTransaction();
    await db.execute('INSERT INTO tx (id) VALUES (1)');
    await db.commit();
    const rows = await db.query('SELECT id FROM tx');
    expect(rows).toEqual([{ id: 1 }]);
  });

  it('supports beginTransaction / rollback', async () => {
    await db.initialize();
    await db.execute('CREATE TABLE IF NOT EXISTS tx2 (id INTEGER)');
    await db.beginTransaction();
    await db.execute('INSERT INTO tx2 (id) VALUES (1)');
    await db.rollback();
    const rows = await db.query('SELECT id FROM tx2');
    expect(rows).toEqual([]);
  });
});

describe('Database.close', () => {
  it('is a no-op when the connection was never opened', async () => {
    db.db = null;
    await expect(db.close()).resolves.toBeUndefined();
  });

  it('closes the connection, logs at debug level and clears the reference', async () => {
    await db.initialize();
    await db.close();
    expect(db.db).toBeNull();
    expect(logger.debug).toHaveBeenCalledWith('Database connection closed');
  });

  it('rejects and logs when the underlying close fails', async () => {
    db.db = { close: (cb) => process.nextTick(() => cb(new Error('close failed'))) };
    await expect(db.close()).rejects.toThrow('close failed');
    expect(logger.error).toHaveBeenCalledWith(
      'Error closing database connection',
      expect.objectContaining({ error: 'close failed' })
    );
    db.db = null;
  });
});

describe('Database.isInitialized', () => {
  it('returns false on an empty database file', async () => {
    await db.initialize();
    expect(await db.isInitialized()).toBe(false);
  });

  it('returns true once the schema has been created', async () => {
    await db.initialize();
    await db.initializeSchema();
    expect(await db.isInitialized()).toBe(true);
  });

  it('returns false and logs when the check query fails', async () => {
    db.db = { all: (sql, params, cb) => process.nextTick(() => cb(new Error('all failed'))) };
    expect(await db.isInitialized()).toBe(false);
    expect(logger.error).toHaveBeenCalledWith(
      'Error checking if database is initialized',
      expect.objectContaining({ error: 'all failed' })
    );
    db.db = null;
  });
});

describe('Database.initializeSchema / runMigrations', () => {
  it('creates the schema from schema.sql on an empty database', async () => {
    await db.initialize();
    await db.initializeSchema();
    expect(logger.info).toHaveBeenCalledWith('Initializing database schema...');
    expect(logger.info).toHaveBeenCalledWith('Database schema initialized successfully');
    // ambiance_sounds exists now
    expect(await db.isInitialized()).toBe(true);
  });

  it('skips schema creation and runs migrations when already initialized', async () => {
    await db.initialize();
    await db.initializeSchema(); // first call creates schema
    jest.clearAllMocks();
    await db.initializeSchema(); // second call -> migrations only
    expect(logger.debug).toHaveBeenCalledWith('Database schema already initialized');
    expect(logger.info).toHaveBeenCalledWith('Migration add_user_sound_overrides_table applied');
    expect(logger.info).toHaveBeenCalledWith('Migration drop_legacy_user_sound_tables applied');
  });

  it('rejects and logs when executing schema.sql fails', async () => {
    await db.initialize();
    // isInitialized -> false (empty db), then exec fails
    db.db = {
      all: (sql, params, cb) => process.nextTick(() => cb(null, [])),
      exec: (sql, cb) => process.nextTick(() => cb(new Error('exec failed'))),
    };
    await expect(db.initializeSchema()).rejects.toThrow('exec failed');
    expect(logger.error).toHaveBeenCalledWith(
      'Error executing schema',
      expect.objectContaining({ error: 'exec failed' })
    );
    db.db = null;
  });

  it('logs but does not throw when a migration fails', async () => {
    await db.initialize();
    db.db = {
      exec: (sql, cb) => process.nextTick(() => cb(new Error('migration exec failed'))),
    };
    await expect(db.runMigrations()).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      'Migration add_user_sound_overrides_table failed',
      expect.objectContaining({ error: 'migration exec failed' })
    );
    expect(logger.error).toHaveBeenCalledWith(
      'Migration drop_legacy_user_sound_tables failed',
      expect.objectContaining({ error: 'migration exec failed' })
    );
    db.db = null;
  });
});

describe('Database.getSoundByFilename', () => {
  beforeEach(async () => {
    await db.initialize();
    await db.initializeSchema();
    await db.execute(
      "INSERT OR IGNORE INTO ambiance_sounds (filename, display_name) VALUES ('amb.mp3', 'Amb')"
    );
    await db.execute(
      "INSERT OR IGNORE INTO background_sounds (filename, display_name) VALUES ('bg.mp3', 'Bg')"
    );
    await db.execute(
      "INSERT OR IGNORE INTO soundboard (filename, display_name) VALUES ('sb.mp3', 'Sb')"
    );
  });

  it('finds a sound in ambiance_sounds (category 1)', async () => {
    const row = await db.getSoundByFilename('amb.mp3', 1);
    expect(row).toEqual(expect.objectContaining({ filename: 'amb.mp3' }));
  });

  it('finds a sound in background_sounds (category 2)', async () => {
    const row = await db.getSoundByFilename('bg.mp3', 2);
    expect(row).toEqual(expect.objectContaining({ filename: 'bg.mp3' }));
  });

  it('finds a sound in soundboard (category 3)', async () => {
    const row = await db.getSoundByFilename('sb.mp3', 3);
    expect(row).toEqual(expect.objectContaining({ filename: 'sb.mp3' }));
  });

  it('returns null when the filename does not exist in the table', async () => {
    expect(await db.getSoundByFilename('missing.mp3', 1)).toBeNull();
  });

  it('logs an error and returns null for an invalid category id (default case)', async () => {
    expect(await db.getSoundByFilename('amb.mp3', 99)).toBeNull();
    expect(logger.error).toHaveBeenCalledWith('Invalid category ID', { categoryId: 99 });
  });
});
