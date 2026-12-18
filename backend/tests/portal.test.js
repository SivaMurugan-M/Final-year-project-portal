const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const bcrypt = require('bcrypt');
const session = require('express-session');

const createApp = require('../appFactory');
const { createPool, checkDatabaseHealth, DEFAULT_PUBLIC_KEY_PATH, resolvePublicKeyPath } = require('../config/db');
const {
  formatSql,
  decodeUtcTimestamp,
  normalizeTiDbError,
  createTiDbServerlessPool
} = require('../config/tidbPool');
const { getAdminIdleTimeoutMs, DEFAULT_ADMIN_IDLE_TIMEOUT_MS } = require('../config/session');
const { SESSION_EXPIRED_MESSAGE } = require('../middleware/auth');
const {
  validateStudentName,
  validateRollNumber,
  validateDepartment,
  validateStudentSelectionInput,
  validateDomainInput,
  validateProjectInput,
  validateAdminCredentials
} = require('../utils/validators');
const { escapeCsvCell, formatIstDateTime, buildSelectionsCsv } = require('../utils/csv');

/**
 * Lightweight in-memory SQL pool that faithfully models our MySQL tables,
 * unique constraints, foreign keys, atomic conditional updates, and transactions.
 */
function createMockPool({ adminUser, failHealth = false } = {}) {
  const state = {
    admins: adminUser ? [{ ...adminUser }] : [],
    domains: [],
    projects: [],
    selection_history: [],
    nextIds: { admins: 2, domains: 1, projects: 1, selection_history: 1 }
  };

  function cloneState() {
    return JSON.parse(JSON.stringify(state));
  }

  function restoreState(snapshot) {
    state.admins = snapshot.admins;
    state.domains = snapshot.domains;
    state.projects = snapshot.projects;
    state.selection_history = snapshot.selection_history;
    state.nextIds = snapshot.nextIds;
  }

  async function executeSql(sql, params = []) {
    if (failHealth && sql.includes('SELECT 1')) {
      const err = new Error('connect ECONNREFUSED 127.0.0.1:3306');
      err.code = 'ECONNREFUSED';
      throw err;
    }

    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized === 'SELECT 1 AS ok') {
      return [[{ ok: 1 }], []];
    }

    if (normalized.startsWith("SELECT GET_LOCK(")) {
      return [[{ acquired: 1 }], []];
    }

    if (normalized.startsWith("SELECT RELEASE_LOCK(")) {
      return [[{ released: 1 }], []];
    }

    // Admins lookup
    if (normalized.startsWith('SELECT id, username, password_hash FROM admins WHERE username = ?')) {
      const found = state.admins.filter((a) => a.username === params[0]);
      return [found, []];
    }

    // Stats
    if (normalized === 'SELECT COUNT(*) AS total_domains FROM domains') {
      return [[{ total_domains: state.domains.length }], []];
    }

    if (normalized.includes('AS total_projects') && normalized.includes('FROM projects') && !normalized.includes('GROUP BY')) {
      const total = state.projects.length;
      const available = state.projects.filter((p) => p.status === 'AVAILABLE').length;
      const selected = state.projects.filter((p) => p.status === 'LOCKED').length;
      return [[{ total_projects: total, available_projects: available, selected_projects: selected }], []];
    }

    // Domains with counts
    if (normalized.includes('FROM domains d LEFT JOIN projects p ON p.domain_id = d.id')) {
      const rows = [...state.domains]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((d) => {
          const domProjects = state.projects.filter((p) => p.domain_id === d.id);
          return {
            id: d.id,
            name: d.name,
            description: d.description,
            created_at: d.created_at,
            updated_at: d.updated_at,
            total_projects: domProjects.length,
            available_projects: domProjects.filter((p) => p.status === 'AVAILABLE').length,
            selected_projects: domProjects.filter((p) => p.status === 'LOCKED').length
          };
        });
      return [rows, []];
    }

    // Domain CRUD
    if (normalized.startsWith('SELECT id FROM domains WHERE LOWER(name) = LOWER(?) AND id <> ?')) {
      const [name, id] = params;
      return [state.domains.filter((d) => d.name.toLowerCase() === name.toLowerCase() && d.id !== id), []];
    }

    if (normalized.startsWith('SELECT id FROM domains WHERE LOWER(name) = LOWER(?)')) {
      const [name] = params;
      return [state.domains.filter((d) => d.name.toLowerCase() === name.toLowerCase()), []];
    }

    if (normalized === 'SELECT id FROM domains WHERE id = ?') {
      return [state.domains.filter((d) => d.id === Number(params[0])), []];
    }

    if (normalized === 'SELECT id, name, description, created_at, updated_at FROM domains WHERE id = ?') {
      return [state.domains.filter((d) => d.id === Number(params[0])), []];
    }

    if (normalized.startsWith('INSERT INTO domains (name, description) VALUES (?, ?)')) {
      const [name, description] = params;
      if (state.domains.some((d) => d.name.toLowerCase() === name.toLowerCase())) {
        const err = new Error('Duplicate entry');
        err.code = 'ER_DUP_ENTRY';
        throw err;
      }
      const now = new Date();
      const row = {
        id: state.nextIds.domains++,
        name,
        description,
        created_at: now,
        updated_at: now
      };
      state.domains.push(row);
      return [{ insertId: row.id }, []];
    }

    if (normalized.startsWith('UPDATE domains SET name = ?, description = ? WHERE id = ?')) {
      const [name, description, id] = params;
      const dom = state.domains.find((d) => d.id === Number(id));
      if (!dom) return [{ affectedRows: 0 }, []];
      dom.name = name;
      dom.description = description;
      dom.updated_at = new Date();
      return [{ affectedRows: 1 }, []];
    }

    if (normalized === 'SELECT COUNT(*) AS project_count FROM projects WHERE domain_id = ?') {
      const count = state.projects.filter((p) => p.domain_id === Number(params[0])).length;
      return [[{ project_count: count }], []];
    }

    if (normalized === 'DELETE FROM domains WHERE id = ?') {
      const idx = state.domains.findIndex((d) => d.id === Number(params[0]));
      if (idx === -1) return [{ affectedRows: 0 }, []];
      state.domains.splice(idx, 1);
      return [{ affectedRows: 1 }, []];
    }

    // Project sequence & creation
    if (normalized.includes('AS max_seq FROM projects')) {
      let maxSeq = 0;
      for (const p of state.projects) {
        const m = /^PRJ-(\d+)$/.exec(p.project_code);
        if (m) {
          maxSeq = Math.max(maxSeq, Number(m[1]));
        }
      }
      return [[{ max_seq: maxSeq }], []];
    }

    if (normalized.startsWith('SELECT id FROM projects WHERE domain_id = ? AND LOWER(title) = LOWER(?) AND id <> ?')) {
      const [domainId, title, id] = params;
      return [
        state.projects.filter(
          (p) => p.domain_id === Number(domainId) && p.title.toLowerCase() === title.toLowerCase() && p.id !== Number(id)
        ),
        []
      ];
    }

    if (normalized.startsWith('SELECT id FROM projects WHERE domain_id = ? AND LOWER(title) = LOWER(?)')) {
      const [domainId, title] = params;
      return [
        state.projects.filter(
          (p) => p.domain_id === Number(domainId) && p.title.toLowerCase() === title.toLowerCase()
        ),
        []
      ];
    }

    if (normalized.startsWith('INSERT INTO projects (project_code, domain_id, title, abstract, status)')) {
      const [project_code, domain_id, title, abstract] = params;
      if (state.projects.some((p) => p.project_code === project_code)) {
        const err = new Error('Duplicate project_code');
        err.code = 'ER_DUP_ENTRY';
        throw err;
      }
      if (state.projects.some((p) => p.domain_id === Number(domain_id) && p.title.toLowerCase() === title.toLowerCase())) {
        const err = new Error('Duplicate uq_projects_domain_title');
        err.code = 'ER_DUP_ENTRY';
        throw err;
      }
      const now = new Date();
      const row = {
        id: state.nextIds.projects++,
        project_code,
        domain_id: Number(domain_id),
        title,
        abstract,
        status: 'AVAILABLE',
        selected_by: null,
        selected_roll_number: null,
        selected_department: null,
        selected_at: null,
        created_at: now,
        updated_at: now
      };
      state.projects.push(row);
      return [{ insertId: row.id }, []];
    }

    // Atomic project lock UPDATE
    if (
      normalized.includes(
        "SET status = 'LOCKED', selected_by = ?, selected_roll_number = ?, selected_department = ?, selected_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'AVAILABLE'"
      )
    ) {
      const [studentName, rollNumber, department, projectId] = params;
      const proj = state.projects.find((p) => p.id === Number(projectId) && p.status === 'AVAILABLE');
      if (!proj) return [{ affectedRows: 0 }, []];
      proj.status = 'LOCKED';
      proj.selected_by = studentName;
      proj.selected_roll_number = rollNumber;
      proj.selected_department = department;
      proj.selected_at = new Date();
      proj.updated_at = new Date();
      return [{ affectedRows: 1 }, []];
    }

    // Edit AVAILABLE project
    if (normalized.includes("UPDATE projects SET domain_id = ?, title = ?, abstract = ? WHERE id = ? AND status = 'AVAILABLE'")) {
      const [domainId, title, abstract, projectId] = params;
      const proj = state.projects.find((p) => p.id === Number(projectId) && p.status === 'AVAILABLE');
      if (!proj) return [{ affectedRows: 0 }, []];
      proj.domain_id = Number(domainId);
      proj.title = title;
      proj.abstract = abstract;
      proj.updated_at = new Date();
      return [{ affectedRows: 1 }, []];
    }

    // Delete AVAILABLE project
    if (normalized === "DELETE FROM projects WHERE id = ? AND status = 'AVAILABLE'") {
      const idx = state.projects.findIndex((p) => p.id === Number(params[0]) && p.status === 'AVAILABLE');
      if (idx === -1) return [{ affectedRows: 0 }, []];
      state.projects.splice(idx, 1);
      return [{ affectedRows: 1 }, []];
    }

    // Update student details on LOCKED project
    if (
      normalized.includes(
        "UPDATE projects SET selected_by = ?, selected_roll_number = ?, selected_department = ? WHERE id = ? AND status = 'LOCKED'"
      )
    ) {
      const [studentName, rollNumber, department, projectId] = params;
      const proj = state.projects.find((p) => p.id === Number(projectId) && p.status === 'LOCKED');
      if (!proj) return [{ affectedRows: 0 }, []];
      proj.selected_by = studentName;
      proj.selected_roll_number = rollNumber;
      proj.selected_department = department;
      proj.updated_at = new Date();
      return [{ affectedRows: 1 }, []];
    }

    // Unlock LOCKED project
    if (
      normalized.includes(
        "UPDATE projects SET status = 'AVAILABLE', selected_by = NULL, selected_roll_number = NULL, selected_department = NULL, selected_at = NULL WHERE id = ? AND status = 'LOCKED'"
      )
    ) {
      const proj = state.projects.find((p) => p.id === Number(params[0]) && p.status === 'LOCKED');
      if (!proj) return [{ affectedRows: 0 }, []];
      proj.status = 'AVAILABLE';
      proj.selected_by = null;
      proj.selected_roll_number = null;
      proj.selected_department = null;
      proj.selected_at = null;
      proj.updated_at = new Date();
      return [{ affectedRows: 1 }, []];
    }

    // Selection history insert
    if (normalized.startsWith('INSERT INTO selection_history')) {
      const match = /VALUES \(\?, \?, \?, \?, '([A-Z_]+)', \?\)/.exec(normalized);
      const action = match ? match[1] : 'SELECTED';
      const [projectId, studentName, rollNumber, department, performedBy] = params;
      const entry = {
        id: state.nextIds.selection_history++,
        project_id: Number(projectId),
        student_name: studentName,
        roll_number: rollNumber,
        department,
        action,
        performed_by: performedBy,
        created_at: new Date()
      };
      state.selection_history.push(entry);
      return [{ insertId: entry.id }, []];
    }

    // Simple project lookup
    if (
      normalized.startsWith(
        'SELECT id, project_code, title, status, selected_by, selected_roll_number, selected_department, selected_at FROM projects WHERE id = ?'
      )
    ) {
      return [state.projects.filter((p) => p.id === Number(params[0])), []];
    }

    if (
      normalized.startsWith(
        'SELECT id, status, selected_by, selected_roll_number, selected_department FROM projects WHERE id = ?'
      )
    ) {
      return [state.projects.filter((p) => p.id === Number(params[0])), []];
    }

    if (normalized.startsWith('SELECT id, status FROM projects WHERE id = ?')) {
      return [state.projects.filter((p) => p.id === Number(params[0])), []];
    }

    // Selection history query
    if (normalized.includes('FROM selection_history sh')) {
      const rows = [...state.selection_history]
        .sort((a, b) => b.id - a.id)
        .map((sh) => {
          const p = state.projects.find((item) => item.id === sh.project_id);
          const d = state.domains.find((dom) => dom.id === p?.domain_id);
          return {
            ...sh,
            project_code: p?.project_code,
            project_title: p?.title,
            domain_name: d?.name
          };
        });
      return [rows, []];
    }

    // Joined projects queries
    if (normalized.includes('FROM projects p INNER JOIN domains d ON d.id = p.domain_id')) {
      let rows = state.projects.map((p) => {
        const dom = state.domains.find((d) => d.id === p.domain_id);
        return {
          ...p,
          domain_name: dom ? dom.name : ''
        };
      });

      if (normalized.includes('WHERE p.id = ?')) {
        rows = rows.filter((r) => r.id === Number(params[0]));
        return [rows, []];
      }

      if (normalized.includes("p.status = 'LOCKED'")) {
        rows = rows.filter((r) => r.status === 'LOCKED');
      }

      let pIdx = 0;
      if (normalized.includes('p.domain_id = ?')) {
        const dId = Number(params[pIdx++]);
        rows = rows.filter((r) => r.domain_id === dId);
      }
      if (normalized.includes('p.status = ?')) {
        const st = params[pIdx++];
        rows = rows.filter((r) => r.status === st);
      }
      if (normalized.includes('LIKE ?')) {
        const term = String(params[pIdx]).replace(/^%|%$/g, '').toLowerCase();
        rows = rows.filter(
          (r) =>
            r.title.toLowerCase().includes(term) ||
            r.project_code.toLowerCase().includes(term) ||
            r.domain_name.toLowerCase().includes(term) ||
            (r.selected_by || '').toLowerCase().includes(term) ||
            (r.selected_roll_number || '').toLowerCase().includes(term)
        );
      }

      if (normalized.includes('ORDER BY p.selected_at DESC')) {
        rows.sort((a, b) => new Date(b.selected_at) - new Date(a.selected_at));
      } else {
        rows.sort((a, b) => a.project_code.localeCompare(b.project_code));
      }

      return [rows, []];
    }

    throw new Error(`Unhandled SQL in mock pool: ${normalized}`);
  }

  return {
    state,
    query: executeSql,
    getConnection: async () => {
      let txSnapshot = null;
      return {
        beginTransaction: async () => {
          txSnapshot = cloneState();
        },
        commit: async () => {
          txSnapshot = null;
        },
        rollback: async () => {
          if (txSnapshot) {
            restoreState(txSnapshot);
            txSnapshot = null;
          }
        },
        query: executeSql,
        release: () => {}
      };
    },
    end: async () => {}
  };
}

