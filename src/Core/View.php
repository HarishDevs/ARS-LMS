<?php
declare(strict_types=1);

namespace ArsLms\Core;

final class View
{
    public static string $dir = '';

    /** Variables a view sets for its layout (page title, extra scripts, description). */
    private const EXPORTS = ['title', 'scripts', 'desc'];
    private static array $exports = [];

    public static function esc(mixed $v): string
    {
        return htmlspecialchars((string)$v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    /** Render a view inside an optional layout. $data keys become local variables. */
    public static function render(string $view, array $data = [], ?string $layout = null): string
    {
        self::$exports = [];
        $content = self::capture($view, $data);
        if ($layout === null) {
            return $content;
        }
        return self::capture($layout, array_merge($data, self::$exports, ['content' => $content]));
    }

    public static function partial(string $view, array $data = []): string
    {
        return self::capture($view, $data);
    }

    private static function capture(string $view, array $data): string
    {
        $file = self::$dir . '/' . $view . '.php';
        if (!preg_match('#^[a-z0-9_/\-]+$#i', $view) || !is_file($file)) {
            throw new \RuntimeException("View not found: $view");
        }
        extract($data, EXTR_SKIP);
        ob_start();
        try {
            include $file;
            foreach (self::EXPORTS as $k) {
                if (isset($$k) && str_starts_with($view, 'layouts/') === false) {
                    self::$exports[$k] = $$k;
                }
            }
        } catch (\Throwable $e) {
            ob_end_clean();
            throw $e;
        }
        return (string)ob_get_clean();
    }
}
