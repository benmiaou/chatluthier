const jwt = require('jsonwebtoken');
const { accessTokenSecret, refreshTokenSecret } = require('../config/secret')();
const logger = require('../utils/logger');

// Database and filesystem imports for pseudo/password authentication
const db = require('../database/db');
const path = require('node:path');
const fs = require('node:fs');

async function verifyjwt(accessToken) {
  return jwt.verify(accessToken, accessTokenSecret);
}

// Cookie attributes must reflect the ACTUAL request protocol, not NODE_ENV or
// the hostname: the app is deployed via pm2 over plain HTTP, where `Secure`
// cookies are silently dropped by browsers (every authenticated call then
// fails with 401 "Authentication required.") and SameSite=None without Secure
// is rejected outright. Same-origin deployments (express serves dist/ in prod,
// vite proxies /api in dev) work with SameSite=Lax over HTTP.
function cookieAttrs(req) {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const isSecure =
    req.secure === true ||
    (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https');
  return {
    httpOnly: true,
    secure: isSecure,
    sameSite: isSecure ? 'none' : 'lax',
    path: '/',
  };
}

function refreshToken(req, res) {
  // Check for refresh token in cookies first, then in request body
  let refreshToken = req.cookies.refreshToken;

  // If no token in cookies, try request body
  if (!refreshToken && req.body.refreshToken) {
    refreshToken = req.body.refreshToken;
  }

  if (!refreshToken) {
    return res.status(401).json({ error: 'No refresh token provided.' });
  }
  try {
    const payload = jwt.verify(refreshToken, refreshTokenSecret);
    // Use pseudo if available, otherwise fall back to email for backward compatibility
    const userIdentifier = payload.pseudo || payload.email || payload.userId;
    const isAdmin = payload.isAdmin || false;

    // Log successful token refresh
    logger.access(payload.userId, 'TOKEN_REFRESH', {
      userId: payload.userId,
      pseudo: userIdentifier,
      isAdmin: isAdmin,
    });

    const accessToken = jwt.sign(
      { userId: payload.userId, pseudo: userIdentifier, isAdmin },
      accessTokenSecret,
      { expiresIn: '1h' }
    );
    const newRefreshToken = jwt.sign(
      { userId: payload.userId, pseudo: userIdentifier, isAdmin },
      refreshTokenSecret,
      { expiresIn: '7d' }
    );

    res.cookie('accessToken', accessToken, {
      ...cookieAttrs(req),
      maxAge: 24 * 60 * 60 * 1000, // 24 hours in milliseconds
    });
    res.cookie('refreshToken', newRefreshToken, {
      ...cookieAttrs(req),
      maxAge: 365 * 24 * 60 * 60 * 1000, // 365 days in milliseconds
    });
    return res.json({ accessToken });
  } catch (error) {
    logger.error('Refresh token verification failed', { error: error.message });
    return res.status(401).json({ error: 'Refresh token verification failed.' });
  }
}

function checkSession(req, res) {
  // Check for access token in cookies first, then in Authorization header
  let accessToken = req.cookies.accessToken;
  const authHeader = req.headers['authorization'];

  // If no token in cookies, try Authorization header
  if (!accessToken && authHeader && authHeader.startsWith('Bearer ')) {
    accessToken = authHeader.substring(7); // Remove 'Bearer ' prefix
  }

  if (!accessToken) {
    return res.status(401).json({ isSignedIn: false });
  }
  try {
    const payload = jwt.verify(accessToken, accessTokenSecret);
    logger.access(payload.userId, 'SESSION_CHECK', {
      userId: payload.userId,
      pseudo: payload.pseudo,
      isAdmin: payload.isAdmin || false,
    });
    return res.json({
      isSignedIn: true,
      userId: payload.userId,
      email: payload.email,
      pseudo: payload.pseudo,
      isAdmin: payload.isAdmin || false,
    });
  } catch (error) {
    logger.error('Session verification failed', { error: error.message });
    // If token is expired, check if we have a refresh token and suggest refresh
    const refreshToken = req.cookies.refreshToken;
    if (error.name === 'TokenExpiredError' && refreshToken) {
      logger.info('Access token expired, refresh token available - client should refresh');
      return res.status(401).json({
        isSignedIn: false,
        error: 'token_expired',
        message: 'Access token expired, please refresh',
      });
    }
    return res.status(401).json({ isSignedIn: false });
  }
}

function logout(req, res) {
  let userId = 'unknown';
  try {
    if (req.cookies.accessToken) {
      userId = jwt.verify(req.cookies.accessToken, accessTokenSecret).userId || 'unknown';
    }
  } catch {
    // Invalid/expired token — cookies are cleared anyway
  }
  logger.access(userId, 'LOGOUT');
  // Must match the attributes used when setting the cookies, otherwise some
  // browsers refuse to clear them (secure mismatch).
  res.clearCookie('accessToken', cookieAttrs(req));
  res.clearCookie('refreshToken', cookieAttrs(req));
  return res.json({ message: 'Logged out successfully' });
}

// Pseudo/Password Authentication
const bcrypt = require('bcrypt');

// ─── Input validation (anti-bot hardening) ──────────────────────────────────────
// Server-side rules mirrored by the frontend form. Bots get a 400 with a clear
// message; the honeypot field below silently swallows the rest.

const PSEUDO_PATTERN = /^[A-Za-z0-9_-]{3,20}$/;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 72; // bcrypt silently truncates beyond 72 bytes
const SECRET_QUESTION_MIN = 3;
const SECRET_QUESTION_MAX = 200;
const SECRET_ANSWER_MIN = 2;
const SECRET_ANSWER_MAX = 200;

function validatePseudo(pseudo) {
  return typeof pseudo === 'string' && PSEUDO_PATTERN.test(pseudo.trim());
}

function validatePassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= PASSWORD_MIN_LENGTH &&
    password.length <= PASSWORD_MAX_LENGTH
  );
}

