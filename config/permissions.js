'use strict';
/**
 * Permission catalogue + default role matrix (seeded by bin/seed.js).
 * Roles stay editable in the UI; only roles.is_super is special-cased in code.
 * permissions: key -> [module, label]; roles: slug -> [name, description, is_super, permission keys]
 */
module.exports = {
  permissions: {
    'users.view': ['users', 'View users'],
    'users.manage': ['users', 'Create/edit/deactivate users (own department scope)'],
    'users.manage_all': ['users', 'Manage users across all departments'],
    'users.import': ['users', 'Bulk import users'],
    'roles.manage': ['roles', 'Manage roles and permission matrix'],
    'org.manage': ['org', 'Manage departments, designations, groups'],
    'courses.view_all': ['courses', 'View all courses (admin list)'],
    'courses.create': ['courses', 'Create courses'],
    'courses.edit': ['courses', 'Edit courses, modules, lessons'],
    'courses.delete': ['courses', 'Delete courses'],
    'courses.publish': ['courses', 'Publish / archive courses'],
    'courses.manage_all': ['courses', 'Preview any course and edit any course'],
    'media.upload': ['media', 'Upload videos and resources'],
    'assignments.manage': ['assignments', 'Assign / revoke course access'],
    'assessments.manage': ['assessments', 'Manage question bank and assessments'],
    'reports.view': ['reports', 'View analytics and reports'],
    'reports.export': ['reports', 'Export reports'],
    'certificates.manage': ['certificates', 'Revoke / reissue certificates'],
    'settings.manage': ['settings', 'Manage system configuration'],
    'audit.view': ['audit', 'View audit logs and login history'],
    'notifications.send': ['notifications', 'Send announcements'],
    'requests.review_hr': ['requests', 'Review course requests and verify certificates (HR)'],
    'training.manage': ['training', 'Schedule training, nominate people and record attendance'],
    'learning.view_all': ['learning', 'View every employee\'s learning record'],
  },
  roles: {
    super_admin: ['Super Admin', 'Full access to everything', true, []],
    lms_admin: ['LMS Administrator', 'Manages users, courses, assignments and reports', false, [
      'users.view', 'users.manage', 'users.manage_all', 'users.import', 'org.manage',
      'courses.view_all', 'courses.create', 'courses.edit', 'courses.delete', 'courses.publish', 'courses.manage_all',
      'media.upload', 'assignments.manage', 'assessments.manage', 'reports.view', 'reports.export',
      'certificates.manage', 'audit.view', 'notifications.send', 'learning.view_all', 'training.manage',
    ]],
    hr: ['HR (Learning & Development)', 'Approves course requests, verifies certificates and runs training', false, [
      'users.view', 'courses.view_all', 'courses.create', 'courses.edit', 'courses.delete', 'courses.publish', 'courses.manage_all', 'media.upload',
      'assignments.manage', 'assessments.manage', 'reports.view', 'reports.export', 'notifications.send',
      'requests.review_hr', 'training.manage', 'learning.view_all',
    ]],
    dept_admin: ['Department Administrator', 'Manages users and assignments within own department', false, [
      'users.view', 'users.manage', 'assignments.manage', 'reports.view', 'reports.export',
    ]],
    trainer: ['Trainer', 'Creates and maintains own courses', false, [
      'courses.view_all', 'courses.create', 'courses.edit', 'media.upload', 'assessments.manage', 'reports.view',
    ]],
    learner: ['Employee / Learner', 'Takes assigned courses', false, []],
    auditor: ['Auditor', 'Read-only access to reports and audit trail', false, [
      'users.view', 'courses.view_all', 'reports.view', 'reports.export', 'audit.view',
    ]],
  },
  settings: {
    'app.name': 'ARS LMS',
    'app.tagline': 'Learn. Certify. Grow.',
    'app.primary_color': '#1d4ed8',
    'app.logo_url': '',
    'app.support_email': '',
    'security.session_timeout_min': '30',
    'security.max_sessions': '3',
    'security.password_min_len': '10',
    'security.login_max_fails': '5',
    'security.login_lock_min': '15',
    'video.max_concurrent': '1',
    'video.token_ttl_sec': '300',
    'video.provider': 'local',
    'video.watermark': '1',
    'upload.max_video_mb': '500',
    'upload.max_resource_mb': '25',
    'audit.retention_days': '365',
    'mail.from_email': 'no-reply@example.com',
    'mail.from_name': 'ARS LMS',
    'notify.due_soon_days': '3',
    'maintenance.enabled': '0',
    'maintenance.message': 'ARS LMS is undergoing maintenance. Please check back shortly.',
    'backup.enabled': '0',
  },
};
