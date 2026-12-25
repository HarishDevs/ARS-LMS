'use strict';
const fs = require('fs');
const path = require('path');
const Env = require('./env');

const dir = path.join(Env.ROOT, 'storage', 'logs');

function write(level, msg, ctx) {
  const line = `${new Date().toISOString()} [${level}] ${msg} ${ctx && Object.keys(ctx).length ? JSON.stringify(ctx) : ''}\n`;
  // stdout/stderr too: hosting dashboards (GoDaddy Runtime Logs) show only the console, not storage/logs
  (level === 'ERROR' ? console.error : console.log)(line.trim());
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, `app-${new Date().toISOString().slice(0, 10)}.log`), line);
  } catch (_) { /* read-only disk: the console line above is the record */ }
}

module.exports = {
  error: (m, c) => write('ERROR', m, c),
  info: (m, c) => write('INFO', m, c),
};
