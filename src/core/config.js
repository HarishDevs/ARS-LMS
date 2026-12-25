'use strict';
const Env = require('./env');

/** Names (never values) of required settings that are missing or unusable. */
function problems() {
  const out = [];
  if (String(Env.get('APP_KEY', '')).length < 32) out.push('APP_KEY (32 or more characters)');
  if (Env.get('APP_ENV') === 'production') {
    for (const k of ['DB_NAME', 'DB_USER', 'DB_PASS']) {
      const v = String(Env.get(k, ''));
      if (!v || v.startsWith('PASTE_')) out.push(k);
    }
  }
  return out;
}

module.exports = { problems };
