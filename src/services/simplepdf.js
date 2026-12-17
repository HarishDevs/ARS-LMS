'use strict';
const fs = require('fs');

/**
 * Dependency-free PDF writer: multi-page, Helvetica text, rectangles and embedded PNG images.
 * PNG embedding passes the IDAT stream straight through (FlateDecode + PNG predictor): non-interlaced 8-bit
 * RGB/greyscale PNGs only (true of every ARS LMS brand asset); other PNGs are skipped.
 */
const CP1252 = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89,
  0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96,
  0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };

/** UTF-8 JS string -> "binary" string of Windows-1252 bytes (unmappable -> '?'). */
function encode(s) {
  let out = '';
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c < 0x80 || (c >= 0xA0 && c <= 0xFF)) out += String.fromCharCode(c);
    else if (CP1252[c]) out += String.fromCharCode(CP1252[c]);
    else out += '?';
  }
  return out;
}
const escape = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/\r/g, '').replace(/\n/g, ' ');
const textWidth = (s, size, bold = false) => [...String(s)].length * size * (bold ? 0.56 : 0.52);
const f = (n, d = 2) => Number(n).toFixed(d);

class SimplePdf {
  constructor(w = 595, h = 842) {
    this.w = w; this.h = h; this.pages = ['']; this.cur = ''; this.images = new Map(); this.pageImages = [{}];
  }
  newPage() { this.pages[this.pages.length - 1] = this.cur; this.pages.push(''); this.pageImages.push({}); this.cur = ''; }
  rect(x, y, w, h, fill = null, stroke = null, lw = 1) {
    let op = '';
    if (fill) op += `${f(fill[0], 3)} ${f(fill[1], 3)} ${f(fill[2], 3)} rg `;
    if (stroke) op += `${f(stroke[0], 3)} ${f(stroke[1], 3)} ${f(stroke[2], 3)} RG ${lw} w `;
    this.cur += `${op}${f(x)} ${f(y)} ${f(w)} ${f(h)} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}\n`;
  }
  text(s, x, y, size = 10, bold = false, color = [0.09, 0.17, 0.27]) {
    this.cur += `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${f(color[0], 3)} ${f(color[1], 3)} ${f(color[2], 3)} rg ${f(x)} ${f(y)} Td (${escape(encode(s))}) Tj ET\n`;
  }
  textCentered(s, y, size, bold = false, color = [0.09, 0.17, 0.27]) {
    this.text(s, Math.max(30, (this.w - textWidth(s, size, bold)) / 2), y, size, bold, color);
  }
  loadPng(path) {
    if (this.images.has(path)) return this.images.get(path);
    let d; try { d = fs.readFileSync(path); } catch (_) { return null; }
    if (d.length < 33 || d.subarray(0, 8).toString('latin1') !== '\x89PNG\r\n\x1a\n') return null;
    const w = d.readUInt32BE(16); const h = d.readUInt32BE(20);
    const bd = d[24]; const ct = d[25]; const il = d[28];
    if (bd !== 8 || il !== 0 || ![0, 2].includes(ct)) return null;
    const idat = []; let pos = 8;
    while (pos < d.length) {
      const len = d.readUInt32BE(pos); const type = d.subarray(pos + 4, pos + 8).toString('latin1');
      if (type === 'IDAT') idat.push(d.subarray(pos + 8, pos + 8 + len));
      pos += 12 + len;
    }
    const img = { n: this.images.size + 1, w, h, data: Buffer.concat(idat), cs: ct === 2 ? '/DeviceRGB' : '/DeviceGray', colors: ct === 2 ? 3 : 1 };
    this.images.set(path, img);
    return img;
  }
  image(path, x, y, w, h) {
    const img = this.loadPng(path);
    if (!img) return false;
    this.pageImages[this.pages.length - 1][path] = true;
    this.cur += `q ${f(w)} 0 0 ${f(h)} ${f(x)} ${f(y)} cm /Im${img.n} Do Q\n`;
    return true;
  }
  /** Draw at a given width, height from the PNG's own ratio (never stretched). Returns height or null. */
  imageFitWidth(path, x, y, w) {
    const img = this.loadPng(path);
    if (!img) return null;
    const h = (w * img.h) / img.w;
    this.image(path, x, y, w, h);
    return h;
  }
  output() {
    this.pages[this.pages.length - 1] = this.cur;
    const objs = new Map();
    objs.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
    objs.set(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    objs.set(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    let next = 5; const imgObj = {};
    for (const [path, im] of this.images) {
      imgObj[path] = next;
      objs.set(next++, { dict: `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace ${im.cs} /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors ${im.colors} /BitsPerComponent 8 /Columns ${im.w} >> /Length ${im.data.length} >>`, stream: im.data });
    }
    const kids = [];
    this.pages.forEach((content, i) => {
      const cn = next++; const pn = next++;
      const buf = Buffer.from(content, 'latin1');
      objs.set(cn, { dict: `<< /Length ${buf.length} >>`, stream: buf });
      let xo = '';
      for (const path of Object.keys(this.pageImages[i] || {})) xo += `/Im${this.images.get(path).n} ${imgObj[path]} 0 R `;
      objs.set(pn, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.w} ${this.h}] /Contents ${cn} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xo ? ` /XObject << ${xo}>>` : ''} >> >>`);
      kids.push(`${pn} 0 R`);
    });
    objs.set(2, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${this.pages.length} >>`);
    const parts = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')]; let len = parts[0].length;
    const off = {};
    const push = (b) => { const buf = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); parts.push(buf); len += buf.length; };
    for (const n of [...objs.keys()].sort((a, b) => a - b)) {
      off[n] = len;
      const o = objs.get(n);
      push(`${n} 0 obj\n`);
      if (typeof o === 'string') push(o); else { push(o.dict + '\nstream\n'); push(o.stream); push('\nendstream'); }
      push('\nendobj\n');
    }
    const xref = len; const count = objs.size + 1;
    let x = `xref\n0 ${count}\n0000000000 65535 f \n`;
    for (const n of Object.keys(off).map(Number).sort((a, b) => a - b)) x += String(off[n]).padStart(10, '0') + ' 00000 n \n';
    push(x + `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return Buffer.concat(parts);
  }
}

module.exports = { SimplePdf, encode, escape, textWidth };
