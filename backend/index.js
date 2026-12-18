const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const { createPool } = require('./config/db');
const createApp = require('./appFactory');

const sessionSecret = process.env.SESSION_SECRET;

if (!sessionSecret || sessionSecret.trim().length < 16) {
  throw new Error('SESSION_SECRET is missing or invalid.');
}

const pool = createPool();

const app = createApp({
  pool,
  sessionSecret: sessionSecret.trim()
});

module.exports = app;
