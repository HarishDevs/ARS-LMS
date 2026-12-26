'use strict';
const { createRouter } = require('./router');

const A = require('./controllers/auth');
const L = require('./controllers/learner');
const S = require('./controllers/stream');
const P = require('./controllers/api');
const D = require('./controllers/admin/admin');
const C = require('./controllers/admin/course');
const Q = require('./controllers/requests');
const T = require('./controllers/training');
const G = require('./controllers/learning');

/** All routes. POST routes are CSRF-protected by the router. Middleware: guest, auth, perm:x, anyperm:x,y, upload:field. */
function build() {
  const r = createRouter();
  const auth = ['auth'];
  const p = (k) => ['auth', `perm:${k}`];

  // --- public / PWA assets served dynamically from brand config
  r.get('/manifest.webmanifest', L.manifest);
  r.get('/favicon.ico', L.favicon);
  r.get('/apple-touch-icon.png', L.favicon);
  r.get('/offline', L.offline);
  r.get('/verify/{uid}', L.verify);

  // --- authentication
  r.get('/login', A.loginForm, ['guest']);
  r.post('/login', A.login, ['guest']);
  r.get('/login/2fa', A.twoFactorForm, ['guest']);
  r.post('/login/2fa', A.twoFactor, ['guest']);
  r.post('/logout', A.logout);
  r.get('/forgot', A.forgotForm, ['guest']);
  r.post('/forgot', A.forgot, ['guest']);
  r.get('/reset/{token}', A.resetForm, ['guest']);
  r.post('/reset/{token}', A.reset, ['guest']);

  // --- account
  r.get('/account', A.account, auth);
  r.get('/account/password', A.passwordForm, auth);
  r.post('/account/password', A.password, auth);
  r.post('/account/sessions/{id}/revoke', A.revokeSession, auth);
  r.post('/account/2fa/setup', A.twoFactorSetup, auth);
  r.post('/account/2fa/enable', A.twoFactorEnable, auth);
  r.post('/account/2fa/disable', A.twoFactorDisable, auth);

  // --- learner portal
  r.get('/', L.dashboard, auth);
  r.get('/courses', L.catalog, auth);
  r.get('/course/{id}', L.course, auth);
  r.post('/course/{id}/feedback', L.feedback, auth);
  r.get('/lesson/{id}', L.lesson, auth);
  r.get('/resource/{id}', L.resource, auth);
  r.get('/thumb/{kind}/{id}', L.thumb, auth);
  r.post('/lesson/{id}/complete', L.lessonComplete, auth);
  r.get('/certificates', L.certificates, auth);
  r.get('/certificate/{uid}.pdf', L.certificatePdf, auth);
  r.get('/notifications', L.notifications, auth);
  r.post('/notifications/read', L.notificationsRead, auth);
  r.get('/assessment/{id}', L.assessmentIntro, auth);
  r.post('/assessment/{id}/start', L.assessmentStart, auth);
  r.get('/attempt/{id}', L.attempt, auth);
  r.post('/attempt/{id}/submit', L.attemptSubmit, auth);
  r.get('/attempt/{id}/result', L.attemptResult, auth);

  // --- course requests (who may act on one is decided per request in services/requests)
  r.get('/requests', Q.list, auth);
  r.get('/requests/new', Q.form, auth);
  r.post('/requests', Q.save, [...auth, 'upload:file']);
  r.get('/requests/{id}', Q.show, auth);
  r.get('/requests/{id}/edit', Q.form, auth);
  r.post('/requests/{id}', Q.save, [...auth, 'upload:file']);
  r.post('/requests/{id}/action', Q.action, auth);
  r.post('/requests/{id}/proof', Q.proof, [...auth, 'upload:file']);
  r.post('/requests/{id}/documents', Q.document, [...auth, 'upload:file']);
  r.get('/requests/{id}/files/{fid}', Q.download, auth);
  r.get('/team', Q.team, auth);
  r.get('/admin/requests', Q.queue, p('requests.review_hr'));

  // --- HR training
  r.get('/training', T.mine, auth);
  r.get('/training/calendar', T.calendar, auth);
  r.get('/training/{id}', T.show, auth);
  r.post('/training/{id}/feedback', T.feedback, auth);
  r.get('/training/{id}/files/{fid}', T.file, auth);
  r.get('/training/{id}/certificate/{pid}', T.certificate, auth);
  const hr = p('training.manage');
  r.get('/admin/training', T.index, hr);
  r.get('/admin/training/new', T.form, hr);
  r.post('/admin/training', T.save, hr);
  r.get('/admin/training/{id}', T.manage, hr);
  r.get('/admin/training/{id}/edit', T.form, hr);
  r.post('/admin/training/{id}/edit', T.save, hr);
  r.post('/admin/training/{id}/sessions', T.sessionAdd, hr);
  r.post('/admin/training/{id}/sessions/{sid}/delete', T.sessionDelete, hr);
  r.get('/admin/training/{id}/nominate', T.preview, hr);
  r.post('/admin/training/{id}/nominate', T.nominate, hr);
  r.post('/admin/training/{id}/participants/{pid}/remove', T.removeParticipant, hr);
  r.post('/admin/training/{id}/participants/{pid}/complete', T.complete, hr);
  r.post('/admin/training/{id}/participants/{pid}/certificate', T.certificateUpload, [...hr, 'upload:file']);
  r.post('/admin/training/{id}/complete-all', T.completeAll, hr);
  r.get('/admin/training/{id}/attendance/{sid}', T.attendanceForm, hr);
  r.post('/admin/training/{id}/attendance/{sid}', T.attendanceSave, hr);
  r.post('/admin/training/{id}/files', T.fileAdd, [...hr, 'upload:file']);
  r.post('/admin/training/{id}/cancel', T.cancel, hr);
  r.get('/admin/training/{id}/export', T.exportCsv, hr);

  // --- consolidated learning record
  r.get('/learning', G.mine, auth);
  r.get('/people/{id}', G.person, auth);
  r.get('/admin/learning', G.overview, p('learning.view_all'));

  // --- protected streaming (token-authenticated per request; no session cookie required for key/segments)
  r.get('/stream/{token}/index.m3u8', S.playlist);
  r.get('/stream/{token}/key', S.key);
  r.get('/stream/{token}/seg/{file}', S.segment);
  r.get('/stream/{token}/file', S.file);

  // --- JSON API v1
  r.get('/api/v1/me', P.me, auth);
  r.get('/api/v1/courses', P.courses, auth);
  r.post('/api/v1/lessons/{id}/playback', P.playback, auth);
  r.post('/api/v1/playback/{sid}/heartbeat', P.heartbeat, auth);
  r.post('/api/v1/playback/{sid}/end', P.endPlayback, auth);
  r.get('/api/v1/lessons/{id}/captions/{rid}', P.caption, auth);
  r.get('/api/v1/notifications', P.notifications, auth);
  r.post('/api/v1/notifications/read', P.notificationsRead, auth);
  r.post('/api/v1/push/subscribe', P.pushSubscribe, auth);

  // --- admin
  r.get('/admin', D.dashboard, p('reports.view'));

  r.get('/admin/users', D.users, p('users.view'));
  r.get('/admin/users/new', D.userForm, p('users.manage'));
  r.get('/admin/users/import', D.importForm, p('users.import'));
  r.post('/admin/users/import', D.import, [...p('users.import'), 'upload:csv']);
  r.get('/admin/users/import/template', D.importTemplate, p('users.import'));
  r.post('/admin/users', D.userSave, p('users.manage'));
  r.get('/admin/users/{id}', D.userForm, p('users.manage'));
  r.post('/admin/users/{id}', D.userSave, p('users.manage'));
  r.post('/admin/users/{id}/status', D.userStatus, p('users.manage'));
  r.post('/admin/users/{id}/reset-password', D.userResetPassword, p('users.manage'));
  r.post('/admin/users/{id}/revoke-sessions', D.userRevokeSessions, p('users.manage'));
  r.get('/admin/users/{id}/activity', D.userActivity, p('users.view'));

  r.get('/admin/org', D.org, p('org.manage'));
  r.post('/admin/org/{type}', D.orgSave, p('org.manage'));
  r.post('/admin/org/departments/{id}/head', D.departmentHead, p('org.manage'));
  r.post('/admin/org/{type}/{id}/delete', D.orgDelete, p('org.manage'));
  r.get('/admin/groups/{id}', D.group, p('org.manage'));
  r.post('/admin/groups/{id}/members', D.groupMembers, p('org.manage'));

  r.get('/admin/roles', D.roles, p('roles.manage'));
  r.get('/admin/roles/new', D.roleForm, p('roles.manage'));
  r.post('/admin/roles', D.roleSave, p('roles.manage'));
  r.get('/admin/roles/{id}', D.roleForm, p('roles.manage'));
  r.post('/admin/roles/{id}', D.roleSave, p('roles.manage'));
  r.post('/admin/roles/{id}/delete', D.roleDelete, p('roles.manage'));

  r.get('/admin/categories', D.categories, p('courses.edit'));
  r.post('/admin/categories', D.categorySave, p('courses.edit'));
  r.post('/admin/categories/{id}/delete', D.categoryDelete, p('courses.edit'));

  r.get('/admin/settings', D.settings, p('settings.manage'));
  r.post('/admin/settings', D.settingsSave, p('settings.manage'));
  r.get('/admin/audit', D.auditLog, p('audit.view'));
  r.get('/admin/announce', D.announceForm, p('notifications.send'));
  r.post('/admin/announce', D.announce, p('notifications.send'));
  r.get('/admin/reports', D.reports, p('reports.view'));
  r.get('/admin/reports/{name}', D.reports, p('reports.view'));
  r.get('/admin/reports/{name}/export/{format}', D.reportExport, p('reports.export'));
  r.get('/admin/media', D.media, p('media.upload'));
  r.post('/admin/media/{id}/retry', D.mediaRetry, p('media.upload'));

  // courses
  r.get('/admin/courses', C.index, p('courses.view_all'));
  r.get('/admin/courses/new', C.form, p('courses.create'));
  r.post('/admin/courses', C.save, [...p('courses.create'), 'upload:thumbnail']);
  r.get('/admin/courses/{id}', C.editor, p('courses.edit'));
  r.get('/admin/courses/{id}/edit', C.form, p('courses.edit'));
  r.post('/admin/courses/{id}/edit', C.save, [...p('courses.edit'), 'upload:thumbnail']);
  r.post('/admin/courses/{id}/status', C.status, p('courses.edit'));
  r.post('/admin/courses/{id}/version', C.newVersion, p('courses.edit'));
  r.post('/admin/courses/{id}/delete', C.delete, p('courses.delete'));
  r.post('/admin/courses/{id}/modules', C.moduleSave, p('courses.edit'));
  r.post('/admin/courses/{id}/modules/{mid}/delete', C.moduleDelete, p('courses.edit'));
  r.post('/admin/courses/{id}/move/{type}/{item}/{dir}', C.move, p('courses.edit'));
  r.post('/admin/courses/{id}/reorder', C.reorder, p('courses.edit'));
  r.post('/admin/courses/{id}/lessons', C.lessonNew, p('courses.edit'));
  r.get('/admin/lessons/{id}', C.lessonForm, p('courses.edit'));
  r.post('/admin/lessons/{id}', C.lessonSave, p('courses.edit'));
  r.post('/admin/lessons/{id}/video', C.lessonVideo, [...p('media.upload'), 'upload:video']);
  r.post('/admin/lessons/{id}/resources', C.lessonResource, [...p('media.upload'), 'upload:file']);
  r.post('/admin/lessons/{id}/resources/{rid}/delete', C.resourceDelete, p('courses.edit'));
  r.post('/admin/lessons/{id}/delete', C.lessonDelete, p('courses.edit'));

  // access / assignments
  r.get('/admin/courses/{id}/access', C.access, p('assignments.manage'));
  r.post('/admin/courses/{id}/assign', C.assign, p('assignments.manage'));
  r.post('/admin/assignments/{aid}/revoke', C.revoke, p('assignments.manage'));
  r.post('/admin/courses/{id}/rules', C.ruleSave, p('assignments.manage'));
  r.post('/admin/courses/{id}/rules/{rid}/delete', C.ruleDelete, p('assignments.manage'));

  // assessments
  r.get('/admin/courses/{id}/assessments', C.assessments, p('assessments.manage'));
  r.post('/admin/courses/{id}/assessments', C.assessmentSave, p('assessments.manage'));
  r.post('/admin/courses/{id}/assessments/{aid}', C.assessmentUpdate, p('assessments.manage'));
  r.post('/admin/courses/{id}/questions', C.questionSave, p('assessments.manage'));
  r.post('/admin/courses/{id}/questions/{qid}/delete', C.questionDelete, p('assessments.manage'));

  return r.router;
}
module.exports = { build };
