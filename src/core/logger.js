'use strict';
const fs = require('fs');
const path = require('path');
const Env = require('./env');

const dir = path.join(Env.ROOT, 'storage', 'logs');

function write(level, msg, ctx) {
  const line = `${new Date().toISOString()} [${level}] ${msg} ${ctx && Object.keys(ctx).length ? JSON.stringify(ctx) : ''}\n`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, `app-${new Date().toISOString().slice(0, 10)}.log`), line);
  } catch (_) {
    console.error(line.trim());
  }
}

module.exports = {
  error: (m, c) => write('ERROR', m, c),
  info: (m, c) => write('INFO', m, c),
};
