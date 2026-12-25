'use strict';
const express = require('express');
const { middleware } = require('./http');

/**
 * Route table helper (mirrors the PHP Router): r.get('/course/{id}', handler, ['auth','perm:courses.edit']).
 * Every POST route gets CSRF protection by default; for uploads the multer step runs BEFORE csrf (the token is a form field).
 */
function createRouter() {
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const conv = (p) => p.replace(/\{([a-z_]+)\}/gi, ':$1');
  const add = (method, pattern, handler, mws = [], isPost = false) => {
    const uploads = mws.filter((m) => m.startsWith('upload:'));
    const rest = mws.filter((m) => !m.startsWith('upload:'));
    // who you are is checked before the server accepts a file
    const chain = [...(uploads.length ? [...rest, ...uploads] : []), ...(isPost ? ['csrf'] : []), ...(uploads.length ? [] : rest)].map((m) => (typeof m === 'string' ? middleware(m) : m));
    router[method](conv(pattern), ...chain, wrap(handler));
  };
  return {
    router,
    get: (p, h, m = []) => add('get', p, h, m),
    post: (p, h, m = []) => add('post', p, h, m, true),
  };
}
module.exports = { createRouter };
