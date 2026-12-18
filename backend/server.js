const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const { createPool, checkDatabaseHealth } = require('./config/db');
const createApp = require('./appFactory');

const PORT = Number(process.env.PORT || 5000);
const SESSION_SECRET = process.env.SESSION_SECRET;

if (!SESSION_SECRET || SESSION_SECRET.trim().length < 16) {
  const message =
    'Configuration error: SESSION_SECRET must be set (at least 16 characters). ' +
    'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"';
  console.error(message);
  if (require.main === module) {
    process.exit(1);
  }
  throw new Error(message);
}

// Create the pool and Express app once per process / warm serverless instance
const pool = createPool();
const app = createApp({
  pool,
  sessionSecret: SESSION_SECRET.trim()
});

async function startServer() {
  try {
    await checkDatabaseHealth(pool);
    console.log(
      'Connected to MySQL database:',
      process.env.DB_NAME || 'final_year_project_portal'
    );
  } catch (err) {
    console.warn(
      'Warning: Initial MySQL connection check failed:',
      err.code || err.message,
      '- Server will start and report 503 until database becomes available.'
    );
  }

  const host = process.env.HOST || '0.0.0.0';
  const server = app.listen(PORT, host, () => {
    console.log(`Final Year Project Portal backend running at http://localhost:${PORT}`);
  });

  function shutdown(signal) {
    console.log(`Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      try {
        await pool.end();
      } catch (err) {
        console.error('Error closing MySQL pool:', err.message);
      }
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

// Start local HTTP listener only when executed directly (never on serverless import)
if (require.main === module) {
  startServer();
}

module.exports = app;
