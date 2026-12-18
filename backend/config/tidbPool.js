const { connect } = require('@tidbcloud/serverless');

const ESCAPE_RE = /[\0\b\n\r\t\x1a\\"']/g;
const ESCAPE_MAP = {
  '\0': '\\0',
  '\b': '\\b',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
  '\x1a': '\\Z',
  '\\': '\\\\',
  "'": "\\'",
  '"': '\\"'
};

function escapeSqlString(text) {
  return `'${text.replace(ESCAPE_RE, (ch) => ESCAPE_MAP[ch] || '')}'`;
}

function formatIdentifier(identifier) {
  return String(identifier)
    .split('.')
    .map((part) => `\`${part.replace(/`/g, '``')}\``)
    .join('.');
}

function formatSqlValue(value) {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  if (typeof value === 'number' || typeof value === 'bigint') {
    return Number.isFinite(Number(value)) ? String(value) : 'NULL';
  }
  if (typeof value === 'boolean') {
    return value ? 'TRUE' : 'FALSE';
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return 'NULL';
    }
    return `'${value.toISOString().slice(0, 19).replace('T', ' ')}'`;
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return `0x${Buffer.from(value).toString('hex')}`;
  }
  if (Array.isArray(value)) {
    return value.map(formatSqlValue).join(', ');
  }
  return escapeSqlString(String(value));
}

/**
 * Format SQL containing both ?? (identifier) and ? (value) placeholders
 * while ignoring ? characters inside quoted string or identifier literals.
 */
function formatSql(sql, params = []) {
  const args = Array.isArray(params) ? params : [params];
  if (args.length === 0) {
    return sql;
  }

  let out = '';
  let argIdx = 0;
  let quote = null;

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];

    if (quote) {
      out += ch;
      if (ch === '\\' && quote !== '`' && i + 1 < sql.length) {
        i += 1;
        out += sql[i];
        continue;
      }
      if (ch === quote) {
        if (sql[i + 1] === quote) {
          i += 1;
          out += sql[i];
        } else {
          quote = null;
        }
      }
      continue;
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      continue;
    }

    if (ch === '?' && argIdx < args.length) {
      if (sql[i + 1] === '?') {
        out += formatIdentifier(args[argIdx]);
        argIdx += 1;
        i += 1;
        continue;
      }
      out += formatSqlValue(args[argIdx]);
      argIdx += 1;
      continue;
    }

    out += ch;
  }

  return out;
}

