const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const path = require('node:path');
const authRoutes = require('./routes/authRoutes');
const soundRoutes = require('./routes/soundRoutes');
const requestRoutes = require('./routes/requestRoutes');
const logger = require('./utils/logger');
const config = require('./config/appConfig');

const app = express();

// Validate required environment variables
const requiredEnvVars = ['NODE_ENV'];
if (config.backend.nodeEnv === 'production') {
  requiredEnvVars.push('VITE_API_BASE_URL');
}

const missingEnvVars = requiredEnvVars.filter((varName) => !process.env[varName]);
if (missingEnvVars.length > 0) {
  logger.error(`Missing required environment variables: ${missingEnvVars.join(', ')}`);
  if (config.backend.nodeEnv === 'production') {
    process.exit(1);
  }
}

// CSP is handled by nginx in production — disable it in helmet to avoid duplicate headers.
// All other helmet headers (X-Content-Type-Options, X-Frame-Options, Referrer-Policy, etc.) are enabled.
app.use(helmet({ contentSecurityPolicy: false }));
app.disable('x-powered-by');
// Production runs behind nginx, which sets X-Forwarded-For — trust exactly one
// proxy hop so req.ip is the real client IP (used by the auth rate limiters).
app.set('trust proxy', 1);

// JSON bodies are small (presets, orders, metadata) — large payloads are file
// uploads and go through multer, so the JSON limit stays tight (DoS protection)
app.use(express.urlencoded({ limit: '1mb', extended: true }));
app.use(cookieParser());
app.use(
  cors({
    origin: function (origin, callback) {
      if (!origin) return callback(null, true);

      // In development, allow any localhost origin regardless of port
      if (process.env.NODE_ENV !== 'production' && /^https?:\/\/localhost(:\d+)?$/.test(origin)) {
        return callback(null, true);
      }

      if (config.security.cors.allowedOrigins.indexOf(origin) !== -1) {
        return callback(null, true);
      }

      return callback(new Error('Not allowed by CORS'));
    },
    credentials: config.security.cors.credentials,
    methods: config.security.cors.methods,
    allowedHeaders: config.security.cors.allowedHeaders,
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, '../dist')));
// Defense in depth: even if a non-media file ever lands in the sound data dir,
// its CSP sandbox prevents any script from executing when served under /assets.
const assetsCsp =
  "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'";
app.use(
  '/assets',
  express.static(path.join(__dirname, '../srv_sound_data'), {
    setHeaders: (res) => {
      res.setHeader('Content-Security-Policy', assetsCsp);
    },
  })
);
app.use('/assets', express.static(path.join(__dirname, '../dist/assets')));
app.use('/images', express.static(path.join(__dirname, '../dist/images')));
app.use('/fonts', express.static(path.join(__dirname, '../dist/fonts')));

// API routes must come before the catch-all route
app.use(authRoutes);
app.use(soundRoutes);
app.use(requestRoutes);

// Collect every registered API path from the routers, so unknown/wrong-method
// API calls can be answered with a JSON 404 instead of index.html
function collectRoutePaths(routers) {
  const paths = new Set();
  for (const r of routers) {
    // istanbul ignore next: an Express Router always exposes a stack array
    for (const layer of r.stack || []) {
      // istanbul ignore else: the routers passed in only register route layers (no router.use)
      if (layer.route) paths.add(layer.route.path);
    }
  }
  return paths;
}
const API_PATHS = collectRoutePaths([authRoutes, soundRoutes, requestRoutes]);

// Requests reaching this point that look like API calls get a JSON 404 —
// serving index.html here made API errors look like HTTP 200 to the client.
// (The SPA has a single route "/"; extensionless non-root paths are treated
// as API. If client-side routes are added later, extend this logic.)
const STATIC_PREFIXES = ['/assets/', '/images/', '/fonts/'];
app.use((req, res, next) => {
  if (
    API_PATHS.has(req.path) ||
    STATIC_PREFIXES.some((p) => req.path.startsWith(p)) ||
    (req.path !== '/' && !path.extname(req.path))
  ) {
    return res.status(404).json({ error: 'Not found' });
  }
  next();
});

// SPA fallback — serve index.html for navigation requests so React Router works
// (Express 5 / path-to-regexp v8: '*' is invalid, use the named wildcard '*splat')
app.get('/*splat', (req, res) => {
  res.sendFile(path.join(__dirname, '../dist/index.html'));
});

module.exports = app;
