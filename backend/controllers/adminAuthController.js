const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { getAdminIdleTimeoutMs } = require('../config/session');
const {
  ensureCsrfToken,
  destroySessionAndClearCookie
} = require('../middleware/auth');
const { validateAdminCredentials } = require('../utils/validators');

function createAdminAuthController(
  pool,
  cookieName,
  { idleTimeoutMs, now = () => Date.now() } = {}
) {
  /**
   * GET /api/csrf-token
   * Initialize or return the session-bound CSRF token.
   */
  function getCsrfToken(req, res, next) {
    const csrfToken = ensureCsrfToken(req);
    req.session.save((err) => {
      if (err) return next(err);
      return res.json({ csrfToken });
    });
  }

  /**
   * POST /api/admin/login
   * Authenticate administrator against bcrypt hash, regenerate session,
   * and initialize the server-side inactivity deadline.
   */
  async function login(req, res, next) {
    try {
      const validation = validateAdminCredentials(req.body);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }
      const { username, password } = validation.value;

      const [rows] = await pool.query(
        'SELECT id, username, password_hash FROM admins WHERE username = ? LIMIT 1',
        [username]
      );

      if (rows.length === 0) {
        return res.status(401).json({ error: 'Invalid username or password.' });
      }

      const admin = rows[0];
      const passwordMatch = await bcrypt.compare(password, admin.password_hash);
      if (!passwordMatch) {
        return res.status(401).json({ error: 'Invalid username or password.' });
      }

      return req.session.regenerate((regenErr) => {
        if (regenErr) {
          return next(regenErr);
        }

        const timestamp = now();
        const resolvedTimeoutMs = getAdminIdleTimeoutMs(idleTimeoutMs);

        req.session.admin = {
          id: admin.id,
          username: admin.username
        };
        req.session.lastActivityAt = timestamp;
        const newCsrfToken = crypto.randomBytes(32).toString('hex');
        req.session.csrfToken = newCsrfToken;

        return req.session.save((saveErr) => {
          if (saveErr) {
            return next(saveErr);
          }
          return res.json({
            message: 'Login successful.',
            admin: req.session.admin,
            csrfToken: newCsrfToken,
            idleTimeoutMs: resolvedTimeoutMs,
            lastActivityAt: timestamp
          });
        });
      });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * POST /api/admin/logout
   * Destroy any existing session in MySQL and clear the session cookie.
   */
  function logout(req, res, next) {
    destroySessionAndClearCookie(req, res, cookieName, (err) => {
      if (err) {
        return next(err);
      }
      return res.json({ message: 'Logged out successfully.' });
    });
  }

  /**
   * GET /api/admin/me
   * Return currently authenticated admin profile and active CSRF token
   * without extending the inactivity deadline.
   */
  function getMe(req, res) {
    const csrfToken = ensureCsrfToken(req);
    const resolvedTimeoutMs = getAdminIdleTimeoutMs(idleTimeoutMs);
    const currentTime = now();
    const lastActivityAt = req.session.lastActivityAt;
    const elapsedMs =
      typeof lastActivityAt === 'number' ? Math.max(0, currentTime - lastActivityAt) : 0;

    return res.json({
      admin: req.session.admin,
      csrfToken,
      idleTimeoutMs: resolvedTimeoutMs,
      lastActivityAt,
      elapsedMs
    });
  }

  /**
   * POST /api/admin/activity
   * Explicitly extend the active session's last activity timestamp after
   * genuine frontend user interaction. Cannot revive an expired session
   * because requireAdmin rejects and destroys expired sessions first.
   */
  function recordActivity(req, res, next) {
    const timestamp = now();
    const resolvedTimeoutMs = getAdminIdleTimeoutMs(idleTimeoutMs);
    req.session.lastActivityAt = timestamp;

    return req.session.save((err) => {
      if (err) {
        return next(err);
      }
      return res.json({
        ok: true,
        idleTimeoutMs: resolvedTimeoutMs,
        lastActivityAt: timestamp
      });
    });
  }

  return {
    getCsrfToken,
    login,
    logout,
    getMe,
    recordActivity
  };
}

module.exports = createAdminAuthController;
