<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\{Db, Env, Logger};

/** In-app notifications + queued email (sent by bin/worker.php). */
final class Notifier
{
    public static function send(int $userId, string $type, string $title, string $body = '', ?string $url = null, ?string $dedupeKey = null): void
    {
        try {
            Db::q('INSERT IGNORE INTO notifications (user_id, type, title, body, url, dedupe_key) VALUES (?,?,?,?,?,?)',
                [$userId, $type, mb_substr($title, 0, 255), mb_substr($body, 0, 1000), $url, $dedupeKey]);
        } catch (\Throwable $e) {
            Logger::error('notify_failed', ['err' => $e->getMessage()]);
        }
    }

    public static function unreadCount(int $userId): int
    {
        return (int)Db::val('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL', [$userId]);
    }

    public static function recent(int $userId, int $limit = 20): array
    {
        return Db::all('SELECT id, type, title, body, url, read_at, created_at FROM notifications
                        WHERE user_id = ? ORDER BY id DESC LIMIT ' . (int)$limit, [$userId]);
    }

    public static function markRead(int $userId, ?int $id = null): void
    {
        if ($id) {
            Db::exec('UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE id = ? AND user_id = ?', [$id, $userId]);
        } else {
            Db::exec('UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE user_id = ? AND read_at IS NULL', [$userId]);
        }
    }

    /** Email pending notifications (worker). Returns number sent. */
    public static function flushEmails(int $limit = 50): int
    {
        $rows = Db::all('SELECT n.id, n.title, n.body, n.url, u.email, u.name FROM notifications n
                         JOIN users u ON u.id = n.user_id
                         WHERE n.emailed_at IS NULL AND u.status = ? ORDER BY n.id ASC LIMIT ' . (int)$limit, ['active']);
        $sent = 0;
        foreach ($rows as $r) {
            $link = $r['url'] ? rtrim((string)Env::get('APP_URL', ''), '/') . $r['url'] : '';
            $text = "Hello {$r['name']},\n\n{$r['body']}\n" . ($link ? "\nOpen: $link\n" : '') . "\n— " . Settings::appName();
            if (self::mail($r['email'], $r['title'], $text)) {
                $sent++;
            }
            Db::exec('UPDATE notifications SET emailed_at = UTC_TIMESTAMP() WHERE id = ?', [$r['id']]);
        }
        return $sent;
    }

    public static function mail(string $to, string $subject, string $text): bool
    {
        $clean = fn(string $s) => trim(str_replace(["\r", "\n"], ' ', $s)); // header-injection guard
        if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
            return false;
        }
        $from = $clean(Settings::get('mail.from_email', 'no-reply@example.com'));
        $name = $clean(Settings::get('mail.from_name', Settings::appName()));
        $headers = "From: $name <$from>\r\nContent-Type: text/plain; charset=UTF-8\r\nMIME-Version: 1.0";
        if (Env::bool('MAIL_DISABLED', true)) {
            Logger::info('mail_skipped', ['to' => $to, 'subject' => $subject]);
            return true;
        }
        return @mail($to, '=?UTF-8?B?' . base64_encode($clean($subject)) . '?=', $text, $headers);
    }
}
