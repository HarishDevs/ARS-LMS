'use strict';
const mysql = require('mysql2/promise');
const { AsyncLocalStorage } = require('async_hooks');
const Env = require('./env');

/**
 * MySQL access (mirrors the PHP Db class). Rows come back as plain objects; DATETIME/DATE are strings
 * ("YYYY-MM-DD HH:MM:SS", UTC) so the existing SQL and string comparisons keep working unchanged.
 * Db.transaction() pins every query inside the callback to one connection (AsyncLocalStorage).
 */
const als = new AsyncLocalStorage();
let pool = null;

const target = () => ({
  host: Env.get('DB_HOST', '127.0.0.1'), port: Env.int('DB_PORT', 3306), database: Env.get('DB_NAME', 'ars_lms'),
  user: Env.get('DB_USER', ''), password: Env.dbPassword(), charset: 'utf8mb4',
});

/**
 * How to secure the connection. DB_SSL=true: TLS required (certificate checked unless DB_SSL_VERIFY=false).
 * DB_SSL=false: plain. Not set (default, like the MySQL client's "preferred"): TLS if the server offers it,
 * otherwise plain with public-key retrieval, which MySQL 8 caching_sha2_password logins need without TLS.
 */
let securityPromise = null;
function security() {
  if (Env.get('DB_SSL') !== null) return Promise.resolve(Env.bool('DB_SSL') ? { ssl: { rejectUnauthorized: Env.bool('DB_SSL_VERIFY', true) } } : {});
  if (!securityPromise) {
    const ssl = { rejectUnauthorized: false };
    securityPromise = mysql.createConnection({ ...target(), ssl })
      .then(async (c) => { await c.end(); return { ssl }; })
      .catch((e) => {
        if (e.code === 'HANDSHAKE_NO_SSL_SUPPORT') return { allowPublicKeyRetrieval: true };
        securityPromise = null; // unreachable, wrong password...: probe again next time
        throw e;
      });
  }
  return securityPromise;
}

async function getPool() {
  const secure = await security();
  if (!pool) {
    pool = mysql.createPool({
      ...target(),
      ...secure,
      timezone: 'Z',
      dateStrings: true,
      connectionLimit: Env.int('DB_POOL', 8),
      waitForConnections: true,
      queueLimit: 0,
      enableKeepAlive: true,
    });
    pool.on('connection', (c) => c.query("SET time_zone = '+00:00'"));
  }
  return pool;
}

function norm(params) {
  return (params || []).map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
}

async function runner() {
  const store = als.getStore();
  return store ? store.conn : getPool();
}

/** Returns [rows|ResultSetHeader]. */
async function q(sql, params = []) {
  const db = await runner();
  const [res] = await db.query(sql, norm(params));
  return res;
}
const all = async (sql, params = []) => q(sql, params);
async function one(sql, params = []) {
  const rows = await q(sql, params);
  return rows.length ? rows[0] : null;
}
/** First column of the first row, or null. */
async function val(sql, params = []) {
  const r = await one(sql, params);
  if (!r) return null;
  const k = Object.keys(r)[0];
  return r[k];
}
/** Affected rows. */
async function exec(sql, params = []) {
  const res = await q(sql, params);
  return res.affectedRows ?? 0;
}

function assertIdent(s) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw new Error('Illegal identifier: ' + s);
}

async function insert(table, data) {
  assertIdent(table);
  const cols = Object.keys(data);
  cols.forEach(assertIdent);
  const sql = `INSERT INTO \`${table}\` (${cols.map((c) => '`' + c + '`').join(',')}) VALUES (${cols.map(() => '?').join(',')})`;
  const res = await q(sql, cols.map((c) => data[c]));
  return Number(res.insertId);
}

async function update(table, data, where, whereParams = []) {
  assertIdent(table);
  const cols = Object.keys(data);
  cols.forEach(assertIdent);
  return exec(`UPDATE \`${table}\` SET ${cols.map((c) => '`' + c + '` = ?').join(',')} WHERE ${where}`, [...cols.map((c) => data[c]), ...whereParams]);
}

async function transaction(fn) {
  if (als.getStore()) return fn(); // already inside one
  const conn = await (await getPool()).getConnection();
  try {
    await conn.beginTransaction();
    const r = await als.run({ conn }, fn);
    await conn.commit();
    return r;
  } catch (e) {
    try { await conn.rollback(); } catch (_) { /* ignore */ }
    throw e;
  } finally {
    conn.release();
  }
}

/** "?,?,?" for IN lists (at least one placeholder so empty lists stay valid SQL). */
const inList = (values) => new Array(Math.max(1, values.length)).fill('?').join(',');

async function close() {
  if (pool) { await pool.end(); pool = null; }
}

/** A dedicated multi-statement connection (migrations only). */
async function rawConnection() {
  return mysql.createConnection({ ...target(), ...(await security()), multipleStatements: true });
}

module.exports = { q, all, one, val, exec, insert, update, transaction, in: inList, close, getPool, rawConnection };