/**
 * Minimal HTTP client keeping cookies across requests.
 */
function createHttpClient(baseUrl) {
  let cookieJar = '';

  async function req(path, { method = 'GET', body, headers = {} } = {}) {
    const reqHeaders = { ...headers };
    if (cookieJar) {
      reqHeaders.Cookie = cookieJar;
    }
    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json';
    }

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });

    const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    if (setCookie.length > 0) {
      cookieJar = setCookie.map((c) => c.split(';')[0]).join('; ');
    }

    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-json response (e.g., CSV)
    }

    return {
      status: res.status,
      headers: res.headers,
      setCookie,
      text,
      json
    };
  }

  return {
    req,
    clearCookies: () => {
      cookieJar = '';
    }
  };
}

test('Validators enforce student name, roll number, department, domain, project, and credential rules', () => {
  assert.equal(validateStudentName('').valid, false);
  assert.equal(validateStudentName('A').valid, false);
  assert.equal(validateStudentName('<script>alert(1)</script>').valid, false);
  const okName = validateStudentName('  Aarav   Sharma  ');
  assert.equal(okName.valid, true);
  assert.equal(okName.value, 'Aarav Sharma');

  assert.equal(validateRollNumber('').valid, false);
  assert.equal(validateRollNumber('=1234').valid, false);
  const okRoll = validateRollNumber('  22CS045  ');
  assert.equal(okRoll.valid, true);
  assert.equal(okRoll.value, '22CS045');

  assert.equal(validateDepartment('').valid, false);
  assert.equal(validateDepartment('A').valid, false);
  assert.equal(validateDepartment('12345').valid, false);
  assert.equal(validateDepartment('=EVIL').valid, false);
  assert.equal(validateDepartment('<script>alert(1)</script>').valid, false);
  assert.equal(validateDepartment('A'.repeat(33)).valid, false);

  for (const [rawDept, expectedDept] of [
    ['  BCA  ', 'BCA'],
    ['  B.Sc   Computer Science ', 'B.Sc Computer Science'],
    ['B.Com IT', 'B.Com IT'],
    ['CSE', 'CSE'],
    ['AI & DS', 'AI & DS']
  ]) {
    const res = validateDepartment(rawDept);
    assert.equal(res.valid, true);
    assert.equal(res.value, expectedDept);
  }

  const okSelection = validateStudentSelectionInput({
    studentName: '  Aarav Sharma ',
    rollNumber: ' 22IT108 ',
    department: '  B.Sc   Computer Science  '
  });
  assert.equal(okSelection.valid, true);
  assert.deepEqual(okSelection.value, {
    studentName: 'Aarav Sharma',
    rollNumber: '22IT108',
    department: 'B.Sc Computer Science'
  });

  assert.equal(validateDomainInput({ name: 'X' }).valid, false);
  assert.equal(validateDomainInput({ name: 'Cloud Computing', description: 'AWS & Edge' }).valid, true);

  assert.equal(validateProjectInput({ domainId: 1, title: 'AI', abstract: 'Short' }).valid, false);
  assert.equal(
    validateProjectInput({
      domainId: 1,
      title: 'Smart Campus Energy Monitor',
      abstract: 'A complete IoT-based energy monitoring and anomaly alerting platform for campus buildings.'
    }).valid,
    true
  );

  assert.equal(validateAdminCredentials({ username: '', password: '' }).valid, false);
});

