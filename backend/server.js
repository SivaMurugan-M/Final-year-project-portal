const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const { createPool, checkDatabaseHealth } = require('./config/db');
const createApp = require('./app');

const PORT = Number(process.env.PORT || 5000);
const SESSION_SECRET = process.env.SESSION_SECRET;

if (!SESSION_SECRET || SESSION_SECRET.trim().length < 16) {
  console.error(
    'Configuration error: SESSION_SECRET must be set in backend/.env (at least 16 characters).'
  );
  console.error(
    'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"'
  );
  process.exit(1);
}

const pool = createPool();
const app = createApp({
  pool,
  sessionSecret: SESSION_SECRET.trim()
});

async function startServer() {
  try {
    await checkDatabaseHealth(pool);
    console.log('Connected to local MySQL database:', process.env.DB_NAME || 'final_year_project_portal');
  } catch (err) {
    console.warn(
      'Warning: Initial MySQL connection check failed:',
      err.code || err.message,
      '- Server will start and report 503 until MySQL becomes available.'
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

startServer();
