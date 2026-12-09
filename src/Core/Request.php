<?php
declare(strict_types=1);

namespace ArsLms\Core;

final class Request
{
    public array $params = [];

    public function __construct(
        public readonly string $method,
        public readonly string $path,
        public readonly array $query,
        public readonly array $post,
        public readonly array $files,
        public readonly array $server,
        private ?string $rawBody = null
    ) {
    }

    public static function fromGlobals(): self
    {
        $uri = $_SERVER['REQUEST_URI'] ?? '/';
        $path = rawurldecode((string)parse_url($uri, PHP_URL_PATH));
        $base = rtrim(Env::get('APP_BASE_PATH', ''), '/');
        if ($base !== '' && str_starts_with($path, $base)) {
            $path = substr($path, strlen($base));
        }
        $path = '/' . trim($path, '/');
        $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
        return new self($method, $path, $_GET, $_POST, $_FILES, $_SERVER);
    }

    public function input(string $key, mixed $default = null): mixed
    {
        return $this->post[$key] ?? $this->query[$key] ?? $default;
    }

    public function str(string $key, string $default = ''): string
    {
        $v = $this->input($key, $default);
        return is_string($v) ? trim($v) : $default;
    }

    public function int(string $key, int $default = 0): int
    {
        $v = $this->input($key);
        return is_numeric($v) ? (int)$v : $default;
    }

    public function json(): array
    {
        $raw = $this->rawBody ?? file_get_contents('php://input');
        $d = json_decode((string)$raw, true);
        return is_array($d) ? $d : [];
    }

    public function header(string $name): ?string
    {
        $k = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
        return $this->server[$k] ?? null;
    }

    public function ip(): string
    {
        // Only trust a proxy header when explicitly configured.
        if (Env::bool('TRUST_PROXY') && ($f = $this->header('X-Forwarded-For'))) {
            $ip = trim(explode(',', $f)[0]);
            if (filter_var($ip, FILTER_VALIDATE_IP)) {
                return $ip;
            }
        }
        return $this->server['REMOTE_ADDR'] ?? '0.0.0.0';
    }

    public function ua(): string
    {
        return substr((string)($this->server['HTTP_USER_AGENT'] ?? ''), 0, 250);
    }

    public function isJson(): bool
    {
        return str_starts_with($this->path, '/api/') || str_contains((string)$this->header('Accept'), 'application/json');
    }

    public function isHttps(): bool
    {
        return ($this->server['HTTPS'] ?? '') === 'on'
            || (Env::bool('TRUST_PROXY') && ($this->header('X-Forwarded-Proto') === 'https'));
    }
}
