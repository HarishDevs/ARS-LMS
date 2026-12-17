'use strict';
/**
 * View helpers exposed to every EJS template (same names as the PHP helpers.php, so ports stay mechanical).
 * HTML-returning helpers (badge, status_badge, icon, pager, csrf_field, brand_icon, nav_current) return trusted HTML:
 * print them with <%- %>. Everything else is plain text: print with <%= %> (auto-escaped).
 */
const Env = require('./core/env');
const Brand = require('./brand');

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const base_path = () => Env.basePath();
const url = (p = '') => Env.basePath() + '/' + String(p).replace(/^\/+/, '');
const asset = (p) => Brand.pathUrl(p);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Stored UTC datetime/date -> display timezone (APP_TIMEZONE, default Asia/Kolkata). Formats: 'd M Y' (default), 'd M Y, H:i', 'Y-m-d', 'Y-m-d\\TH:i'. */
function fdate(utc, fmt = 'd M Y') {
  if (!utc) return '—';
  try {
    const s = String(utc);
    const d = new Date(s.replace(' ', 'T') + (s.length <= 10 ? 'T00:00:00Z' : 'Z'));
    if (Number.isNaN(d.getTime())) return s;
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: Env.get('APP_TIMEZONE', 'Asia/Kolkata'), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d).reduce((a, p) => { a[p.type] = p.value; return a; }, {});
    const map = { d: parts.day, j: String(+parts.day), m: parts.month, M: MONTHS[+parts.month - 1], Y: parts.year, H: parts.hour, i: parts.minute };
    return fmt.replace(/\\(.)|([djmMYHi])/g, (_, lit, tok) => (lit !== undefined ? lit : map[tok]));
  } catch (_) { return String(utc); }
}
const fdatetime = (utc) => fdate(utc, 'd M Y, H:i');
function fdur(seconds) {
  seconds = parseInt(seconds, 10) || 0;
  if (seconds <= 0) return '—';
  const h = Math.floor(seconds / 3600); const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m` : `${seconds}s`;
}

const badge = (text, tone = 'neutral') => `<span class="badge badge-${e(tone)}">${e(text)}</span>`;
function status_badge(s) {
  s = String(s ?? '');
  let tone = 'neutral';
  if (['published', 'active', 'completed', 'ready', 'valid', 'passed', 'allow'].includes(s)) tone = 'success';
  else if (['draft', 'queued', 'processing', 'in_progress', 'pending', 'not_started'].includes(s)) tone = 'info';
  else if (['archived', 'inactive', 'expired', 'locked'].includes(s)) tone = 'muted';
  else if (['failed', 'revoked', 'overdue', 'deny'].includes(s)) tone = 'danger';
  return badge(s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), tone);
}

/** Inline SVG icon set (no icon font => offline + strict CSP). */
const ICONS = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19a2 2 0 0 1 2-2h13',
  award: 'M12 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM8.5 13.5L7 22l5-3 5 3-1.5-8.5',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M10 20a2 2 0 0 0 4 0',
  user: 'M20 21a8 8 0 0 0-16 0M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  play: 'M6 4l14 8-14 8z',
  chart: 'M3 3v18h18M7 15l4-4 3 3 5-6',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  log: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8',
  check: 'M20 6L9 17l-5-5',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  plus: 'M12 5v14M5 12h14',
  menu: 'M3 6h18M3 12h18M3 18h18',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
};
function icon(name, size = 18) {
  const d = ICONS[name] || ICONS.book;
  return `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
}

function pager(page, pages, base) {
  if (pages <= 1) return '';
  const sep = String(base).includes('?') ? '&' : '?';
  let h = '<nav class="pager" aria-label="Pagination">';
  if (page > 1) h += `<a class="btn btn-ghost btn-sm" href="${e(base + sep + 'page=' + (page - 1))}">‹ Prev</a>`;
  h += `<span class="muted">Page ${page} of ${pages}</span>`;
  if (page < pages) h += `<a class="btn btn-ghost btn-sm" href="${e(base + sep + 'page=' + (page + 1))}">Next ›</a>`;
  return h + '</nav>';
}
/** Escaped text with newlines turned into <br> (PHP nl2br(e($s))). Print with <%- %>. */
const nl2br = (s) => e(s).replace(/\r?\n/g, '<br>');
/** URL query string from an object (skips null/empty). */
const qs = (o) => new URLSearchParams(Object.entries(o || {}).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();
const old = (src, key, def = '') => e((src && src[key]) ?? def);
const brand_icon = (name, size = 132, alt = '') => `<img src="${e(Brand.icon(name))}" width="${size}" height="${size}" alt="${e(alt)}" loading="lazy" decoding="async">`;

/** Per-request helpers (need the request: csrf token, permissions, current path). */
function forRequest(req) {
  const perms = req.perms || { super: false, keys: {} };
  const has = (p) => !!(perms.super || perms.keys[p]);
  return {
    e, url, asset, base_path, fdate, fdatetime, fdur, badge, status_badge, icon, pager, old, brand_icon, nl2br, qs,
    brand: Brand,
    csrf_field: () => `<input type="hidden" name="_csrf" value="${e(req.session && req.session.csrf)}">`,
    csrf_token: () => (req.session && req.session.csrf) || '',
    can: (p) => !!req.user && has(p),
    can_any: (...ps) => !!req.user && ps.some(has),
    app_name: () => req.appName || Brand.get('APP_NAME'),
    nav_current: (p, exact = false) => {
      const cur = '/' + String(req.path || '/').replace(/^\/+|\/+$/g, '');
      const path = '/' + String(p).replace(/^\/+|\/+$/g, '');
      const hit = exact || path === '/' ? cur === path : cur === path || cur.startsWith(path + '/');
      return hit ? ' aria-current="page"' : '';
    },
  };
}

module.exports = { e, forRequest, ICONS, fdate, fdur };
