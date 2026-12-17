'use strict';
/** Test/dev helper: create an authenticated session cookie for an existing user (no login controller needed). */
require('../src/core/env').load();
const Db = require('../src/core/db');
const Session = require('../src/core/session');
const { randomHex, sha256hex, nowStr } = require('../src/core/util');

async function cookieFor(email) {
  const u = await Db.one('SELECT id FROM users WHERE email = ?', [email]);
  if (!u) throw new Error('No such user: ' + email);
  const sid = randomHex(32); const csrf = randomHex(32);
  await Db.insert('user_sessions', { user_id: u.id, session_hash: sha256hex(sid), ip_address: '127.0.0.1', user_agent: 'test', last_seen_at: nowStr() });
  return { cookie: `${Session.COOKIE}=${encodeURIComponent(Session.encode({ sid, uid: Number(u.id), csrf }))}`, csrf };
}
module.exports = { cookieFor };
