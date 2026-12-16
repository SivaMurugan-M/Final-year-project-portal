const { parsePositiveInt, validateStudentSelectionInput } = require('../utils/validators');

function createPublicController(pool) {
  /**
   * GET /api/domains
   * List all domains ordered alphabetically with project availability counts.
   */
  async function getDomains(req, res, next) {
    try {
      const [rows] = await pool.query(`
        SELECT
          d.id,
          d.name,
          d.description,
          d.created_at,
          d.updated_at,
          COUNT(p.id) AS total_projects,
          COALESCE(SUM(CASE WHEN p.status = 'AVAILABLE' THEN 1 ELSE 0 END), 0) AS available_projects,
          COALESCE(SUM(CASE WHEN p.status = 'LOCKED' THEN 1 ELSE 0 END), 0) AS selected_projects
        FROM domains d
        LEFT JOIN projects p ON p.domain_id = d.id
        GROUP BY d.id, d.name, d.description, d.created_at, d.updated_at
        ORDER BY d.name ASC
      `);

      const domains = rows.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        created_at: row.created_at,
        updated_at: row.updated_at,
        total_projects: Number(row.total_projects),
        available_projects: Number(row.available_projects),
        selected_projects: Number(row.selected_projects)
      }));

      return res.json({ domains });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * GET /api/projects
   * List projects filtered optionally by domainId, status (ALL|AVAILABLE|LOCKED), and search.
   */
  async function getProjects(req, res, next) {
    try {
      const whereClauses = [];
      const params = [];

      if (req.query.domainId && req.query.domainId !== 'ALL') {
        const domainId = parsePositiveInt(String(req.query.domainId));
        if (!domainId) {
          return res.status(400).json({ error: 'Invalid domainId query parameter.' });
        }
        whereClauses.push('p.domain_id = ?');
        params.push(domainId);
      }

      if (req.query.status && req.query.status !== 'ALL') {
        const status = String(req.query.status).toUpperCase();
        if (status !== 'AVAILABLE' && status !== 'LOCKED') {
          return res.status(400).json({ error: 'Invalid status filter. Use ALL, AVAILABLE, or LOCKED.' });
        }
        whereClauses.push('p.status = ?');
        params.push(status);
      }

      if (req.query.search && String(req.query.search).trim()) {
        const searchTerm = `%${String(req.query.search).trim()}%`;
        whereClauses.push('(p.title LIKE ? OR p.project_code LIKE ? OR d.name LIKE ?)');
        params.push(searchTerm, searchTerm, searchTerm);
      }

      const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

      const [rows] = await pool.query(
        `
        SELECT
          p.id,
          p.project_code,
          p.domain_id,
          d.name AS domain_name,
          p.title,
          p.abstract,
          p.status,
          p.selected_by,
          p.selected_roll_number,
          p.selected_department,
          p.selected_at,
          p.created_at,
          p.updated_at
        FROM projects p
        INNER JOIN domains d ON d.id = p.domain_id
        ${whereSql}
        ORDER BY p.project_code ASC, p.id ASC
        `,
        params
      );

      return res.json({ projects: rows });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * GET /api/projects/:id
   * Fetch complete project details including full abstract.
   */
  async function getProjectById(req, res, next) {
    try {
      const projectId = parsePositiveInt(req.params.id);
      if (!projectId) {
        return res.status(400).json({ error: 'Invalid project ID.' });
      }

      const [rows] = await pool.query(
        `
        SELECT
          p.id,
          p.project_code,
          p.domain_id,
          d.name AS domain_name,
          p.title,
          p.abstract,
          p.status,
          p.selected_by,
          p.selected_roll_number,
          p.selected_department,
          p.selected_at,
          p.created_at,
          p.updated_at
        FROM projects p
        INNER JOIN domains d ON d.id = p.domain_id
        WHERE p.id = ?
        `,
        [projectId]
      );

      if (rows.length === 0) {
        return res.status(404).json({ error: 'Project not found.' });
      }

      return res.json({ project: rows[0] });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * GET /api/stats
   * Real-time summary statistics from MySQL.
   */
  async function getStats(req, res, next) {
    try {
      const [[domainRow]] = await pool.query('SELECT COUNT(*) AS total_domains FROM domains');
      const [[projectRow]] = await pool.query(`
        SELECT
          COUNT(*) AS total_projects,
          COALESCE(SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END), 0) AS available_projects,
          COALESCE(SUM(CASE WHEN status = 'LOCKED' THEN 1 ELSE 0 END), 0) AS selected_projects
        FROM projects
      `);

      return res.json({
        totalDomains: Number(domainRow.total_domains),
        totalProjects: Number(projectRow.total_projects),
        availableProjects: Number(projectRow.available_projects),
        selectedProjects: Number(projectRow.selected_projects)
      });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * POST /api/projects/:id/select
   * Atomically reserve an AVAILABLE project and record selection history inside a transaction.
   */
  async function selectProject(req, res, next) {
    const projectId = parsePositiveInt(req.params.id);
    if (!projectId) {
      return res.status(400).json({ error: 'Invalid project ID.' });
    }

    const validation = validateStudentSelectionInput(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }
    const { studentName, rollNumber, department } = validation.value;

    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();

      const [updateResult] = await connection.query(
        `
        UPDATE projects
        SET status = 'LOCKED',
            selected_by = ?,
            selected_roll_number = ?,
            selected_department = ?,
            selected_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND status = 'AVAILABLE'
        `,
        [studentName, rollNumber, department, projectId]
      );

      if (updateResult.affectedRows === 0) {
        const [existingRows] = await connection.query(
          'SELECT id, project_code, title, status, selected_by, selected_roll_number, selected_department, selected_at FROM projects WHERE id = ?',
          [projectId]
        );
        await connection.rollback();

        if (existingRows.length === 0) {
          return res.status(404).json({ error: 'Project not found.' });
        }

        return res.status(409).json({
          error: 'This project has already been selected.',
          project: existingRows[0]
        });
      }

      await connection.query(
        `
        INSERT INTO selection_history (project_id, student_name, roll_number, department, action, performed_by)
        VALUES (?, ?, ?, ?, 'SELECTED', ?)
        `,
        [projectId, studentName, rollNumber, department, studentName]
      );

      await connection.commit();

      const [updatedRows] = await pool.query(
        `
        SELECT
          p.id,
          p.project_code,
          p.domain_id,
          d.name AS domain_name,
          p.title,
          p.abstract,
          p.status,
          p.selected_by,
          p.selected_roll_number,
          p.selected_department,
          p.selected_at,
          p.created_at,
          p.updated_at
        FROM projects p
        INNER JOIN domains d ON d.id = p.domain_id
        WHERE p.id = ?
        `,
        [projectId]
      );

      return res.status(200).json({
        message: 'Project selected and locked successfully.',
        project: updatedRows[0]
      });
    } catch (err) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackErr) {
          console.error('Rollback failed:', rollbackErr.message);
        }
      }
      return next(err);
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }

  return {
    getDomains,
    getProjects,
    getProjectById,
    getStats,
    selectProject
  };
}

module.exports = createPublicController;
