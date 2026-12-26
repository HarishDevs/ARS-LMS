'use strict';
const path = require('path');
const crypto = require('crypto');
const Db = require('../core/db');
const Env = require('../core/env');
const Brand = require('../brand');
const Audit = require('./audit');
const { SimplePdf } = require('./simplepdf');
const { nowStr, todayStr } = require('../core/util');

/** Issue (or renew when the previous one expired) a certificate. The snapshot keeps history stable. */
async function issue(userId, courseId, score = null) {
  const user = await Db.one('SELECT u.name, u.employee_id, d.name AS department FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?', [userId]);
  const course = await Db.one('SELECT title, code, current_version, certificate_validity_days FROM courses WHERE id = ?', [courseId]);
  if (!user || !course) return null;
  const valid = await Db.one('SELECT id FROM certificates WHERE user_id = ? AND course_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at >= ?) AND course_version = ?',
    [userId, courseId, todayStr(), course.current_version]);
  if (valid) return Number(valid.id);
  if (score === null) {
    score = await Db.val('SELECT MAX(t.score_pct) FROM assessment_attempts t JOIN assessments a ON a.id = t.assessment_id WHERE t.user_id = ? AND a.course_id = ? AND t.passed = 1', [userId, courseId]);
  }
  const uid = crypto.randomBytes(8).toString('hex').toUpperCase();
  const expires = course.certificate_validity_days ? todayStr(86400 * Number(course.certificate_validity_days)) : null;
  const id = await Db.insert('certificates', {
    certificate_uid: uid, user_id: userId, course_id: courseId, course_version: course.current_version, score_pct: score,
    issued_at: nowStr(), expires_at: expires,
    snapshot: JSON.stringify({ learner: user.name, employee_id: user.employee_id, department: user.department, course: course.title, course_code: course.code, org: Brand.get('APP_FULL_NAME') }),
  });
  await Audit.log(userId, 'certificate.issued', 'certificate', uid);
  return id;
}

function status(c) {
  if (c.revoked_at) return 'revoked';
  if (c.expires_at && c.expires_at < todayStr()) return 'expired';
  return 'valid';
}

const fmtDate = (s) => {
  const d = new Date(String(s).replace(' ', 'T') + (String(s).length <= 10 ? 'T00:00:00Z' : 'Z'));
  return `${String(d.getUTCDate()).padStart(2, '0')} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

/** Branded A4-landscape certificate: ARS LMS horizontal logo, deep-blue frame, red accent rule. Returns a Buffer. */
function pdf(cert, verifyUrl) {
  const s = (typeof cert.snapshot === 'string' ? JSON.parse(cert.snapshot) : cert.snapshot) || {};
  const deep = [0.0, 0.176, 0.404]; const primary = [0.024, 0.290, 0.596]; const red = [0.898, 0.106, 0.165]; const text = [0.09, 0.17, 0.27];
  const p = new SimplePdf(842, 595);
  p.rect(22, 22, 798, 551, null, deep, 3);
  p.rect(32, 32, 778, 531, null, primary, 0.75);
  const logo = path.join(Env.ROOT, 'public', Brand.get('LOGO_HORIZONTAL'));
  const lw = 330;
  const lh = p.imageFitWidth(logo, (842 - lw) / 2, 595 - 60 - (330 * 475) / 2000, lw) || 0;
  if (lh === 0) p.textCentered(String(Brand.get('APP_NAME')).toUpperCase(), 500, 26, true, deep);
  p.rect(321, 405, 200, 3, red);
  p.textCentered('Certificate of Completion', 365, 34, true, deep);
  p.textCentered('This is to certify that', 330, 14, false, text);
  p.textCentered(String(s.learner || ''), 288, 28, true, primary);
  p.textCentered('has successfully completed the course', 256, 14, false, text);
  p.textCentered(String(s.course || ''), 222, 22, true, deep);
  const score = cert.score_pct !== null && cert.score_pct !== undefined ? '   |   Score ' + String(parseFloat(Number(cert.score_pct).toFixed(1))) + '%' : '';
  const when = 'Completed on ' + fmtDate(cert.issued_at) + score + (cert.expires_at ? '   |   Valid until ' + fmtDate(cert.expires_at) : '');
  p.textCentered(when, 182, 12, false, text);
  p.textCentered('Certificate ID: ' + cert.certificate_uid, 110, 11, true, deep);
  p.textCentered('Verify authenticity: ' + verifyUrl, 92, 9, false, text);
  p.textCentered(Brand.get('APP_FULL_NAME') + '  |  ' + Brand.get('APP_TAGLINE'), 56, 9, false, primary);
  return p.output();
}

module.exports = { issue, status, pdf };
