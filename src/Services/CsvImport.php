<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\{Db, Validator};

/**
 * Bulk user import from CSV (Excel: Save As CSV). Validate-then-commit with per-row errors.
 * Columns: employee_id,name,email,mobile,department,designation,manager_employee_id,role,password
 */
final class CsvImport
{
    public const COLUMNS = ['employee_id', 'name', 'email', 'mobile', 'department', 'designation', 'manager_employee_id', 'role', 'password'];

    /** Pure: parse text into rows keyed by header. @return array{rows:list<array>,errors:list<string>} */
    public static function parse(string $csv): array
    {
        $csv = preg_replace('/^\xEF\xBB\xBF/', '', $csv); // strip BOM
        $fh = fopen('php://memory', 'r+');
        fwrite($fh, (string)$csv);
        rewind($fh);
        $header = fgetcsv($fh, 0, ',', '"', '\\');
        if (!$header) {
            return ['rows' => [], 'errors' => ['File is empty.']];
        }
        $header = array_map(fn($h) => strtolower(trim((string)$h)), $header);
        $errors = [];
        foreach (['employee_id', 'name', 'email'] as $req) {
            if (!in_array($req, $header, true)) {
                $errors[] = "Missing required column: $req";
            }
        }
        if ($errors) {
            return ['rows' => [], 'errors' => $errors];
        }
        $rows = [];
        $seenEmp = [];
        $seenEmail = [];
        $line = 1;
        while (($r = fgetcsv($fh, 0, ',', '"', '\\')) !== false) {
            $line++;
            if ($r === [null] || implode('', $r) === '') {
                continue;
            }
            $row = [];
            foreach ($header as $i => $h) {
                $row[$h] = trim((string)($r[$i] ?? ''));
            }
            [, $e] = Validator::check($row, ['employee_id' => 'required|max:50', 'name' => 'required|max:150', 'email' => 'required|email|max:190']);
            if (isset($seenEmp[$row['employee_id']])) {
                $e['employee_id'] = 'Duplicate employee_id in file.';
            }
            if (isset($seenEmail[strtolower($row['email'])])) {
                $e['email'] = 'Duplicate email in file.';
            }
            $seenEmp[$row['employee_id']] = true;
            $seenEmail[strtolower($row['email'])] = true;
            foreach ($e as $msg) {
                $errors[] = "Line $line: $msg";
            }
            $rows[] = $row;
        }
        fclose($fh);
        if (!$rows && !$errors) {
            $errors[] = 'No data rows found.';
        }
        return ['rows' => $rows, 'errors' => $errors];
    }

    /** Commit rows (only when parse() reported zero errors). Existing employee_id => update. */
    public static function commit(array $rows, int $orgId, int $actorId): array
    {
        $created = $updated = 0;
        $generated = [];
        Db::transaction(function () use ($rows, $orgId, &$created, &$updated, &$generated) {
            foreach ($rows as $r) {
                $dept = self::lookup('departments', $orgId, $r['department'] ?? '');
                $desig = self::lookup('designations', $orgId, $r['designation'] ?? '');
                $existing = Db::one('SELECT id FROM users WHERE organization_id = ? AND employee_id = ?', [$orgId, $r['employee_id']]);
                $data = ['name' => $r['name'], 'email' => $r['email'], 'mobile' => $r['mobile'] ?: null,
                         'department_id' => $dept, 'designation_id' => $desig];
                if ($existing) {
                    Db::update('users', $data, 'id = ?', [$existing['id']]);
                    $uid = (int)$existing['id'];
                    $updated++;
                } else {
                    $pw = $r['password'] ?? '';
                    if ($pw === '' || Validator::passwordErrors($pw)) {
                        $pw = self::randomPassword();
                        $generated[$r['employee_id']] = $pw;
                    }
                    $uid = Db::insert('users', $data + [
                        'organization_id' => $orgId, 'employee_id' => $r['employee_id'],
                        'password_hash' => password_hash($pw, PASSWORD_DEFAULT), 'must_change_password' => 1,
                    ]);
                    $created++;
                    $role = Db::val('SELECT id FROM roles WHERE slug = ?', [$r['role'] ?: 'learner']) ?: Db::val("SELECT id FROM roles WHERE slug = 'learner'");
                    Db::insert('user_roles', ['user_id' => $uid, 'role_id' => $role]);
                }
                Assignments::applyRulesToUser($uid);
            }
            // Second pass: managers (all employees now exist)
            foreach ($rows as $r) {
                if (!empty($r['manager_employee_id'])) {
                    $m = Db::val('SELECT id FROM users WHERE organization_id = ? AND employee_id = ?', [$orgId, $r['manager_employee_id']]);
                    if ($m) {
                        Db::exec('UPDATE users SET manager_id = ? WHERE organization_id = ? AND employee_id = ?', [$m, $orgId, $r['employee_id']]);
                    }
                }
            }
        });
        Audit::log($actorId, 'users.import', 'user', null, ['created' => $created, 'updated' => $updated]);
        return ['created' => $created, 'updated' => $updated, 'generated_passwords' => $generated];
    }

    private static function lookup(string $table, int $orgId, string $name): ?int
    {
        if ($name === '' || !in_array($table, ['departments', 'designations'], true)) {
            return null;
        }
        $id = Db::val("SELECT id FROM $table WHERE organization_id = ? AND name = ?", [$orgId, $name]);
        return $id ? (int)$id : Db::insert($table, ['organization_id' => $orgId, 'name' => $name]);
    }

    public static function randomPassword(): string
    {
        $chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
        $pw = '';
        for ($i = 0; $i < 12; $i++) {
            $pw .= $chars[random_int(0, strlen($chars) - 1)];
        }
        return $pw . 'aA1'; // guarantees policy compliance
    }
}