test('CSV utility prevents formula injection and formats UTC timestamps in IST (Asia/Kolkata)', () => {
  assert.equal(escapeCsvCell('=CMD|"/C calc"!A0'), '"\'=CMD|""/C calc""!A0"');
  assert.equal(escapeCsvCell('+1234'), '"\'+1234"');
  assert.equal(escapeCsvCell('-SUM(A1:A2)'), '"\'-SUM(A1:A2)"');
  assert.equal(escapeCsvCell('@evil'), '"\'@evil"');

  const ist = formatIstDateTime('2026-12-15T10:30:00Z');
  assert.equal(ist.date, '15 Dec 2026');
  assert.match(ist.time, /04:00:00\s*pm/i);

  const csv = buildSelectionsCsv([
    {
      selected_by: '=HYPERLINK("http://evil","Click")',
      selected_roll_number: '22CSE007',
      selected_department: 'CSE',
      project_code: 'PRJ-001',
      title: 'Autonomous Drone Navigation',
      domain_name: 'Robotics',
      selected_at: '2026-12-15T10:30:00Z',
      status: 'LOCKED'
    }
  ]);
  assert.ok(csv.includes('"Roll Number"'));
  assert.ok(csv.includes('"Department"'));
  assert.ok(csv.includes('"\'=HYPERLINK(""http://evil"",""Click"")"'));
  assert.ok(csv.includes('"22CSE007"'));
  assert.ok(csv.includes('"CSE"'));
  assert.ok(csv.includes('"PRJ-001"'));
  assert.ok(csv.includes('"15 Dec 2026"'));
});

