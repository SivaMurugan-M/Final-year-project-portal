const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const BACKEND_ROOT = path.resolve(__dirname, '..');
const DEFAULT_PUBLIC_KEY_PATH = path.resolve(BACKEND_ROOT, 'certs', 'mysql-public-key.pem');

/**
 * Resolve a MySQL RSA public key path relative to the backend source directory
 * so connection pools work regardless of the caller's working directory.
 */
function resolvePublicKeyPath(configuredPath) {
  if (!configuredPath || !String(configuredPath).trim()) {
    return DEFAULT_PUBLIC_KEY_PATH;
  }

  const trimmed = String(configuredPath).trim();
  return path.isAbsolute(trimmed) ? trimmed : path.resolve(BACKEND_ROOT, trimmed);
}

/**
 * Load the trusted MySQL RSA public key for caching_sha2_password authentication.
 */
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

/**
 * Create a reusable MySQL connection pool configured for UTC timestamps,
 * utf8mb4 encoding, and pinned RSA public key authentication.
 */
function createPool(overrides = {}) {
  const { serverPublicKeyPath, ...poolOverrides } = overrides;
  const serverPublicKey =
    poolOverrides.serverPublicKey !== undefined
      ? poolOverrides.serverPublicKey
      : loadServerPublicKey(serverPublicKeyPath ?? process.env.DB_PUBLIC_KEY_PATH);

  const config = {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'project_portal_user',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'final_year_project_portal',
    waitForConnections: true,
    connectionLimit: 15,
    queueLimit: 0,
    charset: 'utf8mb4',
    timezone: 'Z',
    connectTimeout: 10000,
    ...poolOverrides,
    serverPublicKey,
    allowPublicKeyRetrieval: false
  };

  const pool = mysql.createPool(config);

  pool.on('connection', (connection) => {
    connection.query("SET time_zone = '+00:00'", (err) => {
      if (err) {
        console.error('Failed to set UTC session time_zone on MySQL connection:', err.message);
      }
    });
  });

  return pool;
}

/**
 * Verify database connectivity using a lightweight query.
 */
async function checkDatabaseHealth(pool) {
  const connection = await pool.getConnection();
  try {
    await connection.query('SELECT 1 AS ok');
    return true;
  } finally {
    connection.release();
  }
}

module.exports = {
  DEFAULT_PUBLIC_KEY_PATH,
  resolvePublicKeyPath,
  loadServerPublicKey,
  createPool,
  checkDatabaseHealth
};
