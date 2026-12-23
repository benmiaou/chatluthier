const express = require('express');
const router = express.Router();
const {
  getData,
  updateMainPlaylist,
  updateUserSound,
  savePreset,
  loadPresets,
  deletePreset,
  getSoundOrderV2,
  saveSoundOrderV2,
  addSound,
  deleteSound,
  updateUserSoundsBatch,
  getAllContexts,
  verifyUserAccess,
} = require('../controllers/soundController.sql');
const multer = require('multer');
const logger = require('../utils/logger');

// Configure multer with a file size limit
const upload = multer({
  dest: 'uploads/',
  limits: { fileSize: 100 * 1024 * 1024 }, // Set limit to 50 MB
});

// Resolve the optional userId from the query string only (never from a spoofable
// header/body). When a userId is provided, the caller must be authenticated as
// that user (or admin) — otherwise only the public base data is served.
async function resolveUserId(req, res) {
  const raw = req.query.userId;
  const userId = raw ? String(raw) : null;
  if (!userId) return { userId: null };
  const access = await verifyUserAccess(req, userId);
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
    return { error: true };
  }
  return { userId };
}

router.get('/backgroundMusic', async (req, res) => {
  try {
    const { userId, error } = await resolveUserId(req, res);
    if (error) return;
    const backgroundMusicData = await getData(userId, 'backgroundMusic');
    res.json(backgroundMusicData);
  } catch (err) {
    logger.error('Error getting background music', { error: err.message });
    res.status(500).json({ error: 'Failed to get background music data' });
  }
});

router.get('/ambianceSounds', async (req, res) => {
  try {
    const { userId, error } = await resolveUserId(req, res);
    if (error) return;
    const ambianceSoundsData = await getData(userId, 'ambianceSounds');
    res.json(ambianceSoundsData);
  } catch (err) {
    logger.error('Error getting ambiance sounds', { error: err.message });
    res.status(500).json({ error: 'Failed to get ambiance sounds data' });
  }
});

router.get('/soundboard', async (req, res) => {
  try {
    const { userId, error } = await resolveUserId(req, res);
    if (error) return;
    const soundboardData = await getData(userId, 'soundboard');
    res.json(soundboardData);
  } catch (err) {
    logger.error('Error getting soundboard data', { error: err.message });
    res.status(500).json({ error: 'Failed to get soundboard data' });
  }
});

router.post('/save-preset', savePreset);
router.get('/load-presets', loadPresets);
router.post('/delete-preset', deletePreset);
router.get('/get-sound-order', getSoundOrderV2);
router.post('/save-sound-order', saveSoundOrderV2);
router.post('/delete-sound', deleteSound);
router.post(
  '/update-main-playlist',
  upload.fields([{ name: 'imageFiles', maxCount: 10 }]),
  updateMainPlaylist
);
router.post('/update-user-sound', updateUserSound);
router.post('/update-user-sounds-batch', updateUserSoundsBatch);
router.post('/add-sound', upload.fields([{ name: 'file' }, { name: 'imageFile' }]), addSound); // Add the addSound route
router.get('/contexts', getAllContexts);

module.exports = router;
