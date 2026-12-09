<?php
declare(strict_types=1);

namespace ArsLms\Core;

final class Response
{
    public function __construct(
        public int $status = 200,
        public string $body = '',
        public array $headers = [],
        public ?string $file = null,      // stream a file (supports ranges)
        public ?array $range = null
    ) {
    }

    public static function html(string $html, int $status = 200): self
    {
        return new self($status, $html, ['Content-Type' => 'text/html; charset=utf-8']);
    }

    public static function json(array $data, int $status = 200): self
    {
        return new self($status, json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), [
            'Content-Type' => 'application/json; charset=utf-8',
            'Cache-Control' => 'no-store',
        ]);
    }

    public static function ok(mixed $data = null, array $meta = []): self
    {
        $out = ['ok' => true, 'data' => $data];
        if ($meta) {
            $out['meta'] = $meta;
        }
        return self::json($out);
    }

    public static function error(string $code, string $message, int $status = 400, array $details = []): self
    {
        $err = ['code' => $code, 'message' => $message];
        if ($details) {
            $err['details'] = $details;
        }
        return self::json(['ok' => false, 'error' => $err], $status);
    }

    public static function redirect(string $url, int $status = 302): self
    {
        return new self($status, '', ['Location' => $url]);
    }

    public static function text(string $body, string $type = 'text/plain', int $status = 200): self
    {
        return new self($status, $body, ['Content-Type' => $type . '; charset=utf-8']);
    }

    /** Stream a private file with HTTP Range support (used for protected fallback playback). */
    public static function file(string $path, string $mime, ?string $rangeHeader, array $extra = []): self
    {
        $size = filesize($path);
        $start = 0;
        $end = $size - 1;
        $status = 200;
        $headers = ['Content-Type' => $mime, 'Accept-Ranges' => 'bytes', 'Cache-Control' => 'private, no-store'] + $extra;
        if ($rangeHeader && preg_match('/bytes=(\d*)-(\d*)/', $rangeHeader, $m)) {
            if ($m[1] === '' && $m[2] !== '') {
                $start = max(0, $size - (int)$m[2]);
            } else {
                $start = (int)$m[1];
                if ($m[2] !== '') {
                    $end = min((int)$m[2], $size - 1);
                }
            }
            if ($start > $end || $start >= $size) {
                return new self(416, '', ['Content-Range' => "bytes */$size"]);
            }
            $status = 206;
            $headers['Content-Range'] = "bytes $start-$end/$size";
        }
        $headers['Content-Length'] = (string)($end - $start + 1);
        return new self($status, '', $headers, $path, [$start, $end]);
    }

    public function withHeader(string $k, string $v): self
    {
        $this->headers[$k] = $v;
        return $this;
    }

    public function send(): void
    {
        http_response_code($this->status);
        foreach ($this->headers as $k => $v) {
            header("$k: $v");
        }
        if ($this->file !== null && $this->range !== null) {
            [$start, $end] = $this->range;
            $fh = fopen($this->file, 'rb');
            fseek($fh, $start);
            $left = $end - $start + 1;
            while ($left > 0 && !feof($fh)) {
                $chunk = fread($fh, min(8192 * 16, $left));
                if ($chunk === false) {
                    break;
                }
                echo $chunk;
                $left -= strlen($chunk);
                if (connection_aborted()) {
                    break;
                }
            }
            fclose($fh);
            return;
        }
        echo $this->body;
    }
}
