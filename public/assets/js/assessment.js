/* Assessment timer: counts down to the server deadline and auto-submits. The server remains the authority on expiry. */
(function () {
  'use strict';
  var t = document.getElementById('timer'), form = document.getElementById('attempt-form');
  if (!t || !form) return;
  var deadline = Date.now() + parseInt(t.dataset.left, 10) * 1000; // the server says how long is left; a wrong device clock cannot end the test
  function tick() {
    var left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
    t.textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
    if (left <= 60) t.className = 'badge badge-danger';
    if (left === 0) { clearInterval(iv); form.submit(); }
  }
  var iv = setInterval(tick, 1000); tick();
})();
