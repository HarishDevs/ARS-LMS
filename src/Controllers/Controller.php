<?php
declare(strict_types=1);

namespace ArsLms\Controllers;

use ArsLms\Core\{Db, Request, Response, View};
use ArsLms\Services\{Audit, Auth, Notifier, Permissions};

abstract class Controller
{
    protected function user(): array
    {
        return Auth::user() ?? throw new \RuntimeException('No user');
    }

    protected function uid(): int
    {
        return (int)$this->user()['id'];
    }

    protected function orgId(): int
    {
        return (int)($this->user()['organization_id'] ?? 1);
    }

    protected function can(string $perm): bool
    {
        return Permissions::can($this->uid(), $perm);
    }

    protected function view(string $view, array $data = [], string $layout = 'layouts/learner', int $status = 200): Response
    {
        $u = Auth::user();
        $flash = $_SESSION['flash'] ?? [];
        unset($_SESSION['flash']);
        $common = ['me' => $u, 'flash' => $flash, 'unread' => $u ? Notifier::unreadCount((int)$u['id']) : 0];
        return Response::html(View::render($view, $data + $common, $layout), $status);
    }

    protected function admin(string $view, array $data = [], int $status = 200): Response
    {
        return $this->view($view, $data, 'layouts/admin', $status);
    }

    protected function redirect(string $path): Response
    {
        return Response::redirect(str_starts_with($path, 'http') ? $path : url($path));
    }

    protected function flash(string $type, string $msg): void
    {
        $_SESSION['flash'][] = ['type' => $type, 'msg' => $msg];
    }

    protected function forbidden(string $msg = 'You do not have access to this page.'): Response
    {
        return Response::error('forbidden', $msg, 403);
    }

    protected function notFound(): Response
    {
        return Response::error('not_found', 'Not found.', 404);
    }

    protected function audit(string $action, ?string $type = null, string|int|null $id = null, array|string $details = ''): void
    {
        Audit::log($this->uid(), $action, $type, $id, $details);
    }

    /** @return array{rows:list<array>,page:int,pages:int,total:int} */
    protected function paginate(Request $req, string $countSql, string $sql, array $params, int $per = 20): array
    {
        $total = (int)Db::val($countSql, $params);
        $pages = max(1, (int)ceil($total / $per));
        $page = max(1, min($pages, $req->int('page', 1)));
        $rows = Db::all($sql . ' LIMIT ' . $per . ' OFFSET ' . (($page - 1) * $per), $params);
        return compact('rows', 'page', 'pages', 'total');
    }

    protected function json(Request $req): array
    {
        return $req->json();
    }
}
