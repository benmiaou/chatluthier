const sqlite3 = require('sqlite3').verbose();
const path = require('node:path');
const config = require('./config');
const logger = require('../utils/logger');

/**
 * Database Utility Class for ChatLuthier
 *
 * This class provides a wrapper around SQLite3 with promise-based operations
 * and connection management for the ChatLuthier application.
 */

class Database {
  db = null;
  config = config.sqlite;

  /**
   * Initialize the database connection
   */
  async initialize() {
    if (this.db) {
      return this.db; // Already initialized
    }

    return new Promise((resolve, reject) => {
      // Open database connection
      this.db = new sqlite3.Database(this.config.filename, (err) => {
        if (err) {
          logger.error('Error opening database connection', {
            error: err.message,
            context: 'database',
          });
          reject(err);
          return;
        }

        logger.info('Database connection established', { context: 'database' });

        // Enable foreign key constraints
        this.db.run('PRAGMA foreign_keys = ON', (err) => {
          if (err) {
            logger.warn('Could not enable foreign keys', {
              error: err.message,
              context: 'database',
            });
          }
          resolve(this.db);
        });
      });
    });
  }

  /**
   * Execute a SQL query with parameters
   */
  async query(sql, params = []) {
    if (!this.db) {
      await this.initialize();
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) {
          const winstonLogger = require('../utils/logger');
          winstonLogger.error('Query error', {
            sql,
            params,
            error: err.message,
            context: 'database',
          });
          reject(err);
          return;
        }
        resolve(rows);
      });
    });
  }

  /**
   * Execute a SQL query that returns a single row
   */
  async queryOne(sql, params = []) {
    const rows = await this.query(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  /**
   * Execute a SQL insert/update/delete operation
   */
  async execute(sql, params = []) {
    if (!this.db) {
      await this.initialize();
    }

    return new Promise((resolve, reject) => {
      this.db.run(sql, params, function (err) {
        if (err) {
          const winstonLogger = require('../utils/logger');
          winstonLogger.error('Execute error', {
            sql,
            params,
            error: err.message,
            context: 'database',
          });
          reject(err);
          return;
        }
        resolve({
          lastID: this.lastID,
          changes: this.changes,
        });
      });
    });
  }

  /**
   * Begin a transaction
   */
  async beginTransaction() {
    return this.execute('BEGIN TRANSACTION');
  }

  /**
   * Commit a transaction
   */
  async commit() {
    return this.execute('COMMIT');
  }

  /**
   * Rollback a transaction
   */
  async rollback() {
    return this.execute('ROLLBACK');
  }

  /**
   * Close the database connection
   */
  async close() {
    if (!this.db) {
      return;
    }

    return new Promise((resolve, reject) => {
      this.db.close((err) => {
        if (err) {
          logger.error('Error closing database connection', { error: err.message });
          reject(err);
          return;
        }
        logger.debug('Database connection closed');
        this.db = null;
        resolve();
      });
    });
  }

  /**
   * Check if the database is initialized (tables exist)
   */
  async isInitialized() {
    try {
      const result = await this.query(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='ambiance_sounds'"
      );
      return result.length > 0;
    } catch (error) {
      logger.error('Error checking if database is initialized', { error: error.message });
      return false;
    }
  }

  /**
   * Initialize the database schema if not already initialized
   */
  async initializeSchema() {
    const isInitialized = await this.isInitialized();

    if (isInitialized) {
      logger.debug('Database schema already initialized');
      await this.runMigrations();
      return;
    }

    logger.info('Initializing database schema...');

    const fs = require('node:fs');
    const schemaPath = path.join(__dirname, 'schema.sql');
    const schema = fs.readFileSync(schemaPath, 'utf8');

    // Use exec instead of execute for multiple statements
    await new Promise((resolve, reject) => {
      this.db.exec(schema, (err) => {
        if (err) {
          logger.error('Error executing schema', { error: err.message });
          reject(err);
          return;
        }
        logger.info('Database schema initialized successfully');
        resolve();
      });
    });
  }

  /**
   * Run incremental migrations for existing databases
   */
  async runMigrations() {
    const migrations = [
      {
        name: 'add_user_sound_overrides_table',
        sql: `
          CREATE TABLE IF NOT EXISTS user_sound_overrides (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT NOT NULL,
            sound_type TEXT NOT NULL,
            sound_id INTEGER NOT NULL,
            is_enabled BOOLEAN,
            contexts TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            UNIQUE(user_id, sound_type, sound_id)
          );
          CREATE INDEX IF NOT EXISTS idx_user_sound_overrides_user ON user_sound_overrides(user_id);
          CREATE INDEX IF NOT EXISTS idx_user_sound_overrides_lookup ON user_sound_overrides(user_id, sound_type);
        `,
      },
      {
        name: 'drop_legacy_user_sound_tables',
        sql: `
          DROP TABLE IF EXISTS user_sound_contexts;
          DROP TABLE IF EXISTS user_sounds;
        `,
      },
    ];

    for (const migration of migrations) {
      try {
        // istanbul ignore else -- migrations[] is a hardcoded local array and every entry
        // matches one of the two names below, so this condition is always true and the
        // implicit else path is unreachable dead code.
        if (
          migration.name === 'add_user_sound_overrides_table' ||
          migration.name === 'drop_legacy_user_sound_tables'
        ) {
          // For table creation, just run it (IF NOT EXISTS is safe)
          await new Promise((resolve, reject) => {
            this.db.exec(migration.sql, (err) => {
              if (err) {
                logger.error(`Migration ${migration.name} error`, { error: err.message });
                reject(err);
              } else {
                logger.info(`Migration ${migration.name} applied`);
                resolve();
              }
            });
          });
        }
      } catch (error) {
        logger.error(`Migration ${migration.name} failed`, { error: error.message });
      }
    }
  }

  /**
   * Get a sound by filename and category
   */
  async getSoundByFilename(filename, categoryId) {
    // Map category ID to the correct table name
    let tableName;
    switch (categoryId) {
      case 1:
        tableName = 'ambiance_sounds';
        break;
      case 2:
        tableName = 'background_sounds';
        break;
      case 3:
        tableName = 'soundboard';
        break;
      default:
        logger.error('Invalid category ID', { categoryId });
        return null;
    }

    const sql = `
            SELECT * 
            FROM ${tableName} 
            WHERE filename = ?
        `;
    return this.queryOne(sql, [filename]);
  }
}

// Singleton instance
const dbInstance = new Database();

module.exports = dbInstance;
