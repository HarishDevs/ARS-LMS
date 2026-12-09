<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\{Db, Request, Validator};

/** Authentication, server-side sessions, throttling and 2FA. */
final class Auth
{
    private static ?array $user = null;
    private static bool $resolved = false;

    public static function startSession(Request $req): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }
        session_name('ARSLMSSID');
        session_set_cookie_params([
            'lifetime' => 0, 'path' => '/', 'secure' => $req->isHttps(),
            'httponly' => true, 'samesite' => 'Lax',
        ]);
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        $dir = dirname(__DIR__, 2) . '/storage/cache/sessions';
        if (!is_dir($dir)) {
            @mkdir($dir, 0700, true);
        }
        if (is_dir($dir) && is_writable($dir)) {
            session_save_path($dir);
        }
        session_start();
    }

    /** Current authenticated user row or null. Validates server-side session + idle timeout + status. */
    public static function user(): ?array
    {
        if (self::$resolved) {
            return self::$user;
        }
        self::$resolved = true;
        $uid = $_SESSION['uid'] ?? null;
        if (!$uid) {
            return null;
        }
        $hash = hash('sha256', session_id());
        $row = Db::one('SELECT s.id AS sid, s.last_seen_at, s.revoked_at, u.*
                        FROM user_sessions s JOIN users u ON u.id = s.user_id
                        WHERE s.session_hash = ? AND s.user_id = ?', [$hash, $uid]);
        $timeout = Settings::int('security.session_timeout_min', 30) * 60;
        $idle = $row ? time() - strtotime($row['last_seen_at'] . ' UTC') : PHP_INT_MAX;
        if (!$row || $row['revoked_at'] !== null || $row['status'] !== 'active' || $idle > $timeout) {
            self::destroyLocal($hash);
            return null;
        }
        if ($idle > 60) {
            Db::exec('UPDATE user_sessions SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?', [$row['sid']]);
        }
        unset($row['password_hash'], $row['two_factor_secret'], $row['sid'], $row['revoked_at'], $row['last_seen_at']);
        self::$user = $row;
        return self::$user;
    }

    public static function id(): ?int
    {
        $u = self::user();
        return $u ? (int)$u['id'] : null;
    }

    /** @return array{ok:bool,error:?string,user:?array,needs_2fa:bool} */
    public static function attempt(string $identifier, string $password, Request $req): array
    {
        $identifier = trim($identifier);
        $ip = $req->ip();
        $fail = function (string $reason, ?int $uid = null, string $msg = 'Invalid credentials.') use ($identifier, $ip, $req): array {
            self::record($uid, $identifier, $ip, $req->ua(), false, $reason);
            return ['ok' => false, 'error' => $msg, 'user' => null, 'needs_2fa' => false];
        };

        if (self::isLocked($identifier, $ip)) {
            self::record(null, $identifier, $ip, $req->ua(), false, 'throttled');
            return ['ok' => false, 'error' => 'Too many failed attempts. Try again later.', 'user' => null, 'needs_2fa' => false];
        }
        $u = Db::one('SELECT * FROM users WHERE email = ? OR employee_id = ? LIMIT 2', [$identifier, $identifier]);
        // Constant-ish time: always verify against some hash.
        $hash = $u['password_hash'] ?? '$2y$10$usesomesillystringfore7hnbRJHxXVLeakoG8K30oukPsA.ztMG';
        $okPw = password_verify($password, $hash);
        if (!$u || !$okPw) {
            return $fail('bad_credentials', $u['id'] ?? null);
        }
        if ($u['status'] !== 'active') {
            return $fail('account_' . $u['status'], (int)$u['id'], 'This account is not active. Contact your administrator.');
        }
        if (password_needs_rehash($u['password_hash'], PASSWORD_DEFAULT)) {
            Db::update('users', ['password_hash' => password_hash($password, PASSWORD_DEFAULT)], 'id = ?', [$u['id']]);
        }
        return ['ok' => true, 'error' => null, 'user' => $u, 'needs_2fa' => (bool)$u['two_factor_enabled']];
    }

    public static function verifyTwoFactor(array $user, string $code, Request $req): bool
    {
        $ok = Totp::verify((string)$user['two_factor_secret'], $code);
        if (!$ok) {
            self::record((int)$user['id'], (string)$user['email'], $req->ip(), $req->ua(), false, 'bad_2fa');
        }
        return $ok;
    }

    /** Establish a fresh authenticated session (regenerates the session id — prevents fixation). */
    public static function login(array $user, Request $req): void
    {
        session_regenerate_id(true);
        $csrf = bin2hex(random_bytes(32));
        $_SESSION = ['uid' => (int)$user['id'], '_csrf' => $csrf];
        $max = max(1, Settings::int('security.max_sessions', 3));
        $active = Db::all('SELECT id FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL ORDER BY last_seen_at ASC', [$user['id']]);
        $excess = count($active) - ($max - 1);
        for ($i = 0; $i < $excess; $i++) {
            Db::exec('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = ?', [$active[$i]['id']]);
        }
        Db::insert('user_sessions', [
            'user_id' => $user['id'], 'session_hash' => hash('sha256', session_id()),
            'ip_address' => $req->ip(), 'user_agent' => $req->ua(), 'last_seen_at' => gmdate('Y-m-d H:i:s'),
        ]);
        Db::exec('UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?', [$user['id']]);
        self::record((int)$user['id'], (string)$user['email'], $req->ip(), $req->ua(), true, 'ok');
        Audit::log((int)$user['id'], 'auth.login', 'user', $user['id']);
        self::$resolved = false;
        self::$user = null;
    }

    public static function logout(): void
    {
        if ($id = self::id()) {
            Audit::log($id, 'auth.logout', 'user', $id);
        }
        self::destroyLocal(hash('sha256', session_id()));
    }

    private static function destroyLocal(string $hash): void
    {
        Db::exec('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE session_hash = ? AND revoked_at IS NULL', [$hash]);
        $_SESSION = [];
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_destroy();
        }
        self::$user = null;
        self::$resolved = true;
    }

    public static function revokeAllSessions(int $userId): void
    {
        Db::exec('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL', [$userId]);
    }

    public static function isLocked(string $identifier, string $ip): bool
    {
        $max = Settings::int('security.login_max_fails', 5);
        $win = Settings::int('security.login_lock_min', 15);
        $byId = (int)Db::val("SELECT COUNT(*) FROM login_history WHERE identifier = ? AND success = 0
                              AND reason <> 'throttled' AND created_at > (UTC_TIMESTAMP() - INTERVAL ? MINUTE)", [$identifier, $win]);
        $byIp = (int)Db::val("SELECT COUNT(*) FROM login_history WHERE ip_address = ? AND success = 0
                              AND reason <> 'throttled' AND created_at > (UTC_TIMESTAMP() - INTERVAL ? MINUTE)", [$ip, $win]);
        return $byId >= $max || $byIp >= $max * 4;
    }

    private static function record(?int $uid, string $ident, string $ip, string $ua, bool $ok, string $reason): void
    {
        Db::insert('login_history', [
            'user_id' => $uid, 'identifier' => substr($ident, 0, 190), 'ip_address' => $ip,
            'user_agent' => $ua, 'success' => $ok ? 1 : 0, 'reason' => $reason,
        ]);
    }

    public static function setPassword(int $userId, string $plain, bool $mustChange = false): array
    {
        $errs = Validator::passwordErrors($plain, Settings::int('security.password_min_len', 10));
        if ($errs) {
            return $errs;
        }
        Db::update('users', ['password_hash' => password_hash($plain, PASSWORD_DEFAULT), 'must_change_password' => (int)$mustChange], 'id = ?', [$userId]);
        return [];
    }

    public static function createResetToken(int $userId): string
    {
        $token = bin2hex(random_bytes(32));
        Db::insert('password_resets', [
            'user_id' => $userId, 'token_hash' => hash('sha256', $token),
            'expires_at' => gmdate('Y-m-d H:i:s', time() + 3600),
        ]);
        return $token;
    }

    public static function consumeResetToken(string $token): ?int
    {
        $r = Db::one('SELECT id, user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()', [hash('sha256', $token)]);
        if (!$r) {
            return null;
        }
        Db::exec('UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE id = ?', [$r['id']]);
        return (int)$r['user_id'];
    }

    public static function reset(): void
    {
        self::$user = null;
        self::$resolved = false;
    }
}
