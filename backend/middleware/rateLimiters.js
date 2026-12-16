const rateLimit = require('express-rate-limit');

/**
 * Create rate limiters for login, student selection, and general API endpoints.
 * Configurable via options for automated testing.
 */
function createRateLimiters(options = {}) {
  const loginLimiter = rateLimit({
    windowMs: options.loginWindowMs || 15 * 60 * 1000,
    max: options.loginMax || 10,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: {
      error: 'Too many login attempts. Please wait 15 minutes before trying again.'
    }
  });

  const selectionLimiter = rateLimit({
    windowMs: options.selectionWindowMs || 60 * 1000,
    max: options.selectionMax || 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many project selection attempts from this network. Please wait a minute and try again.'
    }
  });

  return {
    loginLimiter,
    selectionLimiter
  };
}

module.exports = {
  createRateLimiters
};
