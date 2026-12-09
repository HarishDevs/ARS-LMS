<?php
declare(strict_types=1);

namespace ArsLms\Services;

/**
 * Dependency-free PDF writer: multi-page, Helvetica text, rectangles, and embedded PNG images.
 * PNG embedding passes the file's IDAT stream straight through (FlateDecode + PNG predictor), which works for
 * non-interlaced 8-bit RGB/greyscale PNGs — true of every supplied ARS LMS brand asset. Other PNGs are skipped.
 */
final class SimplePdf
{
    /** @var list<string> page content streams */
    private array $pages = [];
    private string $cur = '';
    /** @var array<string,array{n:int,w:int,h:int,data:string,cs:string,colors:int}> */
    private array $images = [];
    /** @var array<int,array<string,bool>> images used per page index */
    private array $pageImages = [];

    public function __construct(private int $w = 595, private int $h = 842)
    {
        $this->pages[] = '';
    }

    public function width(): int { return $this->w; }
    public function height(): int { return $this->h; }

    public function newPage(): void
    {
        $this->pages[count($this->pages) - 1] = $this->cur;
        $this->pages[] = '';
        $this->cur = '';
    }

    public function rect(float $x, float $y, float $w, float $hh, ?array $fill = null, ?array $stroke = null, float $lw = 1): void
    {
        $op = '';
        if ($fill) { $op .= vsprintf('%.3f %.3f %.3f rg ', $fill); }
        if ($stroke) { $op .= vsprintf('%.3f %.3f %.3f RG ', $stroke) . "$lw w "; }
        $this->cur .= $op . sprintf('%.2f %.2f %.2f %.2f re %s' . "\n", $x, $y, $w, $hh, $fill && $stroke ? 'B' : ($fill ? 'f' : 'S'));
    }

    /** Draw text at (x,y) baseline. $color = [r,g,b] 0..1. */
    public function text(string $s, float $x, float $y, int $size = 10, bool $bold = false, array $color = [0.09, 0.17, 0.27]): void
    {
        $this->cur .= sprintf("BT /%s %d Tf %.3f %.3f %.3f rg %.2f %.2f Td (%s) Tj ET\n", $bold ? 'F2' : 'F1', $size, $color[0], $color[1], $color[2], $x, $y, self::escape(self::encode($s)));
    }

    public function textCentered(string $s, float $y, int $size, bool $bold = false, array $color = [0.09, 0.17, 0.27]): void
    {
        $x = max(30.0, ($this->w - self::textWidth($s, $size, $bold)) / 2);
        $this->text($s, $x, $y, $size, $bold, $color);
    }

    /** Draw a PNG file scaled into the box (aspect ratio preserved by passing matching w/h). Returns false when unsupported. */
    public function image(string $pngPath, float $x, float $y, float $w, float $hh): bool
    {
        $img = $this->loadPng($pngPath);
        if (!$img) {
            return false;
        }
        $this->pageImages[count($this->pages) - 1][$pngPath] = true;
        $this->cur .= sprintf("q %.2f 0 0 %.2f %.2f %.2f cm /Im%d Do Q\n", $w, $hh, $x, $y, $img['n']);
        return true;
    }

    /** Image drawn at a given width, height derived from the PNG's own ratio (never stretched). */
    public function imageFitWidth(string $pngPath, float $x, float $y, float $w): ?float
    {
        $img = $this->loadPng($pngPath);
        if (!$img) {
            return null;
        }
        $hh = $w * $img['h'] / $img['w'];
        $this->image($pngPath, $x, $y, $w, $hh);
        return $hh;
    }

