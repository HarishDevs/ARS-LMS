'use strict';
/** The consolidated learning record: your own, a team member's, and the company-wide L&D overview. */
const Db = require('../core/db');
const Learning = require('../services/learning');
const Permissions = require('../services/permissions');
const Requests = require('../services/requests');
const Metrics = require('../services/metrics');

const num = (v) => parseInt(v, 10) || 0;
const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');

async function profile(req, res, person, own) {
  const all = await Learning.history(person);
  const f = { source: req.str('source'), state: req.str('state'), category: req.str('category'), from: day(req.str('from')), to: day(req.str('to')) };
  const info = await Db.one('SELECT d.name AS department, g.name AS designation FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN designations g ON g.id = u.designation_id WHERE u.id = ?', [person.id]);
  return res.view('learning/profile', {
    person, own, info, f, items: Learning.filter(all, f), s: Learning.summary(all), SOURCES: Learning.SOURCES, STATES: Learning.STATES,
    categories: [...new Set(all.map((i) => i.category).filter(Boolean))].sort(),
  });
}

module.exports = {
  mine: async (req, res) => profile(req, res, req.user, true),

  person: async (req, res) => {
    const p = await Db.one('SELECT * FROM users WHERE id = ? AND organization_id = ?', [num(req.params.id), req.user.organization_id]);
    const may = p && (Number(p.id) === Number(req.user.id) || Permissions.has(req.perms, 'learning.view_all') || (await Requests.approverFor(p.id)) === Number(req.user.id));
    if (!may) return res.notFound();
    return profile(req, res, p, Number(p.id) === Number(req.user.id));
  },

  overview: async (req, res) => res.admin('learning/overview', {
    title: 'Learning & Development', m: await Metrics.overview(Number(req.user.organization_id || 1)), SOURCES: Learning.SOURCES, q: req.str('q'),
    found: req.str('q') ? await Db.all('SELECT u.id, u.name, u.employee_id, d.name AS department FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.organization_id = ? AND (u.name LIKE ? OR u.employee_id LIKE ?) ORDER BY u.name LIMIT 50',
      [req.user.organization_id, '%' + req.str('q').replace(/[%_]/g, '\\$&') + '%', '%' + req.str('q').replace(/[%_]/g, '\\$&') + '%']) : [],
  }),
};
