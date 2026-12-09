<?php
declare(strict_types=1);

namespace ArsLms\Controllers;

use ArsLms\Core\{Db, Request, Response, Validator};
use ArsLms\Services\{Audit, Auth, Notifier, Settings, Totp};

final class AuthController extends Controller
{
    public function loginForm(Request $req): Response
    {
        return $this->view('auth/login', ['error' => null, 'identifier' => ''], 'layouts/auth');
    }

    public function login(Request $req): Response
    {
        $ident = $req->str('identifier');
        $r = Auth::attempt($ident, (string)($req->post['password'] ?? ''), $req);
        if (!$r['ok']) {
            return $this->view('auth/login', ['error' => $r['error'], 'identifier' => $ident], 'layouts/auth', 401);
        }
        if ($r['needs_2fa']) {
            session_regenerate_id(true);
            $_SESSION['pending_2fa'] = (int)$r['user']['id'];
            $_SESSION['pending_2fa_at'] = time();
            return $this->redirect('/login/2fa');
        }
        Auth::login($r['user'], $req);
        return $this->redirect($r['user']['must_change_password'] ? '/account/password' : '/');
    }

    public function twoFactorForm(Request $req): Response
    {
        if (empty($_SESSION['pending_2fa'])) {
            return $this->redirect('/login');
        }
        return $this->view('auth/two_factor', ['error' => null], 'layouts/auth');
    }

    public function twoFactor(Request $req): Response
    {
        $uid = $_SESSION['pending_2fa'] ?? null;
        if (!$uid || time() - ($_SESSION['pending_2fa_at'] ?? 0) > 300) {
            unset($_SESSION['pending_2fa'], $_SESSION['pending_2fa_at']);
            return $this->redirect('/login');
        }
        $user = Db::one('SELECT * FROM users WHERE id = ? AND status = ?', [$uid, 'active']);
        if (!$user || !Auth::verifyTwoFactor($user, $req->str('code'), $req)) {
            return $this->view('auth/two_factor', ['error' => 'Invalid code.'], 'layouts/auth', 401);
        }
        Auth::login($user, $req);
        return $this->redirect($user['must_change_password'] ? '/account/password' : '/');
    }

    public function logout(Request $req): Response
    {
        Auth::logout();
        return $this->redirect('/login');
    }

    public function forgotForm(Request $req): Response
    {
        return $this->view('auth/forgot', ['sent' => false], 'layouts/auth');
    }

    public function forgot(Request $req): Response
    {
        $u = Db::one("SELECT id, email, name FROM users WHERE email = ? AND status = 'active'", [$req->str('email')]);
        if ($u) {
            $token = Auth::createResetToken((int)$u['id']);
            $link = rtrim((string)\ArsLms\Core\Env::get('APP_URL', ''), '/') . url('/reset/' . $token);
            Notifier::mail($u['email'], Settings::appName() . ' password reset', "Hello {$u['name']},\n\nUse this link within 1 hour to reset your password:\n$link\n\nIf you did not ask for this, ignore this email.");
            Audit::log((int)$u['id'], 'auth.reset_requested', 'user', $u['id']);
        }
        // Same response whether or not the account exists (no user enumeration).
        return $this->view('auth/forgot', ['sent' => true], 'layouts/auth');
    }

    public function resetForm(Request $req): Response
    {
        return $this->view('auth/reset', ['errors' => [], 'token' => $req->params['token']], 'layouts/auth');
    }

    public function reset(Request $req): Response
    {
        $pw = (string)($req->post['password'] ?? '');
        if ($pw !== (string)($req->post['confirm'] ?? '')) {
            return $this->view('auth/reset', ['errors' => ['Passwords do not match.'], 'token' => $req->params['token']], 'layouts/auth', 422);
        }
        $errs = Validator::passwordErrors($pw, Settings::int('security.password_min_len', 10));
        if ($errs) {
            return $this->view('auth/reset', ['errors' => $errs, 'token' => $req->params['token']], 'layouts/auth', 422);
        }
        $uid = Auth::consumeResetToken($req->params['token']);
        if (!$uid) {
            return $this->view('auth/reset', ['errors' => ['This reset link is invalid or has expired.'], 'token' => $req->params['token']], 'layouts/auth', 400);
        }
        Auth::setPassword($uid, $pw);
        Auth::revokeAllSessions($uid);
        Audit::log($uid, 'auth.password_reset', 'user', $uid);
        $this->flash('success', 'Password updated. Please sign in.');
        return $this->redirect('/login');
    }

