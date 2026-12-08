/**
 * Pure helpers for the sound controller: upload file-name sanitization
 * (path traversal + extension whitelist), path-containment guard, and
 * category/table mapping + INSERT query building.
 */

const path = require('node:path');
const config = require('../database/config');

const ALLOWED_AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.wma']);
const ALLOWED_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const SAFE_FILENAME_RE = /^[A-Za-z0-9._-]+$/;

/**
 * Sanitize an uploaded file name so it can never escape the target directory
 * (path traversal) and only carries an allowed extension.
 * Returns null when the name is unsafe.
 */
function sanitizeUploadedFileName(originalname, allowedExtensions) {
  if (!originalname || typeof originalname !== 'string') return null;
  // Reject any name containing a path separator — kills ../../ traversal outright
  if (/[\\/]/.test(originalname)) return null;
  const base = path.basename(originalname);
  if (!base || base === '.' || base === '..' || base.includes('..')) return null;
  if (base.length > 120) return null;
  if (!SAFE_FILENAME_RE.test(base)) return null;
  const ext = path.extname(base).toLowerCase();
  if (!allowedExtensions.has(ext)) return null;
  return base;
}

function isPathInsideDir(filePath, dir) {
  const resolved = path.resolve(filePath);
  const resolvedDir = path.resolve(dir);
  return resolved === resolvedDir || resolved.startsWith(resolvedDir + path.sep);
}

function getCategoryIdAndTableName(soundsType) {
  const categoryId = config.soundCategories[soundsType];
  if (!categoryId) {
    return { categoryId: null, tableName: null };
  }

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
      return { categoryId: null, tableName: null };
  }

  return { categoryId, tableName };
}

function buildInsertQuery(tableName, sound) {
  const contexts = sound.contexts || [];
  const contextsJSON = JSON.stringify(contexts);
  const isEnabled = sound.isEnabled === undefined ? true : sound.isEnabled;

  if (tableName === 'ambiance_sounds' || tableName === 'background_sounds') {
    const query = `
      INSERT INTO ${tableName} 
      (filename, display_name, image_file, credit, contexts, is_enabled) 
      VALUES (?, ?, ?, ?, ?, ?)
    `;
    const params = [
      sound.filename,
      sound.display_name,
      sound.imageFile || null,
      sound.credit || '',
      contextsJSON,
      isEnabled,
    ];
    return { query, params };
  }

  const query = `
    INSERT INTO ${tableName} 
    (filename, display_name, credit, contexts, is_enabled) 
    VALUES (?, ?, ?, ?, ?)
  `;
  const params = [sound.filename, sound.display_name, sound.credit || '', contextsJSON, isEnabled];
  return { query, params };
}

module.exports = {
  ALLOWED_AUDIO_EXTENSIONS,
  ALLOWED_IMAGE_EXTENSIONS,
  SAFE_FILENAME_RE,
  sanitizeUploadedFileName,
  isPathInsideDir,
  getCategoryIdAndTableName,
  buildInsertQuery,
};
