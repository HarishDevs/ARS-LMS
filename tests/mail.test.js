'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Settings = require('../src/services/settings');
const Notifier = require('../src/services/notifier');

test('without SMTP_HOST, mail goes to the hosting email gateway and never sets "from"', async (t) => {
  process.env.MAIL_DISABLED = 'false';
  delete process.env.SMTP_HOST;
  t.mock.method(Settings, 'get', async (k, d) => (k === 'mail.from_email' ? 'hr@ars.test' : d));
  t.mock.method(Settings, 'appName', async () => 'ARS LMS');
  const calls = [];
  let reply = { ok: true, status: 200, json: async () => ({ success: true, messageId: 'm1' }) };
  t.mock.method(global, 'fetch', async (url, opt) => { calls.push([url, JSON.parse(opt.body)]); return reply; });

  assert.equal(await Notifier.mail('a@b.co', 'Hi\r\nBcc: x@y.co', 'Body'), true);
  assert.equal(calls[0][0], 'http://127.0.0.1:2525/api/email/send');
  assert.deepEqual(calls[0][1], { to: ['a@b.co'], subject: 'Hi Bcc: x@y.co', text: 'Body', replyTo: 'hr@ars.test' });

  reply = { ok: false, status: 400, json: async () => ({ success: false, error: 'nope' }) };
  assert.equal(await Notifier.mail('a@b.co', 'Hi', 'Body'), false);
});