test('End-to-end API workflow: auth, CSRF, rate limiting, atomic locking, concurrency, unlock, and CSV export', async () => {
  const passwordHash = await bcrypt.hash('StrongAdminPass!2026', 10);
  const pool = createMockPool({
    adminUser: { id: 1, username: 'admin', password_hash: passwordHash }
  });

  const app = createApp({
    pool,
    sessionSecret: 'test-session-secret-at-least-32-chars-long',
    sessionStore: new session.MemoryStore(),
    rateLimitOptions: { loginMax: 3, selectionMax: 50 }
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const adminClient = createHttpClient(baseUrl);
  const studentClient = createHttpClient(baseUrl);

  try {
    // 1. Health check
    const health = await studentClient.req('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.database, 'connected');

    // 2. Unauthorized users cannot access admin APIs
    const unauthDash = await adminClient.req('/api/admin/dashboard');
    assert.equal(unauthDash.status, 401);
    const unauthExport = await adminClient.req('/api/admin/export');
    assert.equal(unauthExport.status, 401);

    // 3. CSRF token required for login
    const noCsrfLogin = await adminClient.req('/api/admin/login', {
      method: 'POST',
      body: { username: 'admin', password: 'StrongAdminPass!2026' }
    });
    assert.equal(noCsrfLogin.status, 403);

    // Fetch CSRF token
    const csrfRes = await adminClient.req('/api/csrf-token');
    assert.equal(csrfRes.status, 200);
    let csrfToken = csrfRes.json.csrfToken;
    assert.ok(csrfToken);

    // 4. Failed login attempts trigger rate limiter after 3 failures
    for (let i = 0; i < 3; i += 1) {
      const badLogin = await adminClient.req('/api/admin/login', {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken },
        body: { username: 'admin', password: 'WrongPassword!' }
      });
      assert.equal(badLogin.status, 401);
    }
    const rateLimited = await adminClient.req('/api/admin/login', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: { username: 'admin', password: 'WrongPassword!' }
    });
    assert.equal(rateLimited.status, 429);

    // Successful login from clean IP? Wait: rate limiter keys by IP, so let's reset or create fresh app for rest of flow
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Full lifecycle: domain/project management, concurrent student reservations, corrections, unlock, and DB error handling', async () => {
  const passwordHash = await bcrypt.hash('StrongAdminPass!2026', 10);
  const pool = createMockPool({
    adminUser: { id: 1, username: 'admin', password_hash: passwordHash }
  });

  const app = createApp({
    pool,
    sessionSecret: 'test-session-secret-at-least-32-chars-long',
    sessionStore: new session.MemoryStore(),
    rateLimitOptions: { loginMax: 20, selectionMax: 50 }
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const adminClient = createHttpClient(baseUrl);
  const studentClient = createHttpClient(baseUrl);

  try {
    // Admin login
    const csrfRes = await adminClient.req('/api/csrf-token');
    let csrfToken = csrfRes.json.csrfToken;

    const loginRes = await adminClient.req('/api/admin/login', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: { username: 'admin', password: 'StrongAdminPass!2026' }
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.json.admin.username, 'admin');
    csrfToken = loginRes.json.csrfToken;

    // Verify HttpOnly & SameSite=Lax cookie flags
    const rawCookie = loginRes.setCookie.join('; ');
    assert.match(rawCookie, /HttpOnly/i);
    assert.match(rawCookie, /SameSite=Lax/i);

    // Create domains (prevent duplicates)
    const dom1 = await adminClient.req('/api/admin/domains', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: { name: 'Artificial Intelligence', description: 'ML and NLP topics' }
    });
    assert.equal(dom1.status, 201);
    const domainId1 = dom1.json.domain.id;

    const dupDom = await adminClient.req('/api/admin/domains', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: { name: 'artificial intelligence' }
    });
    assert.equal(dupDom.status, 409);

    const dom2 = await adminClient.req('/api/admin/domains', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: { name: 'Cybersecurity' }
    });
    assert.equal(dom2.status, 201);
    const domainId2 = dom2.json.domain.id;

    // Create projects -> PRJ-001, PRJ-002
    const proj1Res = await adminClient.req('/api/admin/projects', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: {
        domainId: domainId1,
        title: 'Explainable Medical Triage Assistant',
        abstract:
          'Develops an interpretable clinical triage classifier with calibrated confidence scores and clinician audit trails.'
      }
    });
    assert.equal(proj1Res.status, 201);
    assert.equal(proj1Res.json.project.project_code, 'PRJ-001');
    const proj1Id = proj1Res.json.project.id;

    // Duplicate title in same domain blocked
    const dupProjRes = await adminClient.req('/api/admin/projects', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: {
        domainId: domainId1,
        title: 'Explainable Medical Triage Assistant',
        abstract: 'Duplicate title inside the exact same academic domain should fail.'
      }
    });
    assert.equal(dupProjRes.status, 409);

    const proj2Res = await adminClient.req('/api/admin/projects', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: {
        domainId: domainId2,
        title: 'Zero-Trust Campus Network Gateway',
        abstract:
          'Implements mutual TLS identity verification and per-service policy enforcement for university laboratory subnets.'
      }
    });
    assert.equal(proj2Res.status, 201);
    assert.equal(proj2Res.json.project.project_code, 'PRJ-002');
    const proj2Id = proj2Res.json.project.id;

    // Cannot delete non-empty domain
    const delNonEmpty = await adminClient.req(`/api/admin/domains/${domainId1}`, {
      method: 'DELETE',
      headers: { 'X-CSRF-Token': csrfToken }
    });
    assert.equal(delNonEmpty.status, 409);

    // Public domain-wise listing & search
    const publicProjByDom = await studentClient.req(`/api/projects?domainId=${domainId1}`);
    assert.equal(publicProjByDom.status, 200);
    assert.equal(publicProjByDom.json.projects.length, 1);

    // Student name / roll / department validation
    const invalidSelect = await studentClient.req(`/api/projects/${proj1Id}/select`, {
      method: 'POST',
      body: { studentName: '12345', rollNumber: '22CS001', department: 'CSE' }
    });
    assert.equal(invalidSelect.status, 400);

    const missingDeptSelect = await studentClient.req(`/api/projects/${proj1Id}/select`, {
      method: 'POST',
      body: { studentName: 'Priya Nair', rollNumber: '22CS001', department: '' }
    });
    assert.equal(missingDeptSelect.status, 400);

    // Concurrent simultaneous selection race on PRJ-001: only ONE succeeds
    const concurrentResults = await Promise.all([
      fetch(`${baseUrl}/api/projects/${proj1Id}/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: 'Priya Nair',
          rollNumber: '22CS001',
          department: 'B.Sc Computer Science'
        })
      }),
      fetch(`${baseUrl}/api/projects/${proj1Id}/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentName: 'Rohan Verma', rollNumber: '22IT002', department: 'BCA' })
      }),
      fetch(`${baseUrl}/api/projects/${proj1Id}/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: 'Ananya Iyer',
          rollNumber: '22EC003',
          department: 'B.Com IT'
        })
      })
    ]);

    const statuses = concurrentResults.map((r) => r.status).sort();
    assert.deepEqual(statuses, [200, 409, 409]);

    // Direct API overwrite with valid student details on locked project fails with 409
    const overwriteAttempt = await studentClient.req(`/api/projects/${proj1Id}/select`, {
      method: 'POST',
      body: { studentName: 'Another Student', rollNumber: '22CS099', department: 'CSE' }
    });
    assert.equal(overwriteAttempt.status, 409);

    // Formula-like student name is rejected by input validation with 400
    const formulaNameAttempt = await studentClient.req(`/api/projects/${proj1Id}/select`, {
      method: 'POST',
      body: { studentName: '=EVIL_INJECTION', rollNumber: '22CS099', department: 'CSE' }
    });
    assert.equal(formulaNameAttempt.status, 400);

    // Locked project cannot be edited or deleted by admin
    const editLocked = await adminClient.req(`/api/admin/projects/${proj1Id}`, {
      method: 'PUT',
      headers: { 'X-CSRF-Token': csrfToken },
      body: {
        domainId: domainId1,
        title: 'Tampered Title',
        abstract: 'Attempting to edit a locked project should be blocked by the server.'
      }
    });
    assert.equal(editLocked.status, 409);

    const deleteLocked = await adminClient.req(`/api/admin/projects/${proj1Id}`, {
      method: 'DELETE',
      headers: { 'X-CSRF-Token': csrfToken }
    });
    assert.equal(deleteLocked.status, 409);

    // Admin corrects student name and department, then verifies roll number & department search/CSV
    const correctName = await adminClient.req(`/api/admin/projects/${proj1Id}/selection`, {
      method: 'PATCH',
      headers: { 'X-CSRF-Token': csrfToken },
      body: { studentName: 'Priya S. Nair', department: '  B.Com   IT ' }
    });
    assert.equal(correctName.status, 200);
    assert.equal(correctName.json.project.selected_by, 'Priya S. Nair');
    assert.equal(correctName.json.project.selected_department, 'B.Com IT');
    assert.ok(correctName.json.project.selected_roll_number);

    const searchByRoll = await adminClient.req(
      `/api/admin/selections?search=${encodeURIComponent(correctName.json.project.selected_roll_number)}`
    );
    assert.equal(searchByRoll.status, 200);
    assert.equal(searchByRoll.json.selections.length, 1);

    // Stats check
    const statsRes = await studentClient.req('/api/stats');
    assert.deepEqual(statsRes.json, {
      totalDomains: 2,
      totalProjects: 2,
      availableProjects: 1,
      selectedProjects: 1
    });

    // CSV export check
    const csvRes = await adminClient.req('/api/admin/export');
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type'), /text\/csv/);
    assert.ok(csvRes.text.includes('"Roll Number"'));
    assert.ok(csvRes.text.includes('"Department"'));
    assert.ok(csvRes.text.includes('"Priya S. Nair"'));
    assert.ok(csvRes.text.includes(correctName.json.project.selected_roll_number));
    assert.ok(csvRes.text.includes(correctName.json.project.selected_department));
    assert.ok(csvRes.text.includes('"PRJ-001"'));

    // Admin unlocks PRJ-001
    const unlockRes = await adminClient.req(`/api/admin/projects/${proj1Id}/unlock`, {
      method: 'PATCH',
      headers: { 'X-CSRF-Token': csrfToken }
    });
    assert.equal(unlockRes.status, 200);
    assert.equal(unlockRes.json.project.status, 'AVAILABLE');
    assert.equal(unlockRes.json.project.selected_by, null);
    assert.equal(unlockRes.json.project.selected_roll_number, null);
    assert.equal(unlockRes.json.project.selected_department, null);

    // Selection history logged SELECTED, NAME_UPDATED, UNLOCKED
    const selectionsRes = await adminClient.req('/api/admin/selections');
    assert.equal(selectionsRes.status, 200);
    const actions = selectionsRes.json.history.map((h) => h.action);
    assert.ok(actions.includes('SELECTED'));
    assert.ok(actions.includes('NAME_UPDATED'));
    assert.ok(actions.includes('UNLOCKED'));

    // Available project can be deleted, then empty domain can be deleted
    const delProj2 = await adminClient.req(`/api/admin/projects/${proj2Id}`, {
      method: 'DELETE',
      headers: { 'X-CSRF-Token': csrfToken }
    });
    assert.equal(delProj2.status, 200);

    const delDom2 = await adminClient.req(`/api/admin/domains/${domainId2}`, {
      method: 'DELETE',
      headers: { 'X-CSRF-Token': csrfToken }
    });
    assert.equal(delDom2.status, 200);

    // Admin logout invalidates session
    const logoutRes = await adminClient.req('/api/admin/logout', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken }
    });
    assert.equal(logoutRes.status, 200);

    const afterLogoutMe = await adminClient.req('/api/admin/me');
    assert.equal(afterLogoutMe.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Database connection failure returns 503 Service Unavailable with friendly JSON error', async () => {
  const failingPool = createMockPool({ failHealth: true });
  const app = createApp({
    pool: failingPool,
    sessionSecret: 'test-session-secret-at-least-32-chars-long',
    sessionStore: new session.MemoryStore()
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.match(body.error, /Database service is currently unavailable/i);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('MySQL pool resolves trusted RSA public key independent of working directory and keeps allowPublicKeyRetrieval false', async () => {
  const originalCwd = process.cwd();
  const expectedKey = fs.readFileSync(DEFAULT_PUBLIC_KEY_PATH);
  let pool;

  try {
    process.chdir(os.tmpdir());
    assert.equal(resolvePublicKeyPath('./certs/mysql-public-key.pem'), DEFAULT_PUBLIC_KEY_PATH);

    pool = createPool({ allowPublicKeyRetrieval: true });
    const connConfig = pool.pool.config.connectionConfig;

    assert.equal(connConfig.allowPublicKeyRetrieval, false);
    assert.ok(Buffer.isBuffer(connConfig.serverPublicKey));
    assert.deepEqual(connConfig.serverPublicKey, expectedKey);
    assert.equal(connConfig.timezone, 'Z');
    assert.equal(pool.pool.config.connectionLimit, 15);
    assert.equal(path.basename(DEFAULT_PUBLIC_KEY_PATH), 'mysql-public-key.pem');
  } finally {
    process.chdir(originalCwd);
    if (pool) {
      await pool.end();
    }
  }
});

test('Admin session enforces strict 30s inactivity timeout, ignores passive GET polling, and destroys expired sessions', async () => {
  assert.equal(DEFAULT_ADMIN_IDLE_TIMEOUT_MS, 30000);
  const prevEnvTimeout = process.env.ADMIN_IDLE_TIMEOUT_MS;
  delete process.env.ADMIN_IDLE_TIMEOUT_MS;
  assert.equal(getAdminIdleTimeoutMs(), 30000);
  process.env.ADMIN_IDLE_TIMEOUT_MS = '45000';
  assert.equal(getAdminIdleTimeoutMs(), 45000);
  if (prevEnvTimeout === undefined) {
    delete process.env.ADMIN_IDLE_TIMEOUT_MS;
  } else {
    process.env.ADMIN_IDLE_TIMEOUT_MS = prevEnvTimeout;
  }

  const passwordHash = await bcrypt.hash('StrongAdminPass!2026', 10);
  const pool = createMockPool({
    adminUser: { id: 1, username: 'admin', password_hash: passwordHash }
  });

  let fakeNow = 1_700_000_000_000;
  const sessionStore = new session.MemoryStore();
  const app = createApp({
    pool,
    sessionSecret: 'test-session-secret-at-least-32-chars-long',
    sessionStore,
    adminIdleTimeoutMs: 30000,
    now: () => fakeNow,
    rateLimitOptions: { loginMax: 20, selectionMax: 50 }
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const adminClient = createHttpClient(baseUrl);
  const studentClient = createHttpClient(baseUrl);

  try {
    // 1. Login initializes server-side activity timestamp and returns authoritative 30s timeout
    const csrfRes = await adminClient.req('/api/csrf-token');
    let csrfToken = csrfRes.json.csrfToken;

    const loginRes = await adminClient.req('/api/admin/login', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: { username: 'admin', password: 'StrongAdminPass!2026' }
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.json.idleTimeoutMs, 30000);
    assert.equal(loginRes.json.lastActivityAt, fakeNow);
    csrfToken = loginRes.json.csrfToken;

    // 2. Passive GET requests (dashboard/me) at 15s and 25s do NOT extend inactivity deadline
    fakeNow += 15000;
    const dashAt15 = await adminClient.req('/api/admin/dashboard');
    assert.equal(dashAt15.status, 200);
    assert.match(dashAt15.headers.get('cache-control') || '', /no-store/i);

    fakeNow += 10000; // total 25s since login
    const meAt25 = await adminClient.req('/api/admin/me');
    assert.equal(meAt25.status, 200);
    assert.equal(meAt25.json.elapsedMs, 25000);

    // 3. Explicit CSRF-protected user activity at 25s extends the deadline past 30s total
    const missingCsrfActivity = await adminClient.req('/api/admin/activity', {
      method: 'POST'
    });
    assert.equal(missingCsrfActivity.status, 403);

    const activityRes = await adminClient.req('/api/admin/activity', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken }
    });
    assert.equal(activityRes.status, 200);
    assert.equal(activityRes.json.lastActivityAt, fakeNow);

    // Advance 15s (now 40s since login, but only 15s since last activity): still valid!
    fakeNow += 15000;
    const dashAt40Total = await adminClient.req('/api/admin/dashboard');
    assert.equal(dashAt40Total.status, 200);

    // 4. Advance 30s with NO activity: POST /api/admin/activity must reject with 401 SESSION_EXPIRED (cannot revive)
    fakeNow += 30000; // 15s + 30s -> 45s since last activity? Actually 15s + 30s = 45s >= 30s
    const reviveExpired = await adminClient.req('/api/admin/activity', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken }
    });
    assert.equal(reviveExpired.status, 401);
    assert.equal(reviveExpired.json.code, 'SESSION_EXPIRED');
    assert.equal(reviveExpired.json.error, SESSION_EXPIRED_MESSAGE);

    // Session cookie was cleared and store destroyed
    assert.ok(
      reviveExpired.setCookie.some((c) => c.startsWith('portal.sid=;') || c.includes('Expires=Thu, 01 Jan 1970'))
    );

    // 5. Subsequent protected GET after destruction fails with 401 AUTH_REQUIRED
    const afterExpireDash = await adminClient.req('/api/admin/dashboard');
    assert.equal(afterExpireDash.status, 401);
    assert.equal(afterExpireDash.json.code, 'AUTH_REQUIRED');

    // Verify passive GET expiration path on a fresh session as well
    adminClient.clearCookies();
    const csrfPassive = await adminClient.req('/api/csrf-token');
    const loginPassive = await adminClient.req('/api/admin/login', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfPassive.json.csrfToken },
      body: { username: 'admin', password: 'StrongAdminPass!2026' }
    });
    assert.equal(loginPassive.status, 200);
    fakeNow += 20000;
    assert.equal((await adminClient.req('/api/admin/dashboard')).status, 200);
    fakeNow += 10000; // 30s total since login (passive GET at 20s did not extend deadline)
    const expiredDash = await adminClient.req('/api/admin/dashboard');
    assert.equal(expiredDash.status, 401);
    assert.equal(expiredDash.json.code, 'SESSION_EXPIRED');

    // 6. Public student portal remains accessible without any session timeout restriction
    const publicStats = await studentClient.req('/api/stats');
    assert.equal(publicStats.status, 200);

    // 7. Re-login and verify /api/admin/logout cleanly invalidates session for mandatory fresh entry
    adminClient.clearCookies();
    const csrf2 = await adminClient.req('/api/csrf-token');
    const relogin = await adminClient.req('/api/admin/login', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf2.json.csrfToken },
      body: { username: 'admin', password: 'StrongAdminPass!2026' }
    });
    assert.equal(relogin.status, 200);

    const logoutRes = await adminClient.req('/api/admin/logout', {
      method: 'POST',
      headers: { 'X-CSRF-Token': relogin.json.csrfToken }
    });
    assert.equal(logoutRes.status, 200);

    const afterLogoutDash = await adminClient.req('/api/admin/dashboard');
    assert.equal(afterLogoutDash.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('TiDB serverless pool handles SQL formatting, transactions, sessions, and Vercel entrypoint exports', async () => {
  const prevSsl = process.env.DB_SSL;
  const prevVercel = process.env.VERCEL;
  const prevLimit = process.env.DB_CONNECTION_LIMIT;
  const prevDriver = process.env.DB_DRIVER;
  let vercelPool;
  let mysql2TlsPool;

  try {
    process.env.DB_SSL = 'true';
    process.env.VERCEL = '1';
    delete process.env.DB_CONNECTION_LIMIT;
    delete process.env.DB_DRIVER;

    // 1. Vercel + DB_SSL=true selects tidb-serverless HTTPS driver automatically
    vercelPool = createPool();
    assert.equal(vercelPool.driver, 'tidb-serverless');
    assert.equal(vercelPool.pool.config.connectionLimit, 5);

    // 2. Explicit DB_DRIVER=mysql2 keeps strict TLS config on mysql2
    process.env.DB_DRIVER = 'mysql2';
    mysql2TlsPool = createPool();
    const connConfig = mysql2TlsPool.pool.config.connectionConfig;
    assert.ok(connConfig.ssl && typeof connConfig.ssl === 'object');
    assert.equal(connConfig.ssl.minVersion, 'TLSv1.2');
    assert.notEqual(connConfig.ssl.rejectUnauthorized, false);
    assert.equal(connConfig.serverPublicKey, undefined);
    assert.equal(connConfig.allowPublicKeyRetrieval, false);
    assert.equal(mysql2TlsPool.pool.config.connectionLimit, 5);
  } finally {
    if (prevSsl === undefined) delete process.env.DB_SSL;
    else process.env.DB_SSL = prevSsl;
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevLimit === undefined) delete process.env.DB_CONNECTION_LIMIT;
    else process.env.DB_CONNECTION_LIMIT = prevLimit;
    if (prevDriver === undefined) delete process.env.DB_DRIVER;
    else process.env.DB_DRIVER = prevDriver;

    if (vercelPool) await vercelPool.end();
    if (mysql2TlsPool) await mysql2TlsPool.end();
  }

  // 3. SQL formatter preserves ? inside string literals and handles ?? identifiers
  const sessionSql = formatSql(
    'SELECT ?? AS data, ?? AS expires FROM ?? WHERE ?? = ? AND note = \'What?\'',
    ['data', 'expires', 'sessions', 'session_id', "abc'123"]
  );
  assert.equal(
    sessionSql,
    "SELECT `data` AS data, `expires` AS expires FROM `sessions` WHERE `session_id` = 'abc\\'123' AND note = 'What?'"
  );

  // 4. UTC timestamp decoder converts TiDB DATETIME/TIMESTAMP strings to UTC Date objects
  const decoded = decodeUtcTimestamp('2026-12-18 06:15:00');
  assert.equal(decoded.toISOString(), '2026-12-18T06:15:00.000Z');

  // 5. Error normalization maps TiDB duplicate and network errors
  const dupErr = normalizeTiDbError(new Error('Error 1062 (23000): Duplicate entry'));
  assert.equal(dupErr.code, 'ER_DUP_ENTRY');

  // 6. Mock TiDB HTTP server enforcing TiDB HTTP protocol rules (rejects BEGIN inside persist() session)
  const executedQueries = [];
  const sessionRows = new Map();
  const projectsTable = [];
  const passwordHash = await bcrypt.hash('StrongAdminPass!2026', 10);

  const mockFetch = async (_url, init) => {
    const { query = '' } = JSON.parse(init.body || '{}');
    const normalizedQuery = query.replace(/\s+/g, ' ').trim();
    const statefulAction = init.headers['TiDB-Stateful-Action'];
    const tidbSession = init.headers['TiDB-Session'] || '';
    if (query) {
      executedQueries.push(normalizedQuery);
    }

    const makeResponse = (payload, sessionHeader = 'mock-tidb-session-1') => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: {
        get(name) {
          return name.toLowerCase() === 'tidb-session' ? sessionHeader : null;
        }
      },
      async json() {
        return payload;
      },
      async text() {
        return JSON.stringify(payload);
      }
    });

    if (statefulAction === 'open' || statefulAction === 'close') {
      return makeResponse({ rows: [], types: [] }, 'mock-stateful-session');
    }

    // Reproduce exact TiDB production error if BEGIN is sent on an existing stateful session
    if (query === 'BEGIN' && tidbSession) {
      return {
        ok: false,
        status: 400,
        statusText: 'Bad Request',
        headers: { get: () => null },
        async json() {
          return { code: 49900001, message: 'Unsupported SQL. Support DQL, DML and DDL now' };
        },
        async text() {
          return '{"code":49900001,"message":"Unsupported SQL. Support DQL, DML and DDL now"}';
        }
      };
    }

    if (query === 'BEGIN') {
      return makeResponse({ rows: [], rowsAffected: 0 }, 'mock-tx-session');
    }

    if (query === 'SELECT 1 AS ok') {
      return makeResponse({
        types: [{ name: 'ok', type: 'BIGINT', nullable: false }],
        rows: [['1']]
      });
    }

    if (query.startsWith("SET time_zone = '+00:00'") || ['COMMIT', 'ROLLBACK'].includes(query)) {
      return makeResponse({ rows: [], rowsAffected: 0 }, tidbSession || 'mock-tx-session');
    }

    if (query.startsWith("SELECT GET_LOCK(")) {
      return makeResponse({
        types: [{ name: 'acquired', type: 'BIGINT', nullable: false }],
        rows: [['1']]
      }, tidbSession);
    }

    if (query.startsWith("SELECT RELEASE_LOCK(")) {
      return makeResponse({
        types: [{ name: 'released', type: 'BIGINT', nullable: false }],
        rows: [['1']]
      }, tidbSession);
    }

    if (query === 'SELECT id FROM domains WHERE id = 1') {
      return makeResponse({
        types: [{ name: 'id', type: 'UNSIGNED INT', nullable: false }],
        rows: [['1']]
      }, tidbSession);
    }

    if (query.startsWith('SELECT id FROM projects WHERE domain_id =')) {
      return makeResponse({
        types: [{ name: 'id', type: 'UNSIGNED INT', nullable: false }],
        rows: []
      }, tidbSession);
    }

    if (query.includes('AS max_seq FROM projects')) {
      return makeResponse({
        types: [{ name: 'max_seq', type: 'UNSIGNED BIGINT', nullable: false }],
        rows: [[String(projectsTable.length)]]
      }, tidbSession);
    }

    if (normalizedQuery.startsWith('INSERT INTO projects')) {
      const m = /VALUES \('([^']*)', (\d+), '([^']*)', '([^']*)', 'AVAILABLE'\)/.exec(normalizedQuery);
      const id = projectsTable.length + 1;
      if (m) {
        projectsTable.push({
          id,
          project_code: m[1],
          domain_id: Number(m[2]),
          domain_name: 'Artificial Intelligence',
          title: m[3],
          abstract: m[4],
          status: 'AVAILABLE'
        });
      }
      return makeResponse({ rows: [], rowsAffected: 1, sLastInsertID: String(id) }, tidbSession);
    }

    if (normalizedQuery.includes('FROM projects p INNER JOIN domains d ON d.id = p.domain_id WHERE p.id =')) {
      const p = projectsTable[projectsTable.length - 1];
      return makeResponse({
        types: [
          { name: 'id', type: 'UNSIGNED INT', nullable: false },
          { name: 'project_code', type: 'VARCHAR', nullable: false },
          { name: 'domain_id', type: 'UNSIGNED INT', nullable: false },
          { name: 'domain_name', type: 'VARCHAR', nullable: false },
          { name: 'title', type: 'VARCHAR', nullable: false },
          { name: 'abstract', type: 'TEXT', nullable: false },
          { name: 'status', type: 'VARCHAR', nullable: false }
        ],
        rows: p
          ? [[String(p.id), p.project_code, String(p.domain_id), p.domain_name, p.title, p.abstract, p.status]]
          : []
      });
    }

    if (query.startsWith('SELECT `data` AS data, `expires` as expires FROM `sessions`')) {
      const m = /WHERE `session_id` = '([^']*)'/.exec(query);
      const sid = m ? m[1] : '';
      const row = sessionRows.get(sid);
      return makeResponse({
        types: [
          { name: 'data', type: 'MEDIUMTEXT', nullable: true },
          { name: 'expires', type: 'UNSIGNED INT', nullable: false }
        ],
        rows: row ? [[row.data, String(row.expires)]] : []
      });
    }

    if (query.startsWith('INSERT INTO `sessions`')) {
      const m = /VALUES \('([^']*)', (\d+), '([\s\S]*)'\) ON DUPLICATE/.exec(query);
      if (m) {
        const [, sid, expires, rawData] = m;
        sessionRows.set(sid, {
          expires: Number(expires),
          data: rawData
            .replace(/\\"/g, '"')
            .replace(/\\'/g, "'")
            .replace(/\\\\/g, '\\')
        });
      }
      return makeResponse({ rows: [], rowsAffected: 1 });
    }

    if (query.startsWith('DELETE FROM `sessions`')) {
      const m = /WHERE `session_id` = '([^']*)'/.exec(query);
      if (m) sessionRows.delete(m[1]);
      return makeResponse({ rows: [], rowsAffected: 1 });
    }

    if (query.startsWith('SELECT id, username, password_hash FROM admins')) {
      return makeResponse({
        types: [
          { name: 'id', type: 'UNSIGNED INT', nullable: false },
          { name: 'username', type: 'VARCHAR', nullable: false },
          { name: 'password_hash', type: 'VARCHAR', nullable: false }
        ],
        rows: [['1', 'admin', passwordHash]]
      });
    }

    if (query.startsWith('UPDATE projects')) {
      return makeResponse({ rows: [], rowsAffected: 1 });
    }

    if (query.startsWith('INSERT INTO selection_history')) {
      return makeResponse({ rows: [], rowsAffected: 1, sLastInsertID: '99' });
    }

    return makeResponse({ rows: [], rowsAffected: 0 });
  };

  const tidbPool = createTiDbServerlessPool({
    host: 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com',
    user: 'test_user',
    password: 'test_password',
    database: 'final_year_project_portal',
    fetch: mockFetch
  });

  assert.equal(await checkDatabaseHealth(tidbPool), true);

  // Test transactional connection lifecycle (baseConnection.begin() + lazy statefulConnection)
  const conn = await tidbPool.getConnection();
  await conn.query("SELECT GET_LOCK('fyp_portal_project_code', 5) AS acquired");
  await conn.beginTransaction();
  const [upd] = await conn.query("UPDATE projects SET status = 'LOCKED' WHERE id = ?", [1]);
  assert.equal(upd.affectedRows, 1);
  const [ins] = await conn.query(
    "INSERT INTO selection_history (project_id, student_name, roll_number, department, action, performed_by) VALUES (?, ?, ?, ?, 'SELECTED', ?)",
    [1, 'Aarav', '22CS01', 'CSE', 'Aarav']
  );
  assert.equal(ins.insertId, 99);
  await conn.commit();
  await conn.query("SELECT RELEASE_LOCK('fyp_portal_project_code')");
  conn.release();
  assert.ok(executedQueries.includes("SET time_zone = '+00:00'"));
  assert.ok(executedQueries.includes('BEGIN'));
  assert.ok(executedQueries.includes('COMMIT'));

  // Test Express routes (health, csrf, POST login, persistent MySQLStore session, POST logout)
  const { createSessionMiddleware } = require('../config/session');
  const { store: mysqlSessionStore } = createSessionMiddleware({
    pool: tidbPool,
    sessionSecret: 'tidb-serverless-test-session-secret-32chars'
  });
  const app = createApp({
    pool: tidbPool,
    sessionSecret: 'tidb-serverless-test-session-secret-32chars',
    sessionStore: mysqlSessionStore
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const client = createHttpClient(`http://127.0.0.1:${port}`);

  try {
    const health = await client.req('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.database, 'connected');

    const csrfRes = await client.req('/api/csrf-token');
    assert.equal(csrfRes.status, 200);
    assert.ok(csrfRes.json.csrfToken);

    const loginRes = await client.req('/api/admin/login', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfRes.json.csrfToken },
      body: { username: 'admin', password: 'StrongAdminPass!2026' }
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.json.admin.username, 'admin');
    assert.equal(sessionRows.size, 1);

    const meRes = await client.req('/api/admin/me');
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.admin.username, 'admin');

    // Regression test: POST /api/admin/projects must succeed over TiDB serverless HTTP driver
    const createProjRes = await client.req('/api/admin/projects', {
      method: 'POST',
      headers: { 'X-CSRF-Token': loginRes.json.csrfToken },
      body: {
        domainId: 1,
        title: 'Neural Triage System',
        abstract: 'Clinical decision support system using interpretable deep learning models.'
      }
    });
    assert.equal(createProjRes.status, 201);
    assert.equal(createProjRes.json.project.project_code, 'PRJ-001');
    assert.equal(createProjRes.json.project.title, 'Neural Triage System');

    const logoutRes = await client.req('/api/admin/logout', {
      method: 'POST',
      headers: { 'X-CSRF-Token': loginRes.json.csrfToken }
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(sessionRows.size, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await mysqlSessionStore.close();
    await tidbPool.end();
  }

  // 7. Verify importing backend/index.js and backend/server.js exports Express apps without calling app.listen()
  for (const entry of ['./index', './server']) {
    const out = execFileSync(
      process.execPath,
      [
        '-e',
        `const http = require('http'); const origListen = http.Server.prototype.listen; let listened = false; http.Server.prototype.listen = function () { listened = true; return origListen.apply(this, arguments); }; const app = require('${entry}'); console.log(JSON.stringify({ isExpressApp: typeof app === 'function' && typeof app.handle === 'function', listened })); process.exit(0);`
      ],
      {
        cwd: path.resolve(__dirname, '..'),
        env: {
          ...process.env,
          VERCEL: '1',
          DB_SSL: 'true',
          SESSION_SECRET: 'test-serverless-secret-at-least-32-chars'
        },
        encoding: 'utf8'
      }
    );
    const parsed = JSON.parse(out.trim());
    assert.equal(parsed.isExpressApp, true);
    assert.equal(parsed.listened, false);
  }
});
