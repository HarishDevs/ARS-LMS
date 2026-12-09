<?php
declare(strict_types=1);

namespace ArsLms\Controllers;

use ArsLms\Core\{Db, RateLimiter, Request, Response};
use ArsLms\Services\{Media, Playback};

/**
 * Protected delivery. No login cookie is required for these URLs (video players fetch them without credentials in some
 * browsers), so authorization is the signed token + live video session + per-request access re-check (Playback::verifyStream).
 */
final class StreamController
{
    private function claims(Request $req, string $kind): array|Response
    {
        if (!RateLimiter::hit('stream:' . $req->ip(), 1500, 60)) {
            return Response::error('rate_limited', 'Too many requests.', 429);
        }
        $c = Playback::verifyStream($req->params['token'], $req->ip());
        if (!$c || ($c['k'] ?? '') !== $kind) {
            return Response::error('forbidden', 'Playback is not authorised or has expired.', 403)->withHeader('Cache-Control', 'no-store');
        }
        return $c;
    }

    public function playlist(Request $req): Response
    {
        $c = $this->claims($req, 'hls');
        if ($c instanceof Response) {
            return $c;
        }
        $m = Db::one("SELECT hls_path FROM media_assets WHERE id = ? AND status = 'ready'", [$c['m']]);
        $file = $m ? Media::path($m['hls_path'] . '/index.m3u8') : null;
        if (!$file) {
            return Response::error('not_found', 'Stream not available.', 404);
        }
        $claims = $c;
        unset($claims['exp'], $claims['vs_id']);
        $long = Playback::longToken($claims);
        $base = url('/stream/' . $long);
        $out = [];
        foreach (preg_split('/\r?\n/', (string)file_get_contents($file)) as $line) {
            if (str_contains($line, 'KEY_URI')) {
                $line = str_replace('KEY_URI', $base . '/key', $line);
            } elseif (preg_match('/^seg_\d{4}\.ts$/', $line)) {
                $line = $base . '/seg/' . $line;
            }
            $out[] = $line;
        }
        return new Response(200, implode("\n", $out), ['Content-Type' => 'application/vnd.apple.mpegurl', 'Cache-Control' => 'no-store']);
    }

    public function key(Request $req): Response
    {
        $c = $this->claims($req, 'hls');
        if ($c instanceof Response) {
            return $c;
        }
        $enc = Db::val('SELECT hls_key_enc FROM media_assets WHERE id = ?', [$c['m']]);
        if (!$enc) {
            return Response::error('not_found', 'Key unavailable.', 404);
        }
        return new Response(200, Media::decryptKey((string)$enc), ['Content-Type' => 'application/octet-stream', 'Cache-Control' => 'no-store']);
    }

    public function segment(Request $req): Response
    {
        $c = $this->claims($req, 'hls');
        if ($c instanceof Response) {
            return $c;
        }
        $name = $req->params['file'];
        if (!preg_match('/^seg_\d{4}\.ts$/', $name)) {
            return Response::error('not_found', 'Not found.', 404);
        }
        $m = Db::one("SELECT hls_path FROM media_assets WHERE id = ? AND status = 'ready'", [$c['m']]);
        $path = $m ? Media::path($m['hls_path'] . '/' . $name) : null;
        return $path ? Response::file($path, 'video/mp2t', null, ['Cache-Control' => 'private, no-store']) : Response::error('not_found', 'Not found.', 404);
    }

    public function file(Request $req): Response
    {
        $c = $this->claims($req, 'file');
        if ($c instanceof Response) {
            return $c;
        }
        $m = Db::one('SELECT storage_path, mime_type FROM media_assets WHERE id = ?', [$c['m']]);
        $path = $m ? Media::path($m['storage_path']) : null;
        if (!$path) {
            return Response::error('not_found', 'Not found.', 404);
        }
        return Response::file($path, $m['mime_type'], $req->header('Range'), ['Content-Disposition' => 'inline', 'X-Content-Type-Options' => 'nosniff']);
    }
}
