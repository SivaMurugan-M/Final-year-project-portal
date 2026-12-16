const express = require('express');
const createPublicController = require('../controllers/publicController');

function createPublicRoutes(pool, { selectionLimiter }) {
  const router = express.Router();
  const controller = createPublicController(pool);

  router.get('/domains', controller.getDomains);
  router.get('/projects', controller.getProjects);
  router.get('/projects/:id', controller.getProjectById);
  router.get('/stats', controller.getStats);
  router.post('/projects/:id/select', selectionLimiter, controller.selectProject);

  return router;
}

module.exports = createPublicRoutes;
