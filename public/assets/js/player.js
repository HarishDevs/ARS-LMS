/* ARS LMS protected player: requests a playback authorisation, plays HLS (hls.js / native) or token-streamed file,
   shows a dynamic watermark, sends heartbeats (progress + concurrency), resumes position, supports speed/captions/autoplay-next. */
(function () {
  'use strict';
  var root = document.getElementById('player-root'); if (!root) return;
  var BASE = root.dataset.base || '', lessonId = root.dataset.lesson, nextUrl = root.dataset.next || '', csrf = root.dataset.csrf;
  var video = document.getElementById('player'), msg = document.getElementById('player-msg'), msgText = document.getElementById('player-msg-text');
  var wm = document.getElementById('watermark'), session = null, hls = null, lastT = 0, playingSince = 0, accrued = 0, timer = null, wmTimer = null, ended = false, replaying = false;

  function api(path, body) {
    return fetch(BASE + path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, Accept: 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().then(function (j) { j.__status = r.status; return j; }); });
  }
  function show(text, action) {
    msgText.textContent = text; msg.classList.add('show'); msg.classList.remove('loading'); video.parentNode.classList.remove('buffering');
    var b = document.getElementById('player-msg-btn'); b.hidden = !action;
    if (action) { b.textContent = action.label; b.onclick = action.fn; }
  }
  function hide() { msg.classList.remove('show'); }

  // Spinner while the video is fetching data
  ['waiting', 'seeking'].forEach(function (n) { video.addEventListener(n, function () { video.parentNode.classList.add('buffering'); }); });
  ['playing', 'canplay', 'seeked', 'pause', 'ended', 'error'].forEach(function (n) { video.addEventListener(n, function () { video.parentNode.classList.remove('buffering'); }); });

  function start(takeover) {
    hide();
    api('/api/v1/lessons/' + lessonId + '/playback', { takeover: !!takeover }).then(function (j) {
      if (!j.ok) {
        if (j.error && j.error.code === 'playing_elsewhere') return show('This account is already playing a video on another device or tab.', { label: 'Play here instead', fn: function () { start(true); } });
        return show((j.error && j.error.message) || 'Playback is not available.');
      }
      session = j.data; attach(session);
      if (replaying) { replaying = false; video.play().catch(function () {}); }
    }).catch(function () { show('Network error. Check your connection and retry.', { label: 'Retry', fn: function () { start(false); } }); });
  }

  function attach(s) {
    if (s.mode === 'hls') {
      if (window.Hls && window.Hls.isSupported()) {
        hls = new window.Hls({ enableWorker: true });
        hls.on(window.Hls.Events.ERROR, function (_, d) { if (d.fatal) show('Playback error (' + d.details + '). Reload to retry.', { label: 'Retry', fn: function () { start(false); } }); });
        hls.loadSource(s.src); hls.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) { video.src = s.src; }
      else return show('This browser cannot play protected streams. Use a current Chrome, Edge, Firefox or Safari.');
    } else { video.src = s.src; }
    (s.captions || []).forEach(function (c, i) { var t = document.createElement('track'); t.kind = 'subtitles'; t.label = c.label; t.srclang = c.lang; t.src = c.src; if (i === 0) t.default = false; video.appendChild(t); });
    video.addEventListener('loadedmetadata', function once() { if (s.resume_at > 5) video.currentTime = Math.max(0, s.resume_at - 3); video.removeEventListener('loadedmetadata', once); });
    if (s.watermark) { wm.textContent = s.watermark; moveWm(); clearInterval(wmTimer); wmTimer = setInterval(moveWm, 7000); } else wm.hidden = true;
    clearInterval(timer); timer = setInterval(beat, (s.heartbeat_every || 15) * 1000);
  }

  function moveWm() { var w = wm.parentElement; wm.style.top = (6 + Math.random() * 78) + '%'; wm.style.left = (2 + Math.random() * Math.max(5, 100 - (wm.offsetWidth / w.offsetWidth * 100) - 4)) + '%'; }

  function flushPlaying() { if (playingSince) { accrued += Math.round((Date.now() - playingSince) / 1000 * video.playbackRate); playingSince = Date.now(); } }
  function send(event, extra) {
    if (!session) return Promise.resolve();
    flushPlaying(); var delta = Math.min(accrued, 60); accrued -= delta;
    var body = Object.assign({ event: event, position: Math.floor(video.currentTime || 0), delta: delta }, extra || {});
    return api('/api/v1/playback/' + session.session_id + '/heartbeat', body).then(function (j) {
      if (j && j.ok && j.data) {
        var bar = document.getElementById('course-progress'); if (bar && j.data.course) bar.style.width = j.data.course.progress_pct + '%';
        if (j.data.lesson_completed) document.querySelectorAll('[aria-current="true"] .done-mark').forEach(function (m) { m.hidden = false; });
      } else if (j && j.error && j.error.code === 'session_ended') { video.pause(); show('Playback was moved to another device.', { label: 'Play here', fn: function () { start(true); } }); }
    }).catch(function () {});
  }
  function beat() { send('heartbeat'); }

  video.addEventListener('play', function () {
    if (ended) { // the finished session is closed: a replay needs a fresh one
      ended = false; video.pause();
      if (hls) { hls.destroy(); hls = null; }
      Array.prototype.forEach.call(video.querySelectorAll('track'), function (t) { t.remove(); });
      replaying = true;
      return start(true);
    }
    playingSince = Date.now(); send('play');
  });
  video.addEventListener('pause', function () { if (video.ended) return; send('pause'); playingSince = 0; });
  video.addEventListener('seeking', function () { var d = Math.abs(video.currentTime - lastT); if (d > 2) send('seek'); });
  video.addEventListener('timeupdate', function () { lastT = video.currentTime; });
  video.addEventListener('ratechange', function () { send('rate'); });
  video.addEventListener('ended', function () {
    ended = true; playingSince = 0;
    var last = send('ended'); clearInterval(timer); session = null; // nothing more to report for this session
    last.then(function () { if (nextUrl) { show('Lesson complete. Next lesson starting…', { label: 'Go now', fn: function () { location.href = nextUrl; } }); setTimeout(function () { location.href = nextUrl; }, 4000); } else show('Lesson complete. Well done!'); });
  });
  window.addEventListener('pagehide', function () { if (session && navigator.sendBeacon) { try { navigator.sendBeacon(BASE + '/api/v1/playback/' + session.session_id + '/end?_csrf=' + encodeURIComponent(csrf), new Blob(['{}'], { type: 'application/json' })); } catch (e) {} } });
  video.addEventListener('contextmenu', function (e) { e.preventDefault(); }); // deterrence only (D-10): not a security control

  document.querySelectorAll('[data-speed]').forEach(function (b) { b.addEventListener('click', function () { video.playbackRate = parseFloat(b.dataset.speed); document.querySelectorAll('[data-speed]').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); }); });
  start(false);
})();
