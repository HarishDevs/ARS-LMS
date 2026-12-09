<?php
declare(strict_types=1);

namespace ArsLms\Core;

/**
 * Minimal router. Routes: $r->get('/course/{id}', [Ctl::class,'show'], ['auth','perm:courses.edit']).
 * Middleware names are resolved by the callable passed to setMiddlewareResolver().
 */
final class Router
{
    /** @var list<array{string,string,array,array}> */
    private array $routes = [];
    /** @var callable */
    private $mw;

    public function add(string $method, string $pattern, array|callable $handler, array $middleware = []): void
    {
        $regex = '#^' . preg_replace('#\{([a-z_]+)\}#i', '(?P<$1>[^/]+)', $pattern) . '$#';
        $this->routes[] = [$method, $regex, $handler, $middleware];
    }

    public function get(string $p, array|callable $h, array $m = []): void { $this->add('GET', $p, $h, $m); }
    /** Every POST route is CSRF-protected by default (first middleware). */
    public function post(string $p, array|callable $h, array $m = []): void { $this->add('POST', $p, $h, array_merge(['csrf'], $m)); }

    public function setMiddlewareResolver(callable $fn): void
    {
        $this->mw = $fn;
    }

    public function dispatch(Request $req): Response
    {
        $pathMatched = false;
        foreach ($this->routes as [$method, $regex, $handler, $middleware]) {
            if (!preg_match($regex, $req->path, $m)) {
                continue;
            }
            $pathMatched = true;
            if ($method !== $req->method) {
                continue;
            }
            $req->params = array_filter($m, 'is_string', ARRAY_FILTER_USE_KEY);
            foreach ($middleware as $name) {
                $res = ($this->mw)($name, $req);
                if ($res instanceof Response) {
                    return $res;
                }
            }
            if (is_array($handler)) {
                [$class, $action] = $handler;
                $out = (new $class())->$action($req);
            } else {
                $out = $handler($req);
            }
            return $out instanceof Response ? $out : Response::html((string)$out);
        }
        return $pathMatched
            ? Response::error('method_not_allowed', 'Method not allowed', 405)
            : Response::error('not_found', 'Not found', 404);
    }
}
