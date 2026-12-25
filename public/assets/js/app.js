/* ARS LMS shared behaviour: boot screen, theme, menu, confirm dialogs, toasts, PWA install/update, notification badge. */
(function () {
  'use strict';
  var BASE = document.documentElement.getAttribute('data-base') || '';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  // Boot / loading screen
  var boot = $('#boot');
  function hideBoot() { if (boot) { boot.classList.add('done'); setTimeout(function () { boot.remove(); }, 400); } }
  if (document.readyState !== 'loading') hideBoot(); else document.addEventListener('DOMContentLoaded', hideBoot); // do not wait for images
  setTimeout(hideBoot, 1200);

  // Toasts
  window.toast = function (msg) {
    var box = $('#toasts'); if (!box) return;
    var t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    box.appendChild(t); setTimeout(function () { t.remove(); }, 5000);
  };

  // File uploads: show progress (a large video can take several minutes)
  $$('form[data-upload]').forEach(function (form) {
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var input = $('input[type=file]', form), button = $('button', form), max = +form.getAttribute('data-upload');
      var box = $('.upload-status', form);
      if (!box) {
        box = document.createElement('div'); box.className = 'upload-status'; box.setAttribute('role', 'status');
        box.appendChild(document.createElement('progress')); box.appendChild(document.createElement('p'));
        form.appendChild(box);
      }
      var bar = box.firstChild, text = box.lastChild;
      bar.max = 100; bar.value = 0; bar.style.width = '100%';
      function stop(msg) { text.textContent = msg; button.disabled = false; bar.hidden = true; }
      if (max && input.files[0] && input.files[0].size > max * 1048576) return stop('This file is larger than the ' + max + ' MB limit.');
      var xhr = new XMLHttpRequest();
      xhr.open('POST', form.action);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.setRequestHeader('X-Upload', '1');
      xhr.upload.onprogress = function (e) {
        if (!e.lengthComputable) return;
        var pct = Math.floor(e.loaded / e.total * 100);
        bar.value = pct;
        text.textContent = pct < 100 ? 'Uploading ' + pct + '%. Keep this page open.' : 'Saving the file…';
      };
      xhr.onload = function () {
        var r = null; try { r = JSON.parse(xhr.responseText); } catch (e) {}
        if (r && r.redirect) return location.assign(r.redirect);
        stop('Upload failed (' + xhr.status + '). ' + ((r && r.error && r.error.message) || 'The server did not accept the file.'));
      };
      xhr.onerror = function () { stop('Upload failed: the connection was interrupted. Try again.'); };
      button.disabled = true; bar.hidden = false; text.textContent = 'Starting upload…';
      xhr.send(new FormData(form));
    });
  });

  // Theme toggle
  $$('[data-theme-toggle]').forEach(function (b) {
    b.addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('ars-theme', next); } catch (e) {}
    });
  });

  // Admin mobile menu
  var menu = $('[data-menu]'), side = $('#sidebar');
  if (menu && side) {
    menu.addEventListener('click', function () { side.classList.toggle('open'); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') side.classList.remove('open'); });
    document.addEventListener('click', function (e) { if (side.classList.contains('open') && !side.contains(e.target) && !menu.contains(e.target)) side.classList.remove('open'); });
  }

  // Confirmation dialogs: <form data-confirm="Delete this?">
  document.addEventListener('submit', function (e) {
    var f = e.target, sub = e.submitter, msg = (sub && sub.getAttribute('data-confirm')) || (f.getAttribute && f.getAttribute('data-confirm'));
    if (!msg || f.__confirmed) return;
    e.preventDefault();
    var d = document.createElement('dialog');
    d.innerHTML = '<form method="dialog"><h2></h2><p class="muted">This action cannot be undone.</p><div class="row" style="justify-content:flex-end"><button value="no" class="btn btn-ghost">Cancel</button><button value="yes" class="btn btn-danger">Confirm</button></div></form>';
    d.querySelector('h2').textContent = msg;
    document.body.appendChild(d);
    d.addEventListener('close', function () { if (d.returnValue === 'yes') { f.__confirmed = true; if (f.requestSubmit) f.requestSubmit(sub || undefined); else f.submit(); } d.remove(); });
    d.showModal();
  });

  // CSP-safe replacements for inline handlers
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-back],[data-reload]') : null; if (!t) return;
    e.preventDefault(); if (t.hasAttribute('data-reload')) location.reload(); else history.back();
  });

  // Service worker + update toast
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register(BASE + '/sw.js', { scope: BASE + '/' }).then(function (reg) {
      reg.addEventListener('updatefound', function () {
        var nw = reg.installing; if (!nw) return;
        nw.addEventListener('statechange', function () {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            window.toast('A new version of ARS LMS is available. Reloading…');
            setTimeout(function () { location.reload(); }, 1800);
          }
        });
      });
    }).catch(function () {});
  }

  // Install prompt (Android/desktop) + iOS hint
  var deferred = null, btn = $('#install-btn');
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; if (btn) btn.hidden = false; });
  if (btn) btn.addEventListener('click', function () { if (deferred) { deferred.prompt(); deferred.userChoice.finally(function () { btn.hidden = true; deferred = null; }); } });
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches;
  var hint = $('#ios-install-hint'); if (hint && ios) hint.hidden = false;

  // Notification badge refresh (no caching: API responses are no-store)
  if ($('.topbar') || $('.admin-top')) {
    setInterval(function () {
      if (document.hidden) return;
      fetch(BASE + '/api/v1/notifications', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
          if (!j || !j.ok) return;
          $$('.icon-btn[href$="/notifications"]').forEach(function (a) {
            var d = a.querySelector('.dot');
            if (j.data.unread > 0) { if (!d) { d = document.createElement('span'); d.className = 'dot'; a.appendChild(d); } d.textContent = j.data.unread > 99 ? '99+' : j.data.unread; } else if (d) d.remove();
          });
        }).catch(function () {});
    }, 60000);
  }
})();
