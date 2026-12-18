const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const { checkDatabaseHealth } = require('./config/db');
const { createSessionMiddleware } = require('./config/session');
const { createRateLimiters } = require('./middleware/rateLimiters');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const createAdminAuthController = require('./controllers/adminAuthController');
const createPublicRoutes = require('./routes/publicRoutes');
const createAdminRoutes = require('./routes/adminRoutes');

/**
 * Build and configure the Express application with an injected MySQL pool
 * (and optional custom session store / rate limit options for testing).
 */
function createApp({
  pool,
  sessionSecret,
  sessionStore,
  rateLimitOptions,
  adminIdleTimeoutMs,
  now
} = {}) {
  const app = express();

  // Trust first proxy so req.secure & cookie.secure:'auto' respect HTTPS reverse proxies/tunnels
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"]
        }
      }
    })
  );

  const configuredOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use(
    cors((req, callback) => {
      const origin = req.header('Origin');
      if (!origin) {
        return callback(null, { origin: false, credentials: true });
      }

      const normalizedOrigin = origin.replace(/\/+$/, '');
      const host = req.header('Host');
      const isSameHost =
        host && (normalizedOrigin === `http://${host}` || normalizedOrigin === `https://${host}`);

      if (configuredOrigins.includes(normalizedOrigin) || isSameHost) {
        return callback(null, { origin: true, credentials: true });
      }

      return callback(new Error('CORS_ORIGIN_NOT_ALLOWED'));
    })
  );

  app.use(express.json({ limit: '100kb' }));

  const { middleware: sessionMiddleware, cookieName } = createSessionMiddleware({
    pool,
    sessionSecret,
    store: sessionStore
  });
  app.use(sessionMiddleware);

  const { loginLimiter, selectionLimiter } = createRateLimiters(rateLimitOptions);
  const authController = createAdminAuthController(pool, cookieName, {
    idleTimeoutMs: adminIdleTimeoutMs,
    now
  });

  // Health check endpoint
  app.get('/api/health', async (req, res, next) => {
    try {
      await checkDatabaseHealth(pool);
      return res.json({ status: 'ok', database: 'connected' });
    } catch (err) {
      return next(err);
    }
  });

  // CSRF token endpoint for admin authentication and protected mutations
  app.get('/api/csrf-token', authController.getCsrfToken);

  // Public & Protected Admin API routes
  app.use('/api', createPublicRoutes(pool, { selectionLimiter }));
  app.use(
    '/api/admin',
    createAdminRoutes(pool, {
      cookieName,
      loginLimiter,
      idleTimeoutMs: adminIdleTimeoutMs,
      now
    })
  );

  // Any unmatched /api/* route returns 404 JSON
  app.use('/api', notFoundHandler);

  // Serve compiled React frontend locally if built (disabled on Vercel serverless backend)
  const frontendDistDir = path.resolve(__dirname, '..', 'frontend', 'dist');
  const indexHtmlPath = path.join(frontendDistDir, 'index.html');
  if (!process.env.VERCEL && process.env.SERVE_FRONTEND !== 'false' && fs.existsSync(indexHtmlPath)) {
    app.use(express.static(frontendDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        return next();
      }
      return res.sendFile(indexHtmlPath);
    });
  }

  app.use(errorHandler);

  return app;
}

module.exports = createApp;
