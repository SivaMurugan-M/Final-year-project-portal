const session = require('express-session');
const MySQLStoreFactory = require('express-mysql-session');

const { createPool } = require('./db');

const SESSION_COOKIE_NAME = 'portal.sid';
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
const DEFAULT_ADMIN_IDLE_TIMEOUT_MS = 30000;

/**
 * Resolve the server-authoritative administrator inactivity timeout (ms).
 */
function getAdminIdleTimeoutMs(overrideMs) {
  if (Number.isFinite(overrideMs) && overrideMs > 0) {
    return overrideMs;
  }
  const envVal = Number(process.env.ADMIN_IDLE_TIMEOUT_MS);
  return Number.isFinite(envVal) && envVal > 0 ? envVal : DEFAULT_ADMIN_IDLE_TIMEOUT_MS;
}

/**
 * Create Express session middleware backed by persistent MySQL storage.
 */
function createSessionMiddleware({ pool, sessionSecret, store: customStore }) {
  const MySQLStore = MySQLStoreFactory(session);
  const sessionPool = customStore ? null : pool || createPool();

  const store =
    customStore ||
    new MySQLStore(
      {
        createDatabaseTable: false,
        clearExpired: !process.env.VERCEL,
        checkExpirationInterval: 15 * 60 * 1000,
        expiration: TWO_HOURS_MS,
        endConnectionOnClose: !pool,
        schema: {
          tableName: 'sessions',
          columnNames: {
            session_id: 'session_id',
            expires: 'expires',
            data: 'data'
          }
        }
      },
      sessionPool
    );

  return {
    cookieName: SESSION_COOKIE_NAME,
    store,
    middleware: session({
      name: SESSION_COOKIE_NAME,
      secret: sessionSecret,
      store,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      proxy: true,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: 'auto',
        maxAge: TWO_HOURS_MS
      }
    })
  };
}

module.exports = {
  SESSION_COOKIE_NAME,
  DEFAULT_ADMIN_IDLE_TIMEOUT_MS,
  getAdminIdleTimeoutMs,
  createSessionMiddleware
};
