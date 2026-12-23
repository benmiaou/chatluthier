const { verifyjwt } = require('./authController');
const db = require('../database/db');
const logger = require('../utils/logger');

async function addSoundRequest(req, res) {
  const { category, file, contexts, soundUrl } = req.body;

  if (!category || !file || !contexts) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  try {
    const accessToken = req.cookies.accessToken;
    if (!accessToken) {
      return res.status(400).json({ error: 'Missing ID token' });
    }

    const payload = await verifyjwt(accessToken);
    // Handle both email and pseudo-based authentication
    const email = payload.email || payload.pseudo;

    await db.execute(
      `INSERT INTO sound_requests (category, file, contexts, sound_url, requested_by, status) 
             VALUES (?, ?, ?, ?, ?, ?)`,
      [category, file, JSON.stringify(contexts), soundUrl, email, 'pending']
    );

    logger.info('Sound request added', { category, requestedBy: email });
    res.status(201).json({ message: 'Sound request added successfully' });
  } catch (error) {
    logger.error('Error adding sound request', { error: error.message });
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

async function getRequests(req, res) {
  const accessToken = req.cookies.accessToken;
  if (!accessToken) {
    return res.status(400).json({ error: 'Missing ID token' });
  }

  try {
    const payload = await verifyjwt(accessToken);
    const isAdmin = payload.isAdmin || false;

    if (!isAdmin) {
      logger.warn('Non-admin tried to list sound requests', { path: req.path });
      return res.status(403).json({ error: 'Unauthorized' });
    }

    const requests = await db.query(`SELECT * FROM sound_requests ORDER BY created_at DESC`);
    logger.debug('Sound requests fetched', { count: requests.length });
    res.json(requests);
  } catch (error) {
    logger.error('Error getting sound requests', { error: error.message });
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

async function closeRequest(req, res) {
  const { requestId } = req.body;
  const accessToken = req.cookies.accessToken;
  if (!accessToken || !requestId) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  try {
    const payload = await verifyjwt(accessToken);
    const isAdmin = payload.isAdmin || false;

    if (!isAdmin) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    // Update request status to closed
    await db.execute(`UPDATE sound_requests SET status = 'closed' WHERE id = ?`, [requestId]);

    logger.info('Sound request closed', { requestId });
    res.status(200).json({ message: 'Request closed successfully' });
  } catch (error) {
    logger.error('Error closing sound request', { error: error.message });
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

module.exports = {
  addSoundRequest,
  getRequests,
  closeRequest,
};
