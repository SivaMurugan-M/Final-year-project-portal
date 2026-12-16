const {
  parsePositiveInt,
  validateProjectInput,
  validateStudentName,
  validateRollNumber,
  validateDepartment
} = require('../utils/validators');
const { buildSelectionsCsv } = require('../utils/csv');

function createAdminProjectController(pool) {
  /**
   * GET /api/admin/dashboard
   * Aggregated stats, domain-wise breakdown, and recent student selections.
   */
  async function getDashboard(req, res, next) {
    try {
      const [[domainStats]] = await pool.query('SELECT COUNT(*) AS total_domains FROM domains');
      const [[projectStats]] = await pool.query(`
        SELECT
          COUNT(*) AS total_projects,
          COALESCE(SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END), 0) AS available_projects,
          COALESCE(SUM(CASE WHEN status = 'LOCKED' THEN 1 ELSE 0 END), 0) AS selected_projects
        FROM projects
      `);

      const [domainBreakdown] = await pool.query(`
        SELECT
          d.id,
          d.name,
          COUNT(p.id) AS total_projects,
          COALESCE(SUM(CASE WHEN p.status = 'AVAILABLE' THEN 1 ELSE 0 END), 0) AS available_projects,
          COALESCE(SUM(CASE WHEN p.status = 'LOCKED' THEN 1 ELSE 0 END), 0) AS selected_projects
        FROM domains d
        LEFT JOIN projects p ON p.domain_id = d.id
        GROUP BY d.id, d.name
        ORDER BY d.name ASC
      `);

      const [recentSelections] = await pool.query(`
        SELECT
          p.id,
          p.project_code,
          p.title,
          d.name AS domain_name,
          p.selected_by,
          p.selected_roll_number,
          p.selected_department,
          p.selected_at,
          p.status
        FROM projects p
        INNER JOIN domains d ON d.id = p.domain_id
        WHERE p.status = 'LOCKED'
        ORDER BY p.selected_at DESC, p.id DESC
        LIMIT 10
      `);

      return res.json({
        stats: {
          totalDomains: Number(domainStats.total_domains),
          totalProjects: Number(projectStats.total_projects),
          availableProjects: Number(projectStats.available_projects),
          selectedProjects: Number(projectStats.selected_projects)
        },
        domainBreakdown: domainBreakdown.map((row) => ({
          id: row.id,
          name: row.name,
          total_projects: Number(row.total_projects),
          available_projects: Number(row.available_projects),
          selected_projects: Number(row.selected_projects)
        })),
        recentSelections
      });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * POST /api/admin/projects
   * Create a new project with a concurrency-safe unique PRJ-XXX code.
   */
  async function createProject(req, res, next) {
    const validation = validateProjectInput(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }
    const { domainId, title, abstract } = validation.value;

    let connection;
    try {
      connection = await pool.getConnection();

      const [domainRows] = await connection.query('SELECT id FROM domains WHERE id = ?', [domainId]);
      if (domainRows.length === 0) {
        return res.status(404).json({ error: 'Selected domain does not exist.' });
      }

      const [duplicateTitle] = await connection.query(
        'SELECT id FROM projects WHERE domain_id = ? AND LOWER(title) = LOWER(?) LIMIT 1',
        [domainId, title]
      );
      if (duplicateTitle.length > 0) {
        return res.status(409).json({
          error: 'A project with this title already exists in the selected domain.'
        });
      }

      const maxAttempts = 5;
      let createdId = null;

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        let lockAcquired = false;
        try {
          const [[lockRow]] = await connection.query(
            "SELECT GET_LOCK('fyp_portal_project_code', 5) AS acquired"
          );
          lockAcquired = lockRow?.acquired === 1;

          await connection.beginTransaction();

          const [[maxRow]] = await connection.query(
            "SELECT COALESCE(MAX(CAST(SUBSTRING(project_code, 5) AS UNSIGNED)), 0) AS max_seq FROM projects WHERE project_code REGEXP '^PRJ-[0-9]+$'"
          );
          const nextNum = Number(maxRow.max_seq) + 1;
          const projectCode = `PRJ-${String(nextNum).padStart(3, '0')}`;

          const [insertResult] = await connection.query(
            `
            INSERT INTO projects (project_code, domain_id, title, abstract, status)
            VALUES (?, ?, ?, ?, 'AVAILABLE')
            `,
            [projectCode, domainId, title, abstract]
          );

          await connection.commit();
          createdId = insertResult.insertId;
          break;
        } catch (err) {
          try {
            await connection.rollback();
          } catch {
            // ignore rollback error
          }

          if (err.code === 'ER_DUP_ENTRY') {
            if (err.message && err.message.includes('uq_projects_domain_title')) {
              return res.status(409).json({
                error: 'A project with this title already exists in the selected domain.'
              });
            }
            if (attempt < maxAttempts) {
              continue;
            }
          }
          throw err;
        } finally {
          if (lockAcquired) {
            try {
              await connection.query("SELECT RELEASE_LOCK('fyp_portal_project_code')");
            } catch {
              // ignore release error
            }
          }
        }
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
        [createdId]
      );

      return res.status(201).json({
        message: 'Project created successfully.',
        project: rows[0]
      });
    } catch (err) {
      return next(err);
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }

  /**
   * PUT /api/admin/projects/:id
   * Edit an AVAILABLE project. Locked projects cannot be edited.
   */
  async function updateProject(req, res, next) {
    try {
      const projectId = parsePositiveInt(req.params.id);
      if (!projectId) {
        return res.status(400).json({ error: 'Invalid project ID.' });
      }

      const validation = validateProjectInput(req.body);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }
      const { domainId, title, abstract } = validation.value;

      const [domainRows] = await pool.query('SELECT id FROM domains WHERE id = ?', [domainId]);
      if (domainRows.length === 0) {
        return res.status(404).json({ error: 'Selected domain does not exist.' });
      }

      const [duplicateTitle] = await pool.query(
        'SELECT id FROM projects WHERE domain_id = ? AND LOWER(title) = LOWER(?) AND id <> ? LIMIT 1',
        [domainId, title, projectId]
      );
      if (duplicateTitle.length > 0) {
        return res.status(409).json({
          error: 'Another project with this title already exists in the selected domain.'
        });
      }

      const [updateResult] = await pool.query(
        `
        UPDATE projects
        SET domain_id = ?, title = ?, abstract = ?
        WHERE id = ? AND status = 'AVAILABLE'
        `,
        [domainId, title, abstract, projectId]
      );

      if (updateResult.affectedRows === 0) {
        const [existing] = await pool.query('SELECT id, status FROM projects WHERE id = ?', [projectId]);
        if (existing.length === 0) {
          return res.status(404).json({ error: 'Project not found.' });
        }
        return res.status(409).json({
          error: 'Locked projects cannot be edited. Unlock the project first if changes are required.'
        });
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

      return res.json({
        message: 'Project updated successfully.',
        project: rows[0]
      });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({
          error: 'Another project with this title already exists in the selected domain.'
        });
      }
      return next(err);
    }
  }

  /**
   * DELETE /api/admin/projects/:id
   * Delete an AVAILABLE project. Locked projects cannot be deleted.
   */
  async function deleteProject(req, res, next) {
    try {
      const projectId = parsePositiveInt(req.params.id);
      if (!projectId) {
        return res.status(400).json({ error: 'Invalid project ID.' });
      }

      const [deleteResult] = await pool.query(
        "DELETE FROM projects WHERE id = ? AND status = 'AVAILABLE'",
        [projectId]
      );

      if (deleteResult.affectedRows === 0) {
        const [existing] = await pool.query('SELECT id, status FROM projects WHERE id = ?', [projectId]);
        if (existing.length === 0) {
          return res.status(404).json({ error: 'Project not found.' });
        }
        return res.status(409).json({
          error: 'Locked projects cannot be deleted. Unlock the project first.'
        });
      }

      return res.json({ message: 'Project deleted successfully.' });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * GET /api/admin/selections
   * List locked project selections and selection history audit trail.
   */
  async function getSelections(req, res, next) {
    try {
      const whereClauses = ["p.status = 'LOCKED'"];
      const params = [];

      if (req.query.domainId && req.query.domainId !== 'ALL') {
        const domainId = parsePositiveInt(String(req.query.domainId));
        if (!domainId) {
          return res.status(400).json({ error: 'Invalid domainId query parameter.' });
        }
        whereClauses.push('p.domain_id = ?');
        params.push(domainId);
      }

      if (req.query.search && String(req.query.search).trim()) {
        const term = `%${String(req.query.search).trim()}%`;
        whereClauses.push(
          '(p.selected_by LIKE ? OR p.selected_roll_number LIKE ? OR p.title LIKE ? OR p.project_code LIKE ?)'
        );
        params.push(term, term, term, term);
      }

      const [selections] = await pool.query(
        `
        SELECT
          p.id,
          p.project_code,
          p.domain_id,
          d.name AS domain_name,
          p.title,
          p.status,
          p.selected_by,
          p.selected_roll_number,
          p.selected_department,
          p.selected_at
        FROM projects p
        INNER JOIN domains d ON d.id = p.domain_id
        WHERE ${whereClauses.join(' AND ')}
        ORDER BY p.selected_at DESC, p.id DESC
        `,
        params
      );

      const [history] = await pool.query(`
        SELECT
          sh.id,
          sh.project_id,
          p.project_code,
          p.title AS project_title,
          d.name AS domain_name,
          sh.student_name,
          sh.roll_number,
          sh.department,
          sh.action,
          sh.performed_by,
          sh.created_at
        FROM selection_history sh
        INNER JOIN projects p ON p.id = sh.project_id
        INNER JOIN domains d ON d.id = p.domain_id
        ORDER BY sh.created_at DESC, sh.id DESC
        LIMIT 100
      `);

      return res.json({ selections, history });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * PATCH /api/admin/projects/:id/selection
   * Correct an incorrectly entered student name on a locked project.
   */
  async function updateSelectionName(req, res, next) {
    const projectId = parsePositiveInt(req.params.id);
    if (!projectId) {
      return res.status(400).json({ error: 'Invalid project ID.' });
    }

    const nameValidation = validateStudentName(req.body?.studentName);
    if (!nameValidation.valid) {
      return res.status(400).json({ error: nameValidation.error });
    }
    const studentName = nameValidation.value;

    let validatedRollNumber;
    if (req.body?.rollNumber !== undefined) {
      const rollValidation = validateRollNumber(req.body.rollNumber);
      if (!rollValidation.valid) {
        return res.status(400).json({ error: rollValidation.error });
      }
      validatedRollNumber = rollValidation.value;
    }

    let validatedDepartment;
    if (req.body?.department !== undefined) {
      const deptValidation = validateDepartment(req.body.department);
      if (!deptValidation.valid) {
        return res.status(400).json({ error: deptValidation.error });
      }
      validatedDepartment = deptValidation.value;
    }

    const adminUsername = req.session.admin.username;

    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();

      const [existingRows] = await connection.query(
        'SELECT id, status, selected_by, selected_roll_number, selected_department FROM projects WHERE id = ? FOR UPDATE',
        [projectId]
      );

      if (existingRows.length === 0) {
        await connection.rollback();
        return res.status(404).json({ error: 'Project not found.' });
      }

      const existing = existingRows[0];
      if (existing.status !== 'LOCKED') {
        await connection.rollback();
        return res.status(409).json({
          error: 'Cannot update student details because this project is currently available.'
        });
      }

      const nextRollNumber =
        validatedRollNumber !== undefined ? validatedRollNumber : existing.selected_roll_number;
      const nextDepartment =
        validatedDepartment !== undefined ? validatedDepartment : existing.selected_department;

      const [updateResult] = await connection.query(
        `
        UPDATE projects
        SET selected_by = ?,
            selected_roll_number = ?,
            selected_department = ?
        WHERE id = ? AND status = 'LOCKED'
        `,
        [studentName, nextRollNumber, nextDepartment, projectId]
      );

      if (updateResult.affectedRows === 0) {
        await connection.rollback();
        return res.status(409).json({
          error: 'Cannot update student details because this project is currently available.'
        });
      }

      await connection.query(
        `
        INSERT INTO selection_history (project_id, student_name, roll_number, department, action, performed_by)
        VALUES (?, ?, ?, ?, 'NAME_UPDATED', ?)
        `,
        [projectId, studentName, nextRollNumber || null, nextDepartment || null, adminUsername]
      );

      await connection.commit();

      const [rows] = await pool.query(
        `
        SELECT
          p.id,
          p.project_code,
          p.domain_id,
          d.name AS domain_name,
          p.title,
          p.status,
          p.selected_by,
          p.selected_roll_number,
          p.selected_department,
          p.selected_at
        FROM projects p
        INNER JOIN domains d ON d.id = p.domain_id
        WHERE p.id = ?
        `,
        [projectId]
      );

      return res.json({
        message: 'Student selection details updated successfully.',
        project: rows[0]
      });
    } catch (err) {
      if (connection) {
        try {
          await connection.rollback();
        } catch {
          // ignore
        }
      }
      return next(err);
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }

  /**
   * PATCH /api/admin/projects/:id/unlock
   * Unlock a reserved project, clear current reservation, and record UNLOCKED history.
   */
  async function unlockProject(req, res, next) {
    const projectId = parsePositiveInt(req.params.id);
    if (!projectId) {
      return res.status(400).json({ error: 'Invalid project ID.' });
    }

    const adminUsername = req.session.admin.username;

    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();

      const [existingRows] = await connection.query(
        'SELECT id, status, selected_by, selected_roll_number, selected_department FROM projects WHERE id = ? FOR UPDATE',
        [projectId]
      );

      if (existingRows.length === 0) {
        await connection.rollback();
        return res.status(404).json({ error: 'Project not found.' });
      }

      const existing = existingRows[0];
      if (existing.status !== 'LOCKED') {
        await connection.rollback();
        return res.status(409).json({ error: 'Project is already available.' });
      }

      const previousStudentName = existing.selected_by || 'Unknown Student';
      const previousRollNumber = existing.selected_roll_number || null;
      const previousDepartment = existing.selected_department || null;

      await connection.query(
        `
        UPDATE projects
        SET status = 'AVAILABLE',
            selected_by = NULL,
            selected_roll_number = NULL,
            selected_department = NULL,
            selected_at = NULL
        WHERE id = ? AND status = 'LOCKED'
        `,
        [projectId]
      );

      await connection.query(
        `
        INSERT INTO selection_history (project_id, student_name, roll_number, department, action, performed_by)
        VALUES (?, ?, ?, ?, 'UNLOCKED', ?)
        `,
        [projectId, previousStudentName, previousRollNumber, previousDepartment, adminUsername]
      );

      await connection.commit();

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

      return res.json({
        message: 'Project unlocked and made available again.',
        project: rows[0]
      });
    } catch (err) {
      if (connection) {
        try {
          await connection.rollback();
        } catch {
          // ignore
        }
      }
      return next(err);
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }

  /**
   * GET /api/admin/export
   * Export student selection records as a formula-safe CSV file in IST.
   */
  async function exportSelectionsCsv(req, res, next) {
    try {
      const whereClauses = ["p.status = 'LOCKED'"];
      const params = [];

      if (req.query.domainId && req.query.domainId !== 'ALL') {
        const domainId = parsePositiveInt(String(req.query.domainId));
        if (!domainId) {
          return res.status(400).json({ error: 'Invalid domainId query parameter.' });
        }
        whereClauses.push('p.domain_id = ?');
        params.push(domainId);
      }

      if (req.query.search && String(req.query.search).trim()) {
        const term = `%${String(req.query.search).trim()}%`;
        whereClauses.push(
          '(p.selected_by LIKE ? OR p.selected_roll_number LIKE ? OR p.title LIKE ? OR p.project_code LIKE ?)'
        );
        params.push(term, term, term, term);
      }

      const [rows] = await pool.query(
        `
        SELECT
          p.project_code,
          p.title,
          d.name AS domain_name,
          p.selected_by,
          p.selected_roll_number,
          p.selected_department,
          p.selected_at,
          p.status
        FROM projects p
        INNER JOIN domains d ON d.id = p.domain_id
        WHERE ${whereClauses.join(' AND ')}
        ORDER BY p.selected_at DESC, p.id DESC
        `,
        params
      );

      const csv = buildSelectionsCsv(rows);
      const dateStamp = new Date().toISOString().slice(0, 10);

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="student-project-selections-${dateStamp}.csv"`
      );
      return res.status(200).send(csv);
    } catch (err) {
      return next(err);
    }
  }

  return {
    getDashboard,
    createProject,
    updateProject,
    deleteProject,
    getSelections,
    updateSelectionName,
    unlockProject,
    exportSelectionsCsv
  };
}

module.exports = createAdminProjectController;
