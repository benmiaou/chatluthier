const express = require('express');
const router = express.Router();
const { createRateLimiter } = require('../utils/httpRateLimiter');
const {
  refreshToken,
  checkSession,
  logout,
  registerWithPseudo,
  loginWithPseudo,
  changePassword,
  requestPasswordReset,
  getSecretQuestion,
  checkPseudoAvailable,
} = require('../controllers/authController');

// In tests, never throttle — the suites fire dozens of auth requests from one IP.
const skipInTests = () => process.env.NODE_ENV === 'test';

// Account creation is the endpoint bots hammer: very few attempts per IP.
const registerLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Too many accounts created from this address, please try again later',
  skip: skipInTests,
});
const loginLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 10,
  message: 'Too many login attempts, please try again later',
  skip: skipInTests,
});
// Lighter bucket for the remaining auth endpoints (pseudo check, secret
// question, password reset, password change).
const authEndpointsLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 30,
  message: 'Too many requests, please try again later',
  skip: skipInTests,
});

router.post('/refresh-token', refreshToken);
router.get('/check-session', checkSession);
router.post('/logout', logout);

// Pseudo/Password Authentication Routes
router.post('/register', registerLimiter, registerWithPseudo);
router.post('/login', loginLimiter, loginWithPseudo);
router.post('/change-password', authEndpointsLimiter, changePassword);
router.post('/request-password-reset', authEndpointsLimiter, requestPasswordReset);
router.post('/get-secret-question', authEndpointsLimiter, getSecretQuestion);
router.post('/check-pseudo-available', authEndpointsLimiter, checkPseudoAvailable);

module.exports = router;