function decodeUtcTimestamp(raw) {
  if (!raw) return null;
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const iso = normalized.endsWith('Z') ? normalized : `${normalized}Z`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Map TiDB serverless HTTP/DatabaseError errors to standard mysql2 error codes
 * expected by controllers and errorHandler.js.
 */
function normalizeTiDbError(err) {
  if (!err || typeof err !== 'object') {
    return err;
  }

  const msg = String(err.message || '');
  const detailCode = err.details?.code ? String(err.details.code) : '';

  if (!err.code) {
    if (detailCode === 'ER_DUP_ENTRY' || /Duplicate entry|\b1062\b/i.test(msg)) {
      err.code = 'ER_DUP_ENTRY';
    } else if (
      detailCode === 'ER_ROW_IS_REFERENCED_2' ||
      /foreign key constraint fails|\b1451\b|\b1452\b/i.test(msg)
    ) {
      err.code = 'ER_ROW_IS_REFERENCED_2';
    } else if (
      err.status === 401 ||
      err.status === 403 ||
      /Access denied|\b1045\b/i.test(msg)
    ) {
      err.code = 'ER_ACCESS_DENIED_ERROR';
    } else if (/Unknown database|\b1049\b/i.test(msg)) {
      err.code = 'ER_BAD_DB_ERROR';
    } else if (
      (typeof err.status === 'number' && err.status >= 500) ||
      err.name === 'TypeError' ||
      /fetch failed|network|timeout|ECONN|ENOTFOUND|ETIMEDOUT/i.test(msg)
    ) {
      err.code = err.cause?.code || 'PROTOCOL_CONNECTION_LOST';
    }
  }

  return err;
}

async function runQuery(executor, sql, params) {
  const args =
    typeof params === 'function' || params === undefined
      ? []
      : Array.isArray(params)
      ? params
      : [params];
  const formattedSql = formatSql(sql, args);

  let result;
  try {
    result = await executor.execute(formattedSql, null, { fullResult: true });
  } catch (err) {
    throw normalizeTiDbError(err);
  }

  const hasFields = result?.types && Object.keys(result.types).length > 0;
  const isQueryStatement = /^\s*(SELECT|SHOW|DESCRIBE|EXPLAIN)\b/i.test(formattedSql);

  if (hasFields || isQueryStatement) {
    return [result?.rows || [], []];
  }

  return [
    {
      affectedRows: result?.rowsAffected ?? 0,
      insertId: result?.lastInsertId != null ? Number(result.lastInsertId) : 0
    },
    []
  ];
}

/**
 * Create a mysql2/promise-compatible pool adapter backed by @tidbcloud/serverless (HTTPS).
 */
function createTiDbServerlessPool(config = {}) {
  const connectionConfig = {
    host: config.host,
    username: config.user,
    password: config.password,
    database: config.database,
    decoders: {
      TIMESTAMP: decodeUtcTimestamp,
      DATETIME: decodeUtcTimestamp
    },
    ...(config.fetch ? { fetch: config.fetch } : {})
  };

  const baseConnection = connect(connectionConfig);

  return {
    driver: 'tidb-serverless',
    pool: {
      config: {
        connectionLimit: config.connectionLimit || 5,
        connectionConfig: {
          host: config.host,
          port: config.port,
          database: config.database,
          timezone: 'Z',
          ssl: { minVersion: 'TLSv1.2' }
        }
      }
    },
    query(sql, params) {
      return runQuery(baseConnection, sql, params);
    },
    execute(sql, params) {
      return runQuery(baseConnection, sql, params);
    },
    async getConnection() {
      let stateful = null;
      let tx = null;
      let released = false;

      async function getStatefulConnection() {
        if (released) {
          throw new Error('Cannot use a released TiDB serverless connection.');
        }
        if (!stateful) {
          try {
            stateful = await baseConnection.persist();
            await runQuery(stateful, "SET time_zone = '+00:00'");
          } catch (err) {
            if (stateful) {
              stateful.close().catch(() => {});
              stateful = null;
            }
            throw normalizeTiDbError(err);
          }
        }
        return stateful;
      }

      async function executeOnActiveSession(sql, params) {
        if (released) {
          throw new Error('Cannot query on a released TiDB serverless connection.');
        }
        if (tx) {
          return runQuery(tx, sql, params);
        }
        const conn = await getStatefulConnection();
        return runQuery(conn, sql, params);
      }

      return {
        query(sql, params) {
          return executeOnActiveSession(sql, params);
        },
        execute(sql, params) {
          return executeOnActiveSession(sql, params);
        },
        async beginTransaction() {
          if (released) {
            throw new Error('Cannot start a transaction on a released connection.');
          }
          if (tx) {
            throw new Error('Transaction already active on this connection.');
          }
          try {
            tx = await baseConnection.begin();
          } catch (err) {
            throw normalizeTiDbError(err);
          }
        },
        async commit() {
          if (!tx) return;
          const activeTx = tx;
          try {
            await activeTx.commit();
          } catch (err) {
            throw normalizeTiDbError(err);
          } finally {
            tx = null;
          }
        },
        async rollback() {
          if (!tx) return;
          const activeTx = tx;
          try {
            await activeTx.rollback();
          } catch (err) {
            throw normalizeTiDbError(err);
          } finally {
            tx = null;
          }
        },
        release() {
          if (released) return;
          released = true;
          if (tx) {
            const danglingTx = tx;
            tx = null;
            danglingTx.rollback().catch(() => {});
          }
          if (stateful) {
            const activeStateful = stateful;
            stateful = null;
            activeStateful.close().catch(() => {});
          }
        }
      };
    },
    on() {
      // No-op for mysql2 pool event compatibility
    },
    async end() {
      // Stateless HTTPS client does not hold persistent TCP sockets
    }
  };
}

module.exports = {
  formatSql,
  decodeUtcTimestamp,
  normalizeTiDbError,
  createTiDbServerlessPool
};
