'use strict';
const Db = require('../core/db');
const Logger = require('../core/logger');

const ctx = { ip: null }; // set per request by the http layer

async function log(userId, action, entityType = null, entityId = null, details = '', ip = undefined) {
  try {
    await Db.insert('audit_logs', {
      user_id: userId ?? null,
      action: String(action).slice(0, 80),
      entity_type: entityType,
      entity_id: entityId === null || entityId === undefined ? null : String(entityId).slice(0, 40),
      details: details && typeof details === 'object' ? JSON.stringify(details) : (details || ''),
      ip_address: ip !== undefined ? ip : ctx.ip,
    });
  } catch (e) {
    Logger.error('audit_failed', { action, err: e.message });
  }
}
const purge = (days) => Db.exec('DELETE FROM audit_logs WHERE created_at < (UTC_TIMESTAMP() - INTERVAL ? DAY)', [Math.max(30, days)]);

module.exports = { ctx, log, purge };
