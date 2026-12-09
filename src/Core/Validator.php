<?php
declare(strict_types=1);

namespace ArsLms\Core;

/**
 * Tiny rule validator. Rules: required|string|int|email|min:N|max:N|in:a,b|date|bool|regex:/../
 */
final class Validator
{
    /** @return array{0: array<string,mixed>, 1: array<string,string>} [clean, errors] */
    public static function check(array $input, array $rules): array
    {
        $clean = [];
        $errors = [];
        foreach ($rules as $field => $ruleStr) {
            $rs = is_array($ruleStr) ? $ruleStr : explode('|', $ruleStr);
            $v = $input[$field] ?? null;
            if (is_string($v)) {
                $v = trim($v);
            }
            $empty = $v === null || $v === '';
            $required = in_array('required', $rs, true);
            if ($empty) {
                if ($required) {
                    $errors[$field] = self::label($field) . ' is required.';
                }
                $clean[$field] = null;
                continue;
            }
            foreach ($rs as $r) {
                [$name, $arg] = array_pad(explode(':', $r, 2), 2, null);
                $err = match ($name) {
                    'string' => is_string($v) ? null : 'must be text',
                    'int' => filter_var($v, FILTER_VALIDATE_INT) !== false ? null : 'must be a whole number',
                    'email' => filter_var($v, FILTER_VALIDATE_EMAIL) ? null : 'must be a valid email',
                    'min' => self::len($v) >= (float)$arg || (is_numeric($v) && (float)$v >= (float)$arg) ? null : "must be at least $arg",
                    'max' => (is_numeric($v) ? (float)$v <= (float)$arg : self::len($v) <= (float)$arg) ? null : "must be at most $arg",
                    'in' => in_array((string)$v, explode(',', (string)$arg), true) ? null : 'has an invalid value',
                    'date' => (bool)\DateTime::createFromFormat('Y-m-d', (string)$v) ? null : 'must be a date (YYYY-MM-DD)',
                    'bool' => in_array($v, [0, 1, '0', '1', true, false, 'on'], true) ? null : 'must be yes/no',
                    'regex' => preg_match((string)$arg, (string)$v) ? null : 'has an invalid format',
                    default => null,
                };
                if ($err !== null) {
                    $errors[$field] = self::label($field) . ' ' . $err . '.';
                    break;
                }
            }
            if (!isset($errors[$field])) {
                $clean[$field] = in_array('int', $rs, true) ? (int)$v : $v;
            }
        }
        return [$clean, $errors];
    }

    private static function len(mixed $v): float
    {
        return is_string($v) ? (float)mb_strlen($v) : -INF;
    }

    private static function label(string $f): string
    {
        return ucfirst(str_replace('_', ' ', preg_replace('/_id$/', '', $f)));
    }

    /** Password policy shared by every place that sets a password. */
    public static function passwordErrors(string $pw, int $minLen = 10): array
    {
        $e = [];
        if (mb_strlen($pw) < $minLen) {
            $e[] = "At least $minLen characters.";
        }
        if (!preg_match('/[a-z]/', $pw)) {
            $e[] = 'At least one lowercase letter.';
        }
        if (!preg_match('/[A-Z]/', $pw)) {
            $e[] = 'At least one uppercase letter.';
        }
        if (!preg_match('/\d/', $pw)) {
            $e[] = 'At least one digit.';
        }
        return $e;
    }
}