    // ---- account (own profile) ----
    public function account(Request $req): Response
    {
        $u = Db::one('SELECT * FROM users WHERE id = ?', [$this->uid()]);
        $sessions = Db::all('SELECT id, ip_address, user_agent, created_at, last_seen_at, session_hash FROM user_sessions
                             WHERE user_id = ? AND revoked_at IS NULL ORDER BY last_seen_at DESC', [$u['id']]);
        $history = Db::all('SELECT ip_address, user_agent, success, reason, created_at FROM login_history WHERE user_id = ? ORDER BY id DESC LIMIT 10', [$u['id']]);
        $current = hash('sha256', session_id());
        $setup = null;
        if (!$u['two_factor_enabled'] && !empty($_SESSION['totp_setup'])) {
            $setup = ['secret' => $_SESSION['totp_setup'], 'uri' => Totp::uri($_SESSION['totp_setup'], $u['email'], Settings::appName())];
        }
        return $this->view('learner/account', compact('u', 'sessions', 'history', 'current', 'setup'));
    }

    public function passwordForm(Request $req): Response
    {
        return $this->view('learner/password', ['errors' => [], 'forced' => (bool)$this->user()['must_change_password']]);
    }

    public function password(Request $req): Response
    {
        $u = Db::one('SELECT * FROM users WHERE id = ?', [$this->uid()]);
        $errs = [];
        if (!password_verify((string)($req->post['current'] ?? ''), $u['password_hash'])) {
            $errs[] = 'Current password is incorrect.';
        }
        $new = (string)($req->post['password'] ?? '');
        if ($new !== (string)($req->post['confirm'] ?? '')) {
            $errs[] = 'New password and confirmation do not match.';
        }
        if ($new === (string)($req->post['current'] ?? '')) {
            $errs[] = 'New password must differ from the current one.';
        }
        $errs = array_merge($errs, $errs ? [] : Validator::passwordErrors($new, Settings::int('security.password_min_len', 10)));
        if ($errs) {
            return $this->view('learner/password', ['errors' => $errs, 'forced' => (bool)$u['must_change_password']], 'layouts/learner', 422);
        }
        Auth::setPassword((int)$u['id'], $new);
        // Keep this session, drop all others.
        Db::exec('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND session_hash <> ? AND revoked_at IS NULL', [$u['id'], hash('sha256', session_id())]);
        $this->audit('auth.password_change', 'user', $u['id']);
        Auth::reset();
        $this->flash('success', 'Password changed.');
        return $this->redirect('/account');
    }

    public function revokeSession(Request $req): Response
    {
        Db::exec('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = ? AND user_id = ? AND session_hash <> ?',
            [(int)$req->params['id'], $this->uid(), hash('sha256', session_id())]);
        $this->flash('success', 'Session signed out.');
        return $this->redirect('/account');
    }

    public function twoFactorSetup(Request $req): Response
    {
        $_SESSION['totp_setup'] = Totp::generateSecret();
        return $this->redirect('/account#2fa');
    }

    public function twoFactorEnable(Request $req): Response
    {
        $secret = $_SESSION['totp_setup'] ?? '';
        if ($secret && Totp::verify($secret, $req->str('code'))) {
            Db::update('users', ['two_factor_secret' => $secret, 'two_factor_enabled' => 1], 'id = ?', [$this->uid()]);
            unset($_SESSION['totp_setup']);
            $this->audit('auth.2fa_enabled', 'user', $this->uid());
            $this->flash('success', 'Two-factor authentication enabled.');
        } else {
            $this->flash('error', 'That code was not valid. Try again.');
        }
        return $this->redirect('/account#2fa');
    }

    public function twoFactorDisable(Request $req): Response
    {
        $u = Db::one('SELECT password_hash FROM users WHERE id = ?', [$this->uid()]);
        if (password_verify((string)($req->post['password'] ?? ''), $u['password_hash'])) {
            Db::update('users', ['two_factor_secret' => null, 'two_factor_enabled' => 0], 'id = ?', [$this->uid()]);
            $this->audit('auth.2fa_disabled', 'user', $this->uid());
            $this->flash('success', 'Two-factor authentication disabled.');
        } else {
            $this->flash('error', 'Password incorrect.');
        }
        return $this->redirect('/account#2fa');
    }
}
