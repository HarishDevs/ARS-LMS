'use strict';
const Env = require('./env');

/** Names (never values) of required settings that are missing or unusable. */
function problems() {
  const out = [];
  if (String(Env.get('APP_KEY', '')).length < 32) out.push('APP_KEY (32 or more characters)');
  if (Env.get('APP_ENV') === 'production') {
    for (const k of ['DB_NAME', 'DB_USER']) if (!Env.get(k)) out.push(k);
    if (!Env.dbPassword()) out.push('DB_PASSWORD');
  }
  return out;
}

module.exports = { problems };