    private function loadPng(string $path): ?array
    {
        if (isset($this->images[$path])) {
            return $this->images[$path];
        }
        $d = is_file($path) ? file_get_contents($path) : false;
        if ($d === false || substr($d, 0, 8) !== "\x89PNG\r\n\x1a\n") {
            return null;
        }
        $hdr = unpack('Nw/Nh/Cbd/Cct/Ccm/Cfm/Cil', substr($d, 16, 13));
        if ($hdr['bd'] !== 8 || $hdr['il'] !== 0 || !in_array($hdr['ct'], [0, 2], true)) {
            return null;
        }
        $idat = '';
        $pos = 8;
        while ($pos < strlen($d)) {
            $len = unpack('N', substr($d, $pos, 4))[1];
            $type = substr($d, $pos + 4, 4);
            if ($type === 'IDAT') {
                $idat .= substr($d, $pos + 8, $len);
            }
            $pos += 12 + $len;
        }
        return $this->images[$path] = ['n' => count($this->images) + 1, 'w' => $hdr['w'], 'h' => $hdr['h'], 'data' => $idat,
            'cs' => $hdr['ct'] === 2 ? '/DeviceRGB' : '/DeviceGray', 'colors' => $hdr['ct'] === 2 ? 3 : 1];
    }

    public function output(): string
    {
        $this->pages[count($this->pages) - 1] = $this->cur;
        $objs = [];
        $nPages = count($this->pages);
        // Object numbering: 1 catalog, 2 pages, 3 F1, 4 F2, then images, then (content, page) pairs.
        $objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
        $objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
        $objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
        $next = 5;
        $imgObj = [];
        foreach ($this->images as $path => $im) {
            $imgObj[$path] = $next;
            $objs[$next++] = ['dict' => sprintf('<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace %s /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors %d /BitsPerComponent 8 /Columns %d >> /Length %d >>',
                $im['w'], $im['h'], $im['cs'], $im['colors'], $im['w'], strlen($im['data'])), 'stream' => $im['data']];
        }
        $kids = [];
        foreach ($this->pages as $i => $content) {
            $cn = $next++;
            $pn = $next++;
            $objs[$cn] = ['dict' => '<< /Length ' . strlen($content) . ' >>', 'stream' => $content];
            $xo = '';
            foreach (array_keys($this->pageImages[$i] ?? []) as $path) {
                $xo .= sprintf('/Im%d %d 0 R ', $this->images[$path]['n'], $imgObj[$path]);
            }
            $objs[$pn] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {$this->w} {$this->h}] /Contents $cn 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >>" . ($xo ? " /XObject << $xo>>" : '') . ' >> >>';
            $kids[] = "$pn 0 R";
        }
        $objs[2] = '<< /Type /Pages /Kids [' . implode(' ', $kids) . "] /Count $nPages >>";
        ksort($objs);
        $pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
        $off = [];
        foreach ($objs as $n => $o) {
            $off[$n] = strlen($pdf);
            $pdf .= "$n 0 obj\n" . (is_array($o) ? $o['dict'] . "\nstream\n" . $o['stream'] . "\nendstream" : $o) . "\nendobj\n";
        }
        $xref = strlen($pdf);
        $pdf .= "xref\n0 " . (count($objs) + 1) . "\n0000000000 65535 f \n";
        foreach ($off as $o) {
            $pdf .= sprintf("%010d 00000 n \n", $o);
        }
        return $pdf . "trailer\n<< /Size " . (count($objs) + 1) . " /Root 1 0 R >>\nstartxref\n$xref\n%%EOF";
    }

    public static function encode(string $s): string
    {
        $c = @mb_convert_encoding($s, 'Windows-1252', 'UTF-8');
        return $c === false ? preg_replace('/[^\x20-\x7E]/', '?', $s) : $c;
    }

    public static function escape(string $s): string
    {
        return strtr($s, ['\\' => '\\\\', '(' => '\\(', ')' => '\\)', "\r" => '', "\n" => ' ']);
    }

    /** Rough Helvetica width estimate (avg glyph ≈ 0.52 em; bold ≈ 0.56). */
    public static function textWidth(string $s, int $size, bool $bold = false): float
    {
        return mb_strlen($s) * $size * ($bold ? 0.56 : 0.52);
    }
}
