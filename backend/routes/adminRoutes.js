const express = require('express');
const {
  createRequireAdmin,
  createTouchActivityMiddleware,
  verifyCsrfToken
} = require('../middleware/auth');
const createAdminAuthController = require('../controllers/adminAuthController');
const createAdminDomainController = require('../controllers/adminDomainController');
const createAdminProjectController = require('../controllers/adminProjectController');

function createAdminRoutes(pool, { cookieName, loginLimiter, idleTimeoutMs, now }) {
  const router = express.Router();
  const requireAdmin = createRequireAdmin({ cookieName, idleTimeoutMs, now });
  const touchAdminActivity = createTouchActivityMiddleware({ now });
  const authController = createAdminAuthController(pool, cookieName, { idleTimeoutMs, now });
  const domainController = createAdminDomainController(pool);
  const projectController = createAdminProjectController(pool);

  // Prevent browsers from caching protected admin API responses (blocks back-button restoration)
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // CSRF verification applies to all mutating admin endpoints (including login/logout/activity)
  router.use(verifyCsrfToken);

  // Authentication & session activity routes
  router.post('/login', loginLimiter, authController.login);
  router.post('/logout', authController.logout);
  router.get('/me', requireAdmin, authController.getMe);
  router.post('/activity', requireAdmin, authController.recordActivity);

  // Dashboard overview (passive GET does not extend inactivity deadline)
  router.get('/dashboard', requireAdmin, projectController.getDashboard);

  // Domain management (mutations refresh activity after passing requireAdmin)
  router.post('/domains', requireAdmin, touchAdminActivity, domainController.createDomain);
  router.put('/domains/:id', requireAdmin, touchAdminActivity, domainController.updateDomain);
  router.delete('/domains/:id', requireAdmin, touchAdminActivity, domainController.deleteDomain);

  // Project management
  router.post('/projects', requireAdmin, touchAdminActivity, projectController.createProject);
  router.put('/projects/:id', requireAdmin, touchAdminActivity, projectController.updateProject);
  router.delete('/projects/:id', requireAdmin, touchAdminActivity, projectController.deleteProject);

  // Student selection management & CSV export
  router.get('/selections', requireAdmin, projectController.getSelections);
  router.patch(
    '/projects/:id/selection',
    requireAdmin,
    touchAdminActivity,
    projectController.updateSelectionName
  );
  router.patch(
    '/projects/:id/unlock',
    requireAdmin,
    touchAdminActivity,
    projectController.unlockProject
  );
  router.get('/export', requireAdmin, projectController.exportSelectionsCsv);

  return router;
}

module.exports = createAdminRoutes;
