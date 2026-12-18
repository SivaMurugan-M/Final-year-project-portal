
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { createTiDbServerlessPool } = require('./tidbPool');

const BACKEND_ROOT = path.resolve(__dirname, '..');
const DEFAULT_PUBLIC_KEY_PATH = path.resolve(
  BACKEND_ROOT,
  'certs',
  'mysql-public-key.pem'
);

function resolvePublicKeyPath(configuredPath) {
  if (!configuredPath || !String(configuredPath).trim()) {
    return DEFAULT_PUBLIC_KEY_PATH;
  }

  const trimmed = String(configuredPath).trim();
  return path.isAbsolute(trimmed)
    ? trimmed
    : path.resolve(BACKEND_ROOT, trimmed);
}

function loadServerPublicKey(configuredPath = process.env.DB_PUBLIC_KEY_PATH) {
  const keyPath = resolvePublicKeyPath(configuredPath);
  try {
    return fs.readFileSync(keyPath);
  } catch (err) {
    throw new Error(
      `Failed to load trusted MySQL RSA public key from "${keyPath}": ${err.message}`
    );
  }
}

function createPool(overrides = {}) {
  const { serverPublicKeyPath, driver, ...poolOverrides } = overrides;
  const useTls = String(process.env.DB_SSL || '').toLowerCase() === 'true';
  const resolvedDriver = driver || process.env.DB_DRIVER || '';
  const useTiDbServerless =
    resolvedDriver === 'tidb-serverless' ||
    (useTls && Boolean(process.env.VERCEL) && resolvedDriver !== 'mysql2');

  const config = {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'project_portal_user',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'final_year_project_portal',
    waitForConnections: true,
    connectionLimit: Number(
      process.env.DB_CONNECTION_LIMIT || (process.env.VERCEL ? 5 : 15)
    ),
    queueLimit: 0,
    charset: 'utf8mb4',
    timezone: 'Z',
    connectTimeout: 10000,
    ...poolOverrides
  };

  if (useTiDbServerless) {
    return createTiDbServerlessPool(config);
  }

  if (useTls) {
    config.ssl = poolOverrides.ssl || {
      minVersion: 'TLSv1.2'
    };

    delete config.serverPublicKey;
    delete config.allowPublicKeyRetrieval;
  } else {
    config.serverPublicKey =
      poolOverrides.serverPublicKey !== undefined
        ? poolOverrides.serverPublicKey
        : loadServerPublicKey(
          serverPublicKeyPath ?? process.env.DB_PUBLIC_KEY_PATH
        );

    config.allowPublicKeyRetrieval = false;
  }

  const pool = mysql.createPool(config);

  pool.on('connection', (connection) => {
    connection.query("SET time_zone = '+00:00'", (err) => {
      if (err) {
        console.error(
          'Failed to set UTC session time_zone:',
          err.message
        );
      }
    });
  });

  return pool;
}

async function checkDatabaseHealth(pool) {
  const [rows] = await pool.query('SELECT 1 AS ok');
  return Number(rows[0]?.ok) === 1;
}

module.exports = {
  DEFAULT_PUBLIC_KEY_PATH,
  resolvePublicKeyPath,
  loadServerPublicKey,
  createPool,
  checkDatabaseHealth
};
