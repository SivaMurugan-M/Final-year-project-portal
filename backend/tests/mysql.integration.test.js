const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const bcrypt = require('bcrypt');

const {
  createPool,
  checkDatabaseHealth,
  loadServerPublicKey
} = require('../config/db');
const createApp = require('../appFactory');

const TEST_DB_NAME = process.env.TEST_DB_NAME || '';
const TEST_DB_PASSWORD = process.env.TEST_DB_PASSWORD || '';
const TEST_DB_PUBLIC_KEY_PATH =
  process.env.TEST_DB_PUBLIC_KEY_PATH || process.env.DB_PUBLIC_KEY_PATH || '';

const canRunLiveMysql = Boolean(
  TEST_DB_NAME && TEST_DB_PASSWORD && TEST_DB_NAME !== 'final_year_project_portal'
);

test(
  'Live MySQL integration & atomic concurrency test (dedicated test database only)',
  {
    skip: !canRunLiveMysql
      ? 'Set TEST_DB_NAME (not final_year_project_portal) and TEST_DB_PASSWORD to run live MySQL tests.'
      : false
  },
  async () => {
    const serverPublicKey = loadServerPublicKey(TEST_DB_PUBLIC_KEY_PATH);
    const pool = createPool({
      host: process.env.TEST_DB_HOST || '127.0.0.1',
      port: Number(process.env.TEST_DB_PORT || 3306),
      user: process.env.TEST_DB_USER || 'project_portal_user',
      password: TEST_DB_PASSWORD,
      database: TEST_DB_NAME,
      serverPublicKey,
      allowPublicKeyRetrieval: false
    });

    assert.equal(pool.pool.config.connectionConfig.allowPublicKeyRetrieval, false);
    assert.ok(pool.pool.config.connectionConfig.serverPublicKey);

    await checkDatabaseHealth(pool);

    // Clean test DB tables safely
    await pool.query('DELETE FROM selection_history');
    await pool.query('DELETE FROM projects');
    await pool.query('DELETE FROM domains');
    await pool.query('DELETE FROM admins');
    await pool.query('DELETE FROM sessions');

    const hash = await bcrypt.hash('TestAdminPass!2026', 10);
    await pool.query('INSERT INTO admins (username, password_hash) VALUES (?, ?)', [
      'testadmin',
      hash
    ]);

    const app = createApp({
      pool,
      sessionSecret: 'live-mysql-integration-test-secret-32chars'
    });
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const csrfRes = await fetch(`${baseUrl}/api/csrf-token`);
      const cookie = csrfRes.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
      const { csrfToken } = await csrfRes.json();

      const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie, 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ username: 'testadmin', password: 'TestAdminPass!2026' })
      });
      assert.equal(loginRes.status, 200);
      const authCookie = loginRes.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
      const loginData = await loginRes.json();

      const domRes = await fetch(`${baseUrl}/api/admin/domains`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: authCookie,
          'X-CSRF-Token': loginData.csrfToken
        },
        body: JSON.stringify({ name: 'Cloud Systems' })
      });
      assert.equal(domRes.status, 201);
      const { domain } = await domRes.json();

      const projRes = await fetch(`${baseUrl}/api/admin/projects`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: authCookie,
          'X-CSRF-Token': loginData.csrfToken
        },
        body: JSON.stringify({
          domainId: domain.id,
          title: 'Distributed Log Aggregator',
          abstract: 'High-throughput log ingestion pipeline built for multi-node academic clusters.'
        })
      });
      assert.equal(projRes.status, 201);
      const { project } = await projRes.json();

      const races = await Promise.all(
        [
          { studentName: 'Student One', rollNumber: '22CS001', department: 'CSE' },
          { studentName: 'Student Two', rollNumber: '22IT002', department: 'IT' },
          { studentName: 'Student Three', rollNumber: '22EC003', department: 'ECE' },
          { studentName: 'Student Four', rollNumber: '22CS004', department: 'CSE' }
        ].map((student) =>
          fetch(`${baseUrl}/api/projects/${project.id}/select`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(student)
          })
        )
      );

      const codes = races.map((r) => r.status).sort();
      assert.deepEqual(codes, [200, 409, 409, 409]);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await pool.end();
    }
  }
);
