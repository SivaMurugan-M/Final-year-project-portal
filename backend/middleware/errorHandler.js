const DB_UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'PROTOCOL_CONNECTION_LOST',
  'ER_ACCESS_DENIED_ERROR',
  'ER_BAD_DB_ERROR',
  'ER_CON_COUNT_ERROR'
]);

/**
 * Handle unmatched API routes with 404 JSON response.
 */
function notFoundHandler(req, res) {
  res.status(404).json({ error: 'Requested API endpoint was not found.' });
}

/**
 * Global error handler that avoids leaking internal details or DB credentials.
 */
function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  if (err && err.message === 'CORS_ORIGIN_NOT_ALLOWED') {
    return res.status(403).json({ error: 'Cross-origin request denied.' });
  }

  const code = err?.code || err?.errno;
  if (DB_UNAVAILABLE_CODES.has(code)) {
    console.error('Database connection error:', code, err.message);
    return res.status(503).json({
      error: 'Database service is currently unavailable. Please try again shortly.'
    });
  }

  if (err?.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
    return res.status(err.statusCode).json({ error: err.message });
  }

  console.error('Unhandled server error:', err);
  return res.status(500).json({
    error: 'An unexpected server error occurred. Please try again.'
  });
}

module.exports = {
  notFoundHandler,
  errorHandler
};
