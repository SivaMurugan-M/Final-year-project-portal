const { createPool } = require('./config/db');
const createApp = require('./appFactory');

const sessionSecret = process.env.SESSION_SECRET;

if (!sessionSecret || sessionSecret.trim().length < 16) {
  throw new Error('SESSION_SECRET is missing or invalid.');
}

const pool = createPool();

module.exports = createApp({
  pool,
  sessionSecret: sessionSecret.trim()
});
