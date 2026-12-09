<?php
declare(strict_types=1);

use ArsLms\Core\{Csrf, Request, Response, Router, Validator, View};
use ArsLms\Services\{Permissions, Scoring, Totp, VideoTokens};

// ---- TOTP (RFC 6238 vectors, secret "12345678901234567890") ----
$secret = Totp::base32Encode('12345678901234567890');
test('totp: base32 round trip', function () use ($secret) {
    eq($secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    eq(Totp::base32Decode($secret), '12345678901234567890');
});
test('totp: RFC 6238 vectors', function () use ($secret) {
    eq(Totp::code($secret, 59), '287082');
    eq(Totp::code($secret, 1111111109), '081804');
    eq(Totp::code($secret, 20000000000), '353130');
});
test('totp: verify accepts +-1 step, rejects far / wrong', function () use ($secret) {
    $c = Totp::code($secret, 1000000);
    truthy(Totp::verify($secret, $c, 1000000 + 30));
    eq(Totp::verify($secret, $c, 1000000 + 300), false);
    eq(Totp::verify($secret, '000000x', 1000000), false);
});

// ---- Video tokens ----
test('tokens: valid token verifies and carries claims', function () {
    $t = VideoTokens::issue(['u' => 5, 'l' => 9, 'p' => 'm3u8'], 'k', 300, 1000);
    $c = VideoTokens::verify($t, 'k', 1100);
    eq($c['u'], 5); eq($c['l'], 9);
});
test('tokens: expired, tampered and wrong-secret rejected', function () {
    $t = VideoTokens::issue(['u' => 5], 'k', 300, 1000);
    eq(VideoTokens::verify($t, 'k', 1301), null, 'expired');
    eq(VideoTokens::verify($t, 'other', 1100), null, 'wrong secret');
    [$p, $s] = explode('.', $t);
    $forged = rtrim(strtr(base64_encode('{"u":1,"exp":9999999999}'), '+/', '-_'), '=') . '.' . $s;
    eq(VideoTokens::verify($forged, 'k', 1100), null, 'tampered');
    eq(VideoTokens::verify('garbage', 'k'), null);
});

// ---- Scoring ----
$qs = [
    ['id' => 1, 'points' => 1.0, 'correct' => [10]],
    ['id' => 2, 'points' => 2.0, 'correct' => [20, 21]],
    ['id' => 3, 'points' => 1.0, 'correct' => [30]],
];
test('scoring: exact-match, multi-select needs full set', function () use ($qs) {
    $r = Scoring::score($qs, [1 => [10], 2 => [21, 20], 3 => [31]]);
    eq($r['earned'], 3.0); eq($r['total'], 4.0); eq($r['pct'], 75.0);
    eq($r['detail'][3]['correct'], false);
});
test('scoring: partial multi-select and unanswered score zero', function () use ($qs) {
    $r = Scoring::score($qs, [2 => [20]]);
    eq($r['earned'], 0.0); eq($r['pct'], 0.0);
});
test('scoring: pass threshold inclusive', function () {
    truthy(Scoring::passed(70.0, 70.0)); eq(Scoring::passed(69.99, 70.0), false);
});
test('scoring: attempt limit and retake wait', function () {
    eq(Scoring::canAttempt(3, 3, null, 0)['reason'], 'attempt_limit');
    eq(Scoring::canAttempt(0, 0, null, 0)['ok'], true, 'unlimited');
    $last = gmdate('Y-m-d H:i:s', 1000);
    eq(Scoring::canAttempt(1, 3, $last, 10, 1000 + 300)['reason'], 'retake_wait');
    eq(Scoring::canAttempt(1, 3, $last, 10, 1000 + 601)['ok'], true);
});
test('scoring: pick respects count and keeps ids', function () {
    $p = Scoring::pick([1, 2, 3, 4, 5], 3, true);
    eq(count($p), 3); eq(count(array_diff($p, [1, 2, 3, 4, 5])), 0);
    eq(Scoring::pick([1, 2, 3], null, false), [1, 2, 3]);
});
test('scoring: lesson completion at 90% or ended; course progress', function () {
    truthy(Scoring::lessonComplete(90, 100, false)); eq(Scoring::lessonComplete(89, 100, false), false);
    truthy(Scoring::lessonComplete(1, 100, true));
    eq(Scoring::courseProgress(4, 1), 25.0); eq(Scoring::courseProgress(0, 0), 0.0);
});

// ---- Permissions (pure part) ----
test('permissions: build merges roles, super flag', function () {
    $p = Permissions::build([['is_super' => 0, 'perm_key' => 'a'], ['is_super' => 0, 'perm_key' => 'b'], ['is_super' => 0, 'perm_key' => null]]);
    eq($p['super'], false); eq(array_keys($p['keys']), ['a', 'b']);
    eq(Permissions::build([['is_super' => 1, 'perm_key' => null]])['super'], true);
});

// ---- Validator ----
test('validator: required, email, int, in, min/max', function () {
    [$c, $e] = Validator::check(['name' => ' ', 'email' => 'bad', 'n' => '12', 'k' => 'z', 'p' => 'ab'],
        ['name' => 'required', 'email' => 'required|email', 'n' => 'int|max:10', 'k' => 'in:a,b', 'p' => 'min:3']);
    foreach (['name', 'email', 'n', 'k', 'p'] as $f) { truthy(isset($e[$f]), "$f should fail"); }
    [$c, $e] = Validator::check(['email' => 'a@b.co', 'n' => '7'], ['email' => 'required|email', 'n' => 'int|max:10']);
    eq($e, []); eq($c['n'], 7);
});
test('validator: password policy', function () {
    eq(Validator::passwordErrors('Abcdefghi1'), []);
    truthy(count(Validator::passwordErrors('short1A')) >= 1);
    truthy(count(Validator::passwordErrors('alllowercase123')) === 1);
});

// ---- View escaping / CSRF ----
test('view: esc neutralises XSS', function () {
    eq(View::esc('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    eq(View::esc("a'b"), 'a&#039;b');
});
test('csrf: token matches only itself', function () {
    $_SESSION = [];
    $t = Csrf::token();
    truthy(Csrf::valid($t)); eq(Csrf::valid('nope'), false); eq(Csrf::valid(null), false);
    eq(Csrf::token(), $t, 'stable within session');
});

// ---- Router ----
test('router: params, methods, middleware short-circuit, 404/405', function () {
    $r = new Router();
    $r->get('/c/{id}', fn(Request $q) => Response::json(['id' => $q->params['id']]));
    $r->post('/c/{id}', fn() => Response::json([]), ['block']);
    $r->setMiddlewareResolver(fn($n) => $n === 'block' ? Response::error('x', 'blocked', 403) : null);
    $mk = fn($m, $p) => new Request($m, $p, [], [], [], []);
    eq(json_decode($r->dispatch($mk('GET', '/c/42'))->body, true)['id'], '42');
    eq($r->dispatch($mk('POST', '/c/42'))->status, 403);
    eq($r->dispatch($mk('DELETE', '/c/42'))->status, 405);
    eq($r->dispatch($mk('GET', '/nope'))->status, 404);
});

// ---- Response range ----
test('response: file range parsing', function () {
    $f = tempnam(sys_get_temp_dir(), 'rng'); file_put_contents($f, str_repeat('a', 1000));
    $r = Response::file($f, 'video/mp4', 'bytes=100-199');
    eq($r->status, 206); eq($r->headers['Content-Range'], 'bytes 100-199/1000'); eq($r->headers['Content-Length'], '100');
    eq(Response::file($f, 'video/mp4', 'bytes=-50')->headers['Content-Range'], 'bytes 950-999/1000');
    eq(Response::file($f, 'video/mp4', 'bytes=5000-')->status, 416);
    eq(Response::file($f, 'video/mp4', null)->status, 200);
    unlink($f);
});
