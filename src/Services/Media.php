<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\{Db, Env};

/** Private media storage, upload validation and the FFmpeg HLS pipeline. */
final class Media
{
    public const VIDEO_MIMES = ['mp4' => ['video/mp4'], 'webm' => ['video/webm'], 'mov' => ['video/quicktime'], 'mkv' => ['video/x-matroska', 'video/webm']];
    public const DOC_MIMES = ['pdf' => ['application/pdf'], 'docx' => ['application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/zip'], 'pptx' => ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/zip'],
        'xlsx' => ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/zip'], 'txt' => ['text/plain'],
        'vtt' => ['text/vtt', 'text/plain'], 'srt' => ['text/plain', 'application/x-subrip']];
    public const IMAGE_MIMES = ['jpg' => ['image/jpeg'], 'jpeg' => ['image/jpeg'], 'png' => ['image/png'], 'webp' => ['image/webp']];

    public static function root(): string
    {
        return dirname(__DIR__, 2) . '/storage/private';
    }

    /**
     * Validate an uploaded file: PHP error code, size, extension whitelist AND real MIME (finfo).
     * @return array{ok:bool,error:?string,ext:?string,mime:?string}
     */
    public static function validate(array $file, array $allowed, int $maxBytes): array
    {
        $bad = fn(string $m) => ['ok' => false, 'error' => $m, 'ext' => null, 'mime' => null];
        $err = $file['error'] ?? UPLOAD_ERR_NO_FILE;
        if ($err !== UPLOAD_ERR_OK) {
            return $bad(match ($err) {
                UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => 'File exceeds the server upload limit (check upload_max_filesize / post_max_size).',
                UPLOAD_ERR_NO_FILE => 'No file was uploaded.',
                default => 'Upload failed (code ' . $err . ').',
            });
        }
        if (!is_uploaded_file($file['tmp_name']) && !Env::bool('ALLOW_NON_HTTP_UPLOADS')) {
            return $bad('Invalid upload.');
        }
        if ($file['size'] > $maxBytes) {
            return $bad('File is larger than the allowed ' . round($maxBytes / 1048576) . ' MB.');
        }
        $ext = strtolower(pathinfo((string)$file['name'], PATHINFO_EXTENSION));
        if (!isset($allowed[$ext])) {
            return $bad('File type ".' . $ext . '" is not allowed. Allowed: ' . implode(', ', array_keys($allowed)));
        }
        $mime = (new \finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
        if (!in_array($mime, $allowed[$ext], true)) {
            return $bad("File content ($mime) does not match its extension.");
        }
        return ['ok' => true, 'error' => null, 'ext' => $ext, 'mime' => $mime];
    }

    /** Store video privately, create media_asset + queued job. */
    public static function storeVideo(array $file, int $orgId, ?int $userId): array
    {
        $v = self::validate($file, self::VIDEO_MIMES, Settings::int('upload.max_video_mb', 500) * 1048576);
        if (!$v['ok']) {
            return ['ok' => false, 'error' => $v['error']];
        }
        $rel = 'videos/' . bin2hex(random_bytes(16)) . '.' . $v['ext'];
        self::move($file['tmp_name'], self::root() . '/' . $rel);
        $id = Db::insert('media_assets', [
            'organization_id' => $orgId, 'original_name' => mb_substr(basename((string)$file['name']), 0, 255),
            'storage_path' => $rel, 'mime_type' => $v['mime'], 'size_bytes' => (int)$file['size'],
            'sha256' => hash_file('sha256', self::root() . '/' . $rel), 'status' => 'queued', 'created_by' => $userId,
        ]);
        Db::insert('media_processing_jobs', ['media_asset_id' => $id]);
        return ['ok' => true, 'id' => $id];
    }

    /** Store a resource/caption/thumbnail privately. @return array{ok:bool,error?:string,path?:string,mime?:string,size?:int} */
    public static function storeFile(array $file, array $allowed, string $dir, int $maxMb): array
    {
        $v = self::validate($file, $allowed, $maxMb * 1048576);
        if (!$v['ok']) {
            return ['ok' => false, 'error' => $v['error']];
        }
        $rel = $dir . '/' . bin2hex(random_bytes(16)) . '.' . $v['ext'];
        self::move($file['tmp_name'], self::root() . '/' . $rel);
        return ['ok' => true, 'path' => $rel, 'mime' => $v['mime'], 'size' => (int)$file['size']];
    }

    private static function move(string $tmp, string $dest): void
    {
        $dir = dirname($dest);
        if (!is_dir($dir) && !mkdir($dir, 0750, true) && !is_dir($dir)) {
            throw new \RuntimeException('Cannot create storage directory.');
        }
        $ok = is_uploaded_file($tmp) ? move_uploaded_file($tmp, $dest) : rename($tmp, $dest);
        if (!$ok) {
            throw new \RuntimeException('Cannot store uploaded file.');
        }
        @chmod($dest, 0640);
    }

    /** Safe resolve of a relative storage path (blocks traversal). */
    public static function path(string $rel): ?string
    {
        $full = realpath(self::root() . '/' . $rel);
        $root = realpath(self::root());
        return ($full && $root && str_starts_with($full, $root . DIRECTORY_SEPARATOR) && is_file($full)) ? $full : null;
    }

    // ---- HLS key handling ----
    private static function appKey(): string
    {
        $k = Env::get('APP_KEY', '');
        if (strlen((string)$k) < 32) {
            throw new \RuntimeException('APP_KEY must be set (>= 32 chars).');
        }
        return hash('sha256', $k, true);
    }

    public static function encryptKey(string $raw): string
    {
        $iv = random_bytes(16);
        return base64_encode($iv . openssl_encrypt($raw, 'aes-256-cbc', self::appKey(), OPENSSL_RAW_DATA, $iv));
    }

    public static function decryptKey(string $enc): string
    {
        $b = base64_decode($enc, true) ?: '';
        return (string)openssl_decrypt(substr($b, 16), 'aes-256-cbc', self::appKey(), OPENSSL_RAW_DATA, substr($b, 0, 16));
    }

    /** True when the configured ffmpeg binary can be started. */
    public static function ffmpegAvailable(): bool
    {
        $proc = @proc_open([(string)Env::get('FFMPEG_BIN', 'ffmpeg'), '-version'], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
        if (!is_resource($proc)) {
            return false;
        }
        stream_get_contents($pipes[1]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        return proc_close($proc) === 0;
    }

    /** Worker: transcode one queued asset to AES-128 HLS. */
    public static function processNext(): ?array
    {
        $job = Db::one("SELECT j.id, j.media_asset_id, m.storage_path FROM media_processing_jobs j JOIN media_assets m ON m.id = j.media_asset_id
                        WHERE j.status = 'queued' ORDER BY j.id LIMIT 1");
        if (!$job) {
            return null;
        }
        Db::exec("UPDATE media_processing_jobs SET status='running', attempts = attempts + 1, started_at = UTC_TIMESTAMP() WHERE id = ?", [$job['id']]);
        Db::exec("UPDATE media_assets SET status='processing' WHERE id = ?", [$job['media_asset_id']]);
        $log = '';
        if (!self::ffmpegAvailable()) {
            // No FFmpeg on this host (typical for shared hosting): keep the video playable through the protected
            // token-authorised PHP range stream instead of failing it. It is NOT HLS-encrypted in this mode.
            $note = 'FFmpeg not available: served via protected file stream (no HLS encryption).';
            Db::update('media_assets', ['status' => 'ready', 'hls_path' => null, 'hls_key_enc' => null, 'error_message' => null], 'id = ?', [$job['media_asset_id']]);
            Db::update('media_processing_jobs', ['status' => 'done', 'finished_at' => gmdate('Y-m-d H:i:s'), 'log' => $note], 'id = ?', [$job['id']]);
            return ['id' => $job['media_asset_id'], 'status' => 'ready'];
        }
        try {
            $ffmpeg = Env::get('FFMPEG_BIN', 'ffmpeg');
            $ffprobe = Env::get('FFPROBE_BIN', 'ffprobe');
            $src = self::path($job['storage_path']) ?? throw new \RuntimeException('Source file missing.');
            $outRel = 'hls/' . $job['media_asset_id'];
            $outDir = self::root() . '/' . $outRel;
            if (!is_dir($outDir) && !mkdir($outDir, 0750, true)) {
                throw new \RuntimeException('Cannot create HLS dir.');
            }
            $key = random_bytes(16);
            $keyFile = $outDir . '/enc.key';
            $infoFile = $outDir . '/enc.keyinfo';
            file_put_contents($keyFile, $key);
            file_put_contents($infoFile, "KEY_URI\n$keyFile\n");
            // Argument array + proc_open: no shell, so no quoting differences between Windows and Linux
            // (escapeshellarg turns % into a space on Windows, which broke the segment template).
            $args = [$ffmpeg, '-y', '-i', $src, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
                '-vf', "scale=-2:'min(720,ih)'", '-c:a', 'aac', '-b:a', '128k',
                '-hls_time', '6', '-hls_playlist_type', 'vod', '-hls_key_info_file', $infoFile,
                '-hls_segment_filename', $outDir . '/seg_%04d.ts', $outDir . '/index.m3u8'];
            $proc = proc_open($args, [1 => ['pipe', 'w'], 2 => ['redirect', 1]], $pipes);
            if (!is_resource($proc)) {
                throw new \RuntimeException('Cannot start ffmpeg.');
            }
            $out = explode("\n", (string)stream_get_contents($pipes[1]));
            fclose($pipes[1]);
            $code = proc_close($proc);
            $log = implode("\n", array_slice($out, -20));
            if ($code !== 0 || !is_file($outDir . '/index.m3u8')) {
                throw new \RuntimeException('ffmpeg failed (exit ' . $code . ')');
            }
            exec(sprintf('%s -v error -show_entries format=duration -of csv=p=0 %s', escapeshellarg($ffprobe), escapeshellarg($src)), $d);
            $dur = (int)round((float)($d[0] ?? 0));
            @unlink($keyFile);
            @unlink($infoFile);
            Db::update('media_assets', ['status' => 'ready', 'hls_path' => $outRel, 'hls_key_enc' => self::encryptKey($key), 'duration_seconds' => $dur, 'error_message' => null], 'id = ?', [$job['media_asset_id']]);
            Db::exec('UPDATE lessons SET duration_seconds = ? WHERE media_asset_id = ? AND duration_seconds = 0', [$dur, $job['media_asset_id']]);
            Db::update('media_processing_jobs', ['status' => 'done', 'finished_at' => gmdate('Y-m-d H:i:s'), 'log' => $log], 'id = ?', [$job['id']]);
            return ['id' => $job['media_asset_id'], 'status' => 'ready'];
        } catch (\Throwable $e) {
            Db::update('media_assets', ['status' => 'failed', 'error_message' => mb_substr($e->getMessage(), 0, 500)], 'id = ?', [$job['media_asset_id']]);
            Db::update('media_processing_jobs', ['status' => 'failed', 'finished_at' => gmdate('Y-m-d H:i:s'), 'log' => $log . "\n" . $e->getMessage()], 'id = ?', [$job['id']]);
            return ['id' => $job['media_asset_id'], 'status' => 'failed', 'error' => $e->getMessage()];
        }
    }
}