function validateSecretQuestion(question) {
  return (
    typeof question === 'string' &&
    question.trim().length >= SECRET_QUESTION_MIN &&
    question.length <= SECRET_QUESTION_MAX
  );
}

function validateSecretAnswer(answer) {
  return (
    typeof answer === 'string' &&
    answer.trim().length >= SECRET_ANSWER_MIN &&
    answer.length <= SECRET_ANSWER_MAX
  );
}

async function registerWithPseudo(req, res) {
  try {
    const { pseudo, password, secretQuestion, secretAnswer } = req.body;

    // Validate input
    if (!pseudo || !password || !secretQuestion || !secretAnswer) {
      return res
        .status(400)
        .json({ error: 'Pseudo, password, secret question, and secret answer are required' });
    }

    // Honeypot: the register form carries a hidden "email" field that real users
    // never fill. If it is set, pretend the account was created but write nothing —
    // bots get a convincing 201 and move on.
    if (req.body.email) {
      logger.warn('Registration bot detected (honeypot filled)', {
        ip: req.ip,
        pseudo: String(pseudo).slice(0, 50),
      });
      return res.status(201).json({
        success: true,
        userId: `user_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
        pseudo,
        message: 'Account created successfully',
      });
    }

    // Format/length validation (see constants above)
    if (!validatePseudo(pseudo)) {
      return res
        .status(400)
        .json({ error: 'Pseudo must be 3-20 characters (letters, numbers, _ or -)' });
    }
    if (!validatePassword(password)) {
      return res.status(400).json({
        error: `Password must be ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters`,
      });
    }
    if (!validateSecretQuestion(secretQuestion)) {
      return res.status(400).json({
        error: `Secret question must be ${SECRET_QUESTION_MIN}-${SECRET_QUESTION_MAX} characters`,
      });
    }
    if (!validateSecretAnswer(secretAnswer)) {
      return res.status(400).json({
        error: `Secret answer must be ${SECRET_ANSWER_MIN}-${SECRET_ANSWER_MAX} characters`,
      });
    }

    // Check if pseudo already exists (case-insensitive)
    const existingUser = await db.queryOne('SELECT id FROM users WHERE LOWER(pseudo) = LOWER(?)', [
      pseudo,
    ]);
    if (existingUser) {
      return res.status(409).json({ error: 'Pseudo already taken' });
    }

    // Hash password
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);
    const secretAnswerHash = await bcrypt.hash(secretAnswer, saltRounds);

    // Generate a user ID
    const userId = `user_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    // Insert user with secret question and answer
    await db.execute(
      'INSERT INTO users (id, pseudo, password_hash, secret_question, secret_answer_hash, is_admin) VALUES (?, ?, ?, ?, ?, ?)',
      [userId, pseudo, passwordHash, secretQuestion, secretAnswerHash, false]
    );

    // Create user directory
    const userDir = path.join(__dirname, '..', 'user_data', userId);
    if (!fs.existsSync(userDir)) {
      fs.mkdirSync(userDir, { recursive: true });
    }

    // Create initial preset file
    fs.writeFileSync(path.join(userDir, 'presets.json'), JSON.stringify({}, null, 2));

    return res.status(201).json({
      success: true,
      userId,
      pseudo,
      message: 'Account created successfully',
    });
  } catch (error) {
    // Pseudo uniqueness is also enforced by a UNIQUE constraint — a race between
    // the check above and the INSERT surfaces here and must be a 409, not a 500
    if (error.message && error.message.includes('UNIQUE')) {
      return res.status(409).json({ error: 'Pseudo already taken' });
    }
    logger.error('Registration error', { error: error.message });
    return res.status(500).json({ error: 'Registration failed' });
  }
}

async function requestPasswordReset(req, res) {
  try {
    const { pseudo, secretAnswer, newPassword } = req.body;

    // Validate input
    if (!pseudo || !secretAnswer || !newPassword) {
      return res
        .status(400)
        .json({ error: 'Pseudo, secret answer, and new password are required' });
    }
    if (!validatePseudo(pseudo)) {
      return res
        .status(400)
        .json({ error: 'Pseudo must be 3-20 characters (letters, numbers, _ or -)' });
    }
    if (!validateSecretAnswer(secretAnswer)) {
      return res.status(400).json({
        error: `Secret answer must be ${SECRET_ANSWER_MIN}-${SECRET_ANSWER_MAX} characters`,
      });
    }
    if (!validatePassword(newPassword)) {
      return res.status(400).json({
        error: `New password must be ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters`,
      });
    }

    // Find user with secret question (case-insensitive)
    const user = await db.queryOne(
      'SELECT id, password_hash, secret_question, secret_answer_hash FROM users WHERE LOWER(pseudo) = LOWER(?)',
      [pseudo]
    );
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Verify secret answer
    const secretAnswerMatch = await bcrypt.compare(secretAnswer, user.secret_answer_hash);
    if (!secretAnswerMatch) {
      return res.status(401).json({ error: 'Invalid secret answer' });
    }

    // Hash new password
    const newPasswordHash = await bcrypt.hash(newPassword, 10);

    // Update password
    await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [newPasswordHash, user.id]);

    return res.json({ success: true, message: 'Password reset successfully' });
  } catch (error) {
    logger.error('Password reset error', { error: error.message });
    return res.status(500).json({ error: 'Password reset failed' });
  }
}

async function getSecretQuestion(req, res) {
  try {
    const { pseudo } = req.body;

    // Validate input
    if (!pseudo) {
      return res.status(400).json({ error: 'Pseudo is required' });
    }

    // Find user (case-insensitive)
    const user = await db.queryOne(
      'SELECT secret_question FROM users WHERE LOWER(pseudo) = LOWER(?)',
      [pseudo]
    );
    if (!user?.secret_question) {
      return res.status(404).json({ error: 'User not found or no secret question set' });
    }

    return res.json({ success: true, secretQuestion: user.secret_question });
  } catch (error) {
    logger.error('Get secret question error', { error: error.message });
    return res.status(500).json({ error: 'Failed to retrieve secret question' });
  }
}

async function checkPseudoAvailable(req, res) {
  try {
    const { pseudo } = req.body;

    // Validate input
    if (!pseudo || pseudo.trim() === '') {
      return res.status(400).json({ error: 'Pseudo is required' });
    }

    // Check if pseudo already exists (case-insensitive)
    const existingUser = await db.queryOne('SELECT id FROM users WHERE LOWER(pseudo) = LOWER(?)', [
      pseudo,
    ]);

    return res.json({ available: !existingUser });
  } catch (error) {
    logger.error('Check pseudo availability error', { error: error.message });
    return res.status(500).json({ error: 'Failed to check pseudo availability' });
  }
}

async function loginWithPseudo(req, res) {
  try {
    const { pseudo, password, rememberMe = false } = req.body;

    // Find user (case-insensitive)
    const user = await db.queryOne(
      'SELECT id, pseudo, password_hash, is_admin FROM users WHERE LOWER(pseudo) = LOWER(?)',
      [pseudo]
    );
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Verify password
    const passwordMatch = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Generate JWT token
    const accessToken = jwt.sign(
      { userId: user.id, pseudo: user.pseudo, isAdmin: user.is_admin },
      accessTokenSecret,
      { expiresIn: '1h' }
    );
    const refreshToken = jwt.sign(
      { userId: user.id, pseudo: user.pseudo, isAdmin: user.is_admin },
      refreshTokenSecret,
      { expiresIn: rememberMe ? '365d' : '7d' }
    );

    logger.access(user.id, 'LOGIN', {
      pseudo: user.pseudo,
      isAdmin: Boolean(user.is_admin),
      rememberMe,
    });

    res.cookie('accessToken', accessToken, {
      ...cookieAttrs(req),
      maxAge: 24 * 60 * 60 * 1000, // 24 hours in milliseconds
    });
    res.cookie('refreshToken', refreshToken, {
      ...cookieAttrs(req),
      maxAge: rememberMe ? 365 * 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000, // 365 days or 7 days in milliseconds
    });

    return res.json({ userId: user.id, pseudo: user.pseudo, isAdmin: user.is_admin });
  } catch (error) {
    logger.error('Login error', { error: error.message });
    return res.status(500).json({ error: 'Login failed' });
  }
}

async function changePassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required' });
    }
    if (!validatePassword(newPassword)) {
      return res.status(400).json({
        error: `New password must be ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters`,
      });
    }

    // The target user comes from the verified token, never from the request body —
    // otherwise any caller could attempt to change an arbitrary user's password
    const accessToken = req.cookies.accessToken;
    if (!accessToken) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    let payload;
    try {
      payload = await verifyjwt(accessToken);
    } catch {
      return res.status(401).json({ error: 'Invalid or expired token.' });
    }
    const userId = payload.userId;

    // Verify current password
    const user = await db.queryOne('SELECT password_hash FROM users WHERE id = ?', [userId]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const passwordMatch = await bcrypt.compare(currentPassword, user.password_hash);
    if (!passwordMatch) {
      return res.status(401).json({ error: 'Current password incorrect' });
    }

    // Hash new password
    const newPasswordHash = await bcrypt.hash(newPassword, 10);

    // Update password
    await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [newPasswordHash, userId]);

    return res.json({ success: true, message: 'Password changed successfully' });
  } catch (error) {
    logger.error('Change password error', { error: error.message });
    return res.status(500).json({ error: 'Password change failed' });
  }
}

module.exports = {
  refreshToken,
  checkSession,
  logout,
  verifyjwt,
  registerWithPseudo,
  loginWithPseudo,
  changePassword,
  requestPasswordReset,
  getSecretQuestion,
  checkPseudoAvailable,
};
