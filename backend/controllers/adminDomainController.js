const { parsePositiveInt, validateDomainInput } = require('../utils/validators');

function createAdminDomainController(pool) {
  /**
   * POST /api/admin/domains
   */
  async function createDomain(req, res, next) {
    try {
      const validation = validateDomainInput(req.body);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }
      const { name, description } = validation.value;

      const [existing] = await pool.query(
        'SELECT id FROM domains WHERE LOWER(name) = LOWER(?) LIMIT 1',
        [name]
      );
      if (existing.length > 0) {
        return res.status(409).json({ error: 'A domain with this name already exists.' });
      }

      const [result] = await pool.query(
        'INSERT INTO domains (name, description) VALUES (?, ?)',
        [name, description]
      );

      const [rows] = await pool.query(
        'SELECT id, name, description, created_at, updated_at FROM domains WHERE id = ?',
        [result.insertId]
      );

      return res.status(201).json({
        message: 'Domain created successfully.',
        domain: {
          ...rows[0],
          total_projects: 0,
          available_projects: 0,
          selected_projects: 0
        }
      });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'A domain with this name already exists.' });
      }
      return next(err);
    }
  }

  /**
   * PUT /api/admin/domains/:id
   */
  async function updateDomain(req, res, next) {
    try {
      const domainId = parsePositiveInt(req.params.id);
      if (!domainId) {
        return res.status(400).json({ error: 'Invalid domain ID.' });
      }

      const validation = validateDomainInput(req.body);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }
      const { name, description } = validation.value;

      const [existing] = await pool.query('SELECT id FROM domains WHERE id = ?', [domainId]);
      if (existing.length === 0) {
        return res.status(404).json({ error: 'Domain not found.' });
      }

      const [duplicate] = await pool.query(
        'SELECT id FROM domains WHERE LOWER(name) = LOWER(?) AND id <> ? LIMIT 1',
        [name, domainId]
      );
      if (duplicate.length > 0) {
        return res.status(409).json({ error: 'Another domain with this name already exists.' });
      }

      await pool.query('UPDATE domains SET name = ?, description = ? WHERE id = ?', [
        name,
        description,
        domainId
      ]);

      const [rows] = await pool.query(
        'SELECT id, name, description, created_at, updated_at FROM domains WHERE id = ?',
        [domainId]
      );

      return res.json({
        message: 'Domain updated successfully.',
        domain: rows[0]
      });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'Another domain with this name already exists.' });
      }
      return next(err);
    }
  }

  /**
   * DELETE /api/admin/domains/:id
   */
  async function deleteDomain(req, res, next) {
    try {
      const domainId = parsePositiveInt(req.params.id);
      if (!domainId) {
        return res.status(400).json({ error: 'Invalid domain ID.' });
      }

      const [existing] = await pool.query('SELECT id FROM domains WHERE id = ?', [domainId]);
      if (existing.length === 0) {
        return res.status(404).json({ error: 'Domain not found.' });
      }

      const [[countRow]] = await pool.query(
        'SELECT COUNT(*) AS project_count FROM projects WHERE domain_id = ?',
        [domainId]
      );
      if (Number(countRow.project_count) > 0) {
        return res.status(409).json({
          error: 'Cannot delete this domain because it still contains projects. Move or delete its projects first.'
        });
      }

      await pool.query('DELETE FROM domains WHERE id = ?', [domainId]);
      return res.json({ message: 'Domain deleted successfully.' });
    } catch (err) {
      if (err.code === 'ER_ROW_IS_REFERENCED_2' || err.code === 'ER_ROW_IS_REFERENCED') {
        return res.status(409).json({
          error: 'Cannot delete this domain because it still contains projects.'
        });
      }
      return next(err);
    }
  }

  return {
    createDomain,
    updateDomain,
    deleteDomain
  };
}

module.exports = createAdminDomainController;
