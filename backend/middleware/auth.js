const crypto = require('crypto');
const { SESSION_COOKIE_NAME, getAdminIdleTimeoutMs } = require('../config/session');

const SESSION_EXPIRED_MESSAGE =
  'Your session has expired due to inactivity. Please log in again.';

/**
 * Ensure a per-session CSRF token exists.
 */
function ensureCsrfToken(req) {
  if (!req.session) {
    return null;
  }
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  return req.session.csrfToken;
}

/**
 * Clear the session cookie using request-appropriate security flags.
 */
function clearSessionCookie(req, res, cookieName = SESSION_COOKIE_NAME) {
  res.clearCookie(cookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(req.secure),
    path: '/'
  });
}

/**
 * Destroy the current session in the store (if present) and clear the session cookie.
 */
function destroySessionAndClearCookie(req, res, cookieName = SESSION_COOKIE_NAME, callback) {
  const finish = (err) => {
    clearSessionCookie(req, res, cookieName);
    callback(err || null);
  };

  if (!req.session || typeof req.session.destroy !== 'function') {
    finish(null);
    return;
  }

  req.session.destroy(finish);
}

/**
 * Verify the X-CSRF-Token header against the session's CSRF token using
 * constant-time comparison for all state-changing admin requests.
 */
function verifyCsrfToken(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }

  const headerToken = req.get('X-CSRF-Token');
  const sessionToken = req.session?.csrfToken;

  if (!headerToken || !sessionToken || typeof headerToken !== 'string') {
    return res.status(403).json({
      error: 'Invalid or missing CSRF token. Please refresh the page and try again.'
    });
  }

  const headerBuf = Buffer.from(headerToken, 'utf8');
  const sessionBuf = Buffer.from(sessionToken, 'utf8');

  if (headerBuf.length !== sessionBuf.length || !crypto.timingSafeEqual(headerBuf, sessionBuf)) {
    return res.status(403).json({
      error: 'CSRF token mismatch. Please refresh the page and try again.'
    });
  }

  return next();
}

/**
 * Build an admin session enforcement middleware that validates authentication
 * and strictly enforces the server-side inactivity timeout.
 */
function createRequireAdmin({
  cookieName = SESSION_COOKIE_NAME,
  idleTimeoutMs,
  now = () => Date.now()
} = {}) {
  return function requireAdmin(req, res, next) {
    if (!req.session || !req.session.admin || !req.session.admin.id) {
      return res.status(401).json({
        code: 'AUTH_REQUIRED',
        error: 'Authentication required. Please sign in as an administrator.'
      });
    }

    const timeoutMs = getAdminIdleTimeoutMs(idleTimeoutMs);
    const lastActivityAt = req.session.lastActivityAt;
    const currentTime = now();

    if (typeof lastActivityAt !== 'number' || currentTime - lastActivityAt >= timeoutMs) {
      return destroySessionAndClearCookie(req, res, cookieName, (destroyErr) => {
        if (destroyErr) {
          console.error('Failed to destroy expired admin session:', destroyErr.message);
        }
        return res.status(401).json({
          code: 'SESSION_EXPIRED',
          error: SESSION_EXPIRED_MESSAGE
        });
      });
    }

    return next();
  };
}

/**
 * Update the authenticated session's last activity timestamp after explicit
 * user-initiated mutations (never used on passive/polling GET endpoints).
 */
function createTouchActivityMiddleware({ now = () => Date.now() } = {}) {
  return function touchAdminActivity(req, res, next) {
    if (req.session && req.session.admin && req.session.admin.id) {
      req.session.lastActivityAt = now();
    }
    return next();
  };
}

const requireAdmin = createRequireAdmin();

module.exports = {
  SESSION_EXPIRED_MESSAGE,
  ensureCsrfToken,
  clearSessionCookie,
  destroySessionAndClearCookie,
  verifyCsrfToken,
  createRequireAdmin,
  createTouchActivityMiddleware,
  requireAdmin
};
