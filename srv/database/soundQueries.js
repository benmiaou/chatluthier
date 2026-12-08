/**
 * Data-access layer for sounds: base listings with a short-TTL in-memory cache,
 * JSON context parsing, and per-user overrides.
 */

const db = require('./db');
const config = require('./config');
const logger = require('../utils/logger');

// ─── In-memory cache for base sound listings (short TTL) ──────────────────────
// Only the server-default rows are cached; per-user overrides are applied on top
// afterwards and the mapping creates new objects, so cached rows are never mutated.
const baseSoundsCache = new Map(); // tableName -> { rows, expiresAt }
const BASE_SOUNDS_CACHE_TTL_MS = 30_000;

async function getBaseSounds(tableName) {
  const cached = baseSoundsCache.get(tableName);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.rows;
  }
  const rows = await db.query(`SELECT * FROM ${tableName} ORDER BY display_name`);
  baseSoundsCache.set(tableName, { rows, expiresAt: Date.now() + BASE_SOUNDS_CACHE_TTL_MS });
  return rows;
}

function invalidateBaseSoundsCache(tableName) {
  if (tableName) {
    baseSoundsCache.delete(tableName);
  } else {
    baseSoundsCache.clear();
  }
}

async function getData(userId, filename) {
  const categoryId = config.soundCategories[filename];
  if (!categoryId) {
    logger.error('Invalid sound category:', filename);
    return [];
  }

  // Map category ID to the correct table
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
      logger.error('Invalid category ID:', categoryId);
      return [];
  }

  // Get all sounds for this category (including disabled) so edit modals can show and re-enable them
  const sounds = await getBaseSounds(tableName);

  // If no userId, return server defaults
  if (!userId) {
    return await addContextsToSounds(sounds);
  }

  // Get user-specific overrides
  return await getUserSoundsWithOverrides(userId, sounds, categoryId);
}

async function addContextsToSounds(sounds) {
  // Contexts are now stored as JSON in the sound table, not in separate table
  return sounds.map((sound) => {
    let contexts = [];

    try {
      // Parse the JSON contexts from the database
      if (sound.contexts) {
        contexts = JSON.parse(sound.contexts);
      }
    } catch (e) {
      logger.error(`Error parsing contexts for ${sound.filename}:`, e.message);
    }

    return {
      filename: sound.filename,
      display_name: sound.display_name,
      imageFile: sound.image_file, // Convert image_file to imageFile
      contexts,
      credit: sound.credit,
      isEnabled: Boolean(sound.is_enabled), // Convert 1/0 to true/false
    };
  });
}

async function getUserSoundsWithOverrides(userId, serverSounds, categoryId) {
  let soundTypeStr;
  switch (categoryId) {
    case 1:
      soundTypeStr = 'ambiance';
      break;
    case 2:
      soundTypeStr = 'background';
      break;
    case 3:
      soundTypeStr = 'soundboard';
      break;
    /* istanbul ignore next -- unreachable: getData() is the only caller and only forwards categoryId 1..3 to this private helper */
    default:
      return [];
  }

  // Fetch all user overrides for this category in one query
  const overrideRows = await db.query(
    'SELECT sound_id, is_enabled, contexts FROM user_sound_overrides WHERE user_id = ? AND sound_type = ?',
    [userId, soundTypeStr]
  );
  const overrideMap = {};
  for (const row of overrideRows) {
    overrideMap[row.sound_id] = row;
  }

  return serverSounds.map((sound) => {
    const override = overrideMap[sound.id];
    let contexts;
    if (override && override.contexts !== null && override.contexts !== undefined) {
      try {
        contexts = JSON.parse(override.contexts);
      } catch (_) {
        contexts = [];
      }
    } else {
      try {
        contexts = sound.contexts ? JSON.parse(sound.contexts) : [];
      } catch (_) {
        contexts = [];
      }
    }
    return {
      filename: sound.filename,
      display_name: sound.display_name,
      imageFile: sound.image_file,
      contexts,
      credit: sound.credit,
      isEnabled:
        override && override.is_enabled !== null
          ? Boolean(override.is_enabled)
          : Boolean(sound.is_enabled),
    };
  });
}

module.exports = {
  BASE_SOUNDS_CACHE_TTL_MS,
  getBaseSounds,
  invalidateBaseSoundsCache,
  getData,
};
