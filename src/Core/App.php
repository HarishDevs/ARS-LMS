<?php
declare(strict_types=1);

namespace ArsLms\Core;

use ArsLms\Services\{Audit, Auth, Permissions, Settings};

/** Front controller: bootstrap, security headers, middleware, error handling. */
final class App
{
    public static function root(): string
    {
        return dirname(__DIR__, 2);
    }

    public static function boot(): void
    {
        Env::load(self::root() . '/.env');
        date_default_timezone_set('UTC');
        Logger::$dir = self::root() . '/storage/logs';
        View::$dir = self::root() . '/views';
        $cfg = require self::root() . '/config/permissions.php';
        // Brand config is the single source for name/tagline/colour; Settings (DB) may still override at runtime.
        $cfg['settings']['app.name'] = (string)\ArsLms\Brand::get('APP_NAME');
        $cfg['settings']['app.tagline'] = (string)\ArsLms\Brand::get('APP_TAGLINE');
        $cfg['settings']['app.primary_color'] = (string)\ArsLms\Brand::get('BRAND_PRIMARY_COLOR');
        $cfg['settings']['mail.from_name'] = (string)\ArsLms\Brand::get('APP_NAME');
        Settings::$defaults = $cfg['settings'];
        $debug = Env::bool('APP_DEBUG');
        ini_set('display_errors', $debug ? '1' : '0');
        ini_set('log_errors', '1');
        ini_set('error_log', self::root() . '/storage/logs/php-error.log');
        error_reporting(E_ALL);
    }

    public static function handle(): void
    {
        self::boot();
        $req = Request::fromGlobals();
        Audit::$ip = $req->ip();
        try {
            Auth::startSession($req);
            $router = new Router();
            $router->setMiddlewareResolver(fn(string $n, Request $r) => self::middleware($n, $r));
            (require self::root() . '/config/routes.php')($router);
            $res = self::maintenance($req) ?? $router->dispatch($req);
            if ($req->method === 'POST' && !str_starts_with($req->path, '/api/') && $res->status === 404) {
                $res = Response::html(View::render('errors/404', [], 'layouts/auth'), 404);
            }
            if ($res->status >= 400 && !$req->isJson() && ($res->headers['Content-Type'] ?? '') === 'application/json; charset=utf-8') {
                $res = self::errorPage($res);
            }
        } catch (\Throwable $e) {
            Logger::error('unhandled', ['path' => $req->path, 'err' => $e->getMessage(), 'at' => $e->getFile() . ':' . $e->getLine()]);
            $res = $req->isJson()
                ? Response::error('server_error', 'Something went wrong.', 500)
                : Response::html(View::render('errors/500', ['debug' => Env::bool('APP_DEBUG') ? $e->getMessage() : null], 'layouts/auth'), 500);
        }
        self::securityHeaders($res, $req);
        $res->send();
    }

    private static function errorPage(Response $res): Response
    {
        $d = json_decode($res->body, true);
        $code = $res->status;
        if (!is_array($d) || !isset($d['error'])) {
            return $res;
        }
        $view = in_array($code, [403, 404, 419, 429, 503], true) ? "errors/$code" : 'errors/500';
        try {
            return Response::html(View::render($view, ['message' => $d['error']['message']], 'layouts/auth'), $code);
        } catch (\Throwable) {
            return $res;
        }
    }

    private static function maintenance(Request $req): ?Response
    {
        if (!Settings::bool('maintenance.enabled') || in_array($req->path, ['/login', '/logout', '/manifest.webmanifest', '/offline'], true)) {
            return null;
        }
        $id = Auth::id();
        if ($id && Permissions::can($id, 'settings.manage')) {
            return null;
        }
        return Response::html(View::render('errors/503', ['message' => Settings::get('maintenance.message')], 'layouts/auth'), 503)->withHeader('Retry-After', '600');
    }

    public static function securityHeaders(Response $res, Request $req): void
    {
        $nonceless = "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; "
            . "script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; worker-src 'self' blob:; manifest-src 'self'";
        $res->headers += [
            'X-Content-Type-Options' => 'nosniff',
            'X-Frame-Options' => 'DENY',
            'Referrer-Policy' => 'strict-origin-when-cross-origin',
            'Permissions-Policy' => 'camera=(), microphone=(), geolocation=()',
            'Content-Security-Policy' => $nonceless,
        ];
        if ($req->isHttps()) {
            $res->headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
        }
        if (!isset($res->headers['Cache-Control']) && ($res->headers['Content-Type'] ?? '') !== '' && str_starts_with($res->headers['Content-Type'], 'text/html')) {
            $res->headers['Cache-Control'] = 'no-store';
        }
    }

    /** Middleware: auth, guest, csrf, perm:x, anyperm:a,b, nopwchange */
    private static function middleware(string $name, Request $req): ?Response
    {
        [$n, $arg] = array_pad(explode(':', $name, 2), 2, null);
        switch ($n) {
            case 'csrf':
                return Csrf::check($req) ? null : Response::error('csrf', 'Your session expired or the request was not verified. Reload the page and try again.', 419);
            case 'guest':
                return Auth::user() ? Response::redirect(url('/')) : null;
            case 'auth':
                $u = Auth::user();
                if (!$u) {
                    return $req->isJson() ? Response::error('unauthenticated', 'Please sign in.', 401) : Response::redirect(url('/login'));
                }
                if ($u['must_change_password'] && !in_array($req->path, ['/account/password', '/logout'], true) && $req->method === 'GET') {
                    return Response::redirect(url('/account/password'));
                }
                return null;
            case 'perm':
                $id = Auth::id();
                return ($id && Permissions::can($id, (string)$arg)) ? null : Response::error('forbidden', 'You do not have permission to do this.', 403);
            case 'anyperm':
                $id = Auth::id();
                return ($id && Permissions::canAny($id, explode(',', (string)$arg))) ? null : Response::error('forbidden', 'You do not have permission to do this.', 403);
            default:
                throw new \LogicException("Unknown middleware $name");
        }
    }
}
