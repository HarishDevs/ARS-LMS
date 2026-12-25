'use strict';
/**
 * Draws every ARS LMS brand image as SVG (public/assets/brand/svg) and lists the PNG renders in
 * public/assets/brand/render.json. Run: node tools/brand-assets.js, then render the list with any headless browser.
 * Letters are drawn as paths, so the wordmark never depends on installed fonts.
 */
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'public', 'assets', 'brand');
const SVG = path.join(OUT, 'svg');
fs.mkdirSync(SVG, { recursive: true });

const C = { navy: '#0A2455', deep: '#061737', blue: '#0B55B0', sky: '#5AA9F5', red: '#D81F2A', gold: '#F5B324', steel: '#5B6B82', plate: '#F3F5F8', line: '#D9E0EA', white: '#FFFFFF' };
const FONT = "font-family=\"'Segoe UI', Arial, sans-serif\"";
const renders = [];
const svg = (w, h, body, vb = `0 0 ${w} ${h}`) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb}">${body}</svg>\n`;
function write(name, w, h, body, pngs = []) {
  fs.writeFileSync(path.join(SVG, name + '.svg'), svg(w, h, body));
  for (const [file, pw, ph] of pngs) renders.push({ svg: `svg/${name}.svg`, png: file, w: pw, h: ph });
}

/* ---------- wordmark ---------- */
const L = {
  A: { w: 96, d: 'M0 100L34 0H62L96 100H70L64.5 82H31.5L26 100ZM37.5 62H58.5L48 28Z' },
  R: { w: 84, d: 'M0 0H48C70 0 80 12 80 31C80 46 73 55 62 59L84 100H57L40 64H24V100H0ZM24 21V44H45C52 44 56 40 56 32.5C56 25 52 21 45 21Z' },
  S: { w: 78, d: 'M74 29H50C49 22 44 19 38 19C31 19 27 22 27 27C27 33 34 35 46 38C65 42 77 50 77 69C77 89 61 101 39 101C16 101 1 89 0 69H25C26 77 31 81 40 81C47 81 52 78 52 73C52 66 43 64 32 61C14 56 3 48 3 30C3 11 18 -1 39 -1C60 -1 73 11 74 29Z' },
  L: { w: 66, d: 'M0 0H24V79H66V100H0Z' },
  M: { w: 104, d: 'M0 0H32L52 56L72 0H104V100H82V32L62 88H42L22 32V100H0Z' },
};
const letter = (k, x, fill) => `<path transform="translate(${x} 0)" fill="${fill}" fill-rule="evenodd" d="${L[k].d}"/>`;
/** The red blade across the A, with a keyline in the background colour. */
const swoosh = (bg) => `<path d="M-14 60C18 82 62 76 106 45L95 74C60 97 12 93 -14 60Z" fill="${C.red}" stroke="${bg}" stroke-width="5" stroke-linejoin="round"/>`;
const ars = (fill, bg) => `${letter('A', 0, fill)}${swoosh(bg)}${letter('R', 104, fill)}${letter('S', 196, fill)}`; // 274 x 100
const lms = (fill) => `<g transform="skewX(-10)">${letter('L', 0, fill)}${letter('M', 76, fill)}${letter('S', 190, fill)}</g>`; // ~268 x 100

/* ---------- mark: open book, screen with play, graduation cap (200 x 192) ---------- */
function mark(k) {
  return `<g stroke-linejoin="round" stroke-linecap="round">
  <path d="M100 4L170 31L100 58L30 31Z" fill="${k.cap}"/>
  <path d="M62 46V72C80 86 120 86 138 72V46L100 61Z" fill="${k.cap}"/>
  <path d="M104 31L154 39V70" fill="none" stroke="${C.gold}" stroke-width="4"/>
  <path d="M147 68H161L165 92H143Z" fill="${C.gold}"/>
  <path d="M14 94C46 84 76 92 97 113V167C74 148 46 142 14 149Z" fill="${k.page}" stroke="${k.edge}" stroke-width="6"/>
  <path d="M186 94C154 84 124 92 103 113V167C126 148 154 142 186 149Z" fill="${k.page}" stroke="${k.edge}" stroke-width="6"/>
  <path d="M6 154V163C42 157 76 165 100 187C124 165 158 157 194 163V154C158 148 124 156 100 177C76 156 42 148 6 154Z" fill="${C.red}"/>
  <rect x="62" y="66" width="76" height="52" rx="7" fill="${C.white}" stroke="${k.screen}" stroke-width="7"/>
  <path d="M91 79L116 92L91 105Z" fill="${C.red}"/>
  <path d="M50 124H150C149 130 145 132 139 132H61C55 132 51 130 50 124Z" fill="${k.screen}"/>
</g>`;
}
const onLight = { cap: C.navy, page: C.white, edge: C.blue, screen: C.navy };
const onDark = { cap: C.blue, page: C.white, edge: C.sky, screen: C.deep };

/* Ribbed reinforcement bar, the product ARS rolls: used as the one texture. */
const rebar = (id, colour, opacity) => `<pattern id="${id}" width="26" height="44" patternUnits="userSpaceOnUse" patternTransform="rotate(32)">
  <g stroke="${colour}" stroke-opacity="${opacity}" fill="none" stroke-width="2"><path d="M4 0V44M22 0V44M4 8L22 16M4 30L22 38"/></g></pattern>`;

/* ---------- logos ---------- */
function lockup(dark) {
  const fg = dark ? C.white : C.navy; const bg = dark ? C.navy : C.white; const sub = dark ? '#BFD3F2' : C.steel;
  return `<g transform="translate(6 8) scale(.96)">${mark(dark ? onDark : onLight)}</g>
  <g transform="translate(236 28)">${ars(fg, bg)}<g transform="translate(316 0)">${lms(dark ? C.sky : C.blue)}</g></g>
  <text x="236" y="172" ${FONT} font-size="30" font-weight="700" fill="${sub}" textLength="560" lengthAdjust="spacing">LEARNING MANAGEMENT SYSTEM</text>`;
}
write('logo-light', 840, 200, lockup(false), [['logo-light.png', 1680, 400]]);
write('logo-dark', 840, 200, lockup(true), [['logo-dark.png', 1680, 400]]);
fs.writeFileSync(path.join(SVG, 'logo-light-card.svg'), svg(840, 200, `<rect width="840" height="200" fill="#fff"/>${lockup(false)}`)); // for PDFs (opaque)
renders.push({ svg: 'svg/logo-light-card.svg', png: 'logo-print.png', w: 1260, h: 300, opaque: true });
write('mark', 200, 192, mark(onLight), [['mark.png', 600, 576]]);

/* ---------- favicon: white A with the blade ---------- */
const fav = `<rect width="128" height="128" rx="26" fill="${C.navy}"/><g transform="translate(22 16) scale(.9)">${letter('A', 0, C.white)}${swoosh(C.navy)}</g>`;
write('favicon', 128, 128, fav, [16, 32, 48, 64].map((s) => [`favicon-${s}.png`, s, s]));

/* ---------- app icons ---------- */
const tile = (rx, scale) => `<rect width="512" height="512" rx="${rx}" fill="${C.navy}"/><defs>${rebar('r', C.white, 0.07)}</defs><rect width="512" height="512" rx="${rx}" fill="url(#r)"/>
<g transform="translate(256 256) scale(${scale})"><g transform="translate(-200 -224) scale(2)">${mark(onDark)}</g><g transform="translate(-124 170) scale(.9)">${ars(C.white, C.navy)}</g></g>`;
write('app-icon', 512, 512, tile(108, 0.86), [72, 96, 128, 144, 152, 192, 384, 512].map((s) => [`icon-${s}.png`, s, s]));
write('app-icon-maskable', 512, 512, tile(0, 0.66), [['maskable-512.png', 512, 512], ['apple-180.png', 180, 180]]);

/* ---------- illustrations ---------- */
const book = (x, y, c, w = 150) => `<g transform="translate(${x} ${y})"><rect width="${w}" height="34" rx="5" fill="${c}"/><rect x="${w - 30}" y="6" width="24" height="22" fill="#fff" opacity=".92"/><rect x="14" width="6" height="34" fill="#fff" opacity=".35"/></g>`;
const certificate = (x, y) => `<g transform="translate(${x} ${y})"><rect width="190" height="136" rx="10" fill="#fff"/><rect x="10" y="10" width="170" height="116" rx="5" fill="none" stroke="${C.line}" stroke-width="3"/>
<path d="M46 40H144M58 60H132M58 76H118" stroke="${C.navy}" stroke-width="7" stroke-linecap="round" opacity=".8"/><circle cx="142" cy="100" r="20" fill="${C.gold}"/><path d="M134 114L130 138L142 130L154 138L150 114Z" fill="${C.red}"/><path d="M133 100L140 107L152 93" stroke="#fff" stroke-width="5" fill="none"/></g>`;
const progressCard = (x, y) => `<g transform="translate(${x} ${y})"><rect width="200" height="96" rx="12" fill="#fff"/><circle cx="48" cy="48" r="26" fill="none" stroke="${C.line}" stroke-width="10"/><path d="M48 22A26 26 0 1 1 23 56" fill="none" stroke="${C.blue}" stroke-width="10" stroke-linecap="round"/>
<path d="M92 36H176M92 58H150" stroke="${C.navy}" stroke-width="9" stroke-linecap="round" opacity=".75"/></g>`;
const scene = `<g transform="translate(0 0)"><path d="M30 470C190 590 520 560 760 300" fill="none" stroke="${C.red}" stroke-width="14" stroke-linecap="round"/><path d="M60 510C240 610 540 570 772 340" fill="none" stroke="${C.sky}" stroke-width="5" stroke-linecap="round" opacity=".7"/>
<g transform="translate(190 80) scale(2.1)">${mark(onDark)}</g>
${book(590, 418, C.blue)}${book(578, 384, C.gold)}${book(598, 350, '#1C8A5B', 138)}
${certificate(30, 110)}${progressCard(565, 70)}</g>`;
write('hero', 800, 600, scene, [['hero.png', 1600, 1200]]);
const wide = (w, h, s, tx, ty, textY, size) => `<rect width="${w}" height="${h}" fill="${C.navy}"/><defs>${rebar('r', C.white, 0.06)}</defs><rect width="${w}" height="${h}" fill="url(#r)"/>
<g transform="translate(${tx} ${ty}) scale(${s})">${scene}</g><g transform="translate(80 ${textY}) scale(${size})">${lockup(true)}</g>`;
write('banner-wide', 1600, 500, wide(1600, 500, 0.74, 940, 40, 150, 0.95), [['banner-wide.png', 1600, 500]]);
write('banner-mobile', 800, 450, wide(800, 450, 0.5, 200, 150, 30, 0.76), [['banner-mobile.png', 1280, 720]]);
write('share', 1200, 630, wide(1200, 630, 0.75, 500, 180, 70, 0.9), [['share.png', 1200, 630]]);
write('splash', 1080, 1920, `<rect width="1080" height="1920" fill="${C.navy}"/><defs>${rebar('r', C.white, 0.06)}</defs><rect width="1080" height="1920" fill="url(#r)"/>
<g transform="translate(100 420) scale(1.1)">${scene}</g><g transform="translate(120 1260)">${lockup(true)}</g>`, [['splash.png', 1080, 1920]]);

/* ---------- course covers ---------- */
const art = {
  safety: '<path d="M-150 40C-150-70-80-130 0-130S150-70 150 40Z" fill="#F5B324"/><path d="M-30-126h60v100h-60z" fill="#fff" opacity=".45"/><rect x="-185" y="36" width="370" height="40" rx="20" fill="#fff"/>',
  quality: '<circle r="130" fill="#fff"/><path d="M-62 4L-16 50L72-42" fill="none" stroke="#0B55B0" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/><path d="M-70 110L-100 200L-45 172L-20 205L0 134ZM70 110L100 200L45 172L20 205L0 134Z" fill="#D81F2A"/>',
  operations: '<g fill="#fff"><circle r="100"/>' + Array.from({ length: 8 }, (_, i) => `<rect x="-26" y="-148" width="52" height="66" rx="8" transform="rotate(${i * 45})"/>`).join('') + '</g><circle r="44" fill="#0B55B0"/><circle r="16" fill="#D81F2A"/>',
  technology: '<rect x="-170" y="-115" width="340" height="215" rx="16" fill="#fff"/><rect x="-148" y="-93" width="296" height="171" fill="#0A2455"/><path d="M-210 108H210C206 132 190 140 166 140H-166C-190 140-206 132-210 108Z" fill="#fff"/><path d="M-30-52L40-8L-30 36Z" fill="#D81F2A"/>',
  people: '<g fill="#fff"><circle cy="-70" r="55"/><path d="M-90 110C-90 30-50 0 0 0S90 30 90 110Z"/><circle cx="-140" cy="-30" r="38" opacity=".65"/><path d="M-200 110C-200 50-175 24-140 24S-100 45-100 110Z" opacity=".65"/><circle cx="140" cy="-30" r="38" opacity=".65"/><path d="M200 110C200 50 175 24 140 24S100 45 100 110Z" opacity=".65"/></g>',
  general: '<g transform="translate(-200 -190) scale(2)">' + mark(onDark) + '</g>',
};
const grounds = { safety: C.navy, quality: C.blue, operations: C.deep, technology: C.blue, people: C.navy, general: C.deep };
for (const [k, shape] of Object.entries(art)) {
  write('cover-' + k, 640, 360, `<rect width="640" height="360" fill="${grounds[k]}"/><defs>${rebar('r', C.white, 0.09)}</defs><rect width="640" height="360" fill="url(#r)"/>
<path d="M-20 330C190 400 440 350 660 210" fill="none" stroke="${C.red}" stroke-width="12"/><g transform="translate(320 165) scale(.78)">${shape}</g>`);
}

/* ---------- feature icons and empty states ---------- */
const s = `fill="none" stroke="${C.blue}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"`;
const icons = {
  courses: `<path d="M20 30C38 24 54 28 64 40C74 28 90 24 108 30V94C90 88 74 92 64 102C54 92 38 88 20 94ZM64 40V102" ${s}/>`,
  video: `<rect x="18" y="28" width="92" height="66" rx="10" ${s}/><path d="M54 46L80 61L54 76Z" fill="${C.red}"/><path d="M40 108H88" ${s}/>`,
  assessments: `<rect x="28" y="22" width="72" height="88" rx="10" ${s}/><path d="M48 22V16H80V22M44 52L52 60L66 46" ${s}/><path d="M44 84H84" stroke="${C.red}" stroke-width="6" stroke-linecap="round"/>`,
  certificates: `<circle cx="64" cy="50" r="32" ${s}/><path d="M48 80L40 112L64 98L88 112L80 80" ${s}/><path d="M51 50L60 59L78 41" fill="none" stroke="${C.red}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`,
  users: `<circle cx="52" cy="44" r="19" ${s}/><path d="M18 106C18 82 32 70 52 70S86 82 86 106" ${s}/><circle cx="90" cy="50" r="13" fill="${C.red}"/><path d="M92 74C106 76 112 88 112 102" ${s}/>`,
  departments: `<rect x="46" y="16" width="36" height="28" rx="6" ${s}/><rect x="12" y="84" width="32" height="28" rx="6" ${s}/><rect x="84" y="84" width="32" height="28" rx="6" ${s}/><path d="M64 44V64M28 84V64H100V84" ${s}/><circle cx="64" cy="64" r="7" fill="${C.red}"/>`,
  roles: `<path d="M64 14L106 30V62C106 90 88 106 64 116C40 106 22 90 22 62V30Z" ${s}/><circle cx="64" cy="54" r="11" fill="${C.red}"/><path d="M64 64V86" ${s}/>`,
  analytics: `<path d="M20 20V108H110" ${s}/><path d="M40 92V70M62 92V52M84 92V62" ${s}/><path d="M36 50L58 32L78 40L104 18" fill="none" stroke="${C.red}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
  notifications: `<path d="M36 82V54C36 36 48 24 64 24S92 36 92 54V82L104 94H24ZM52 106C58 116 70 116 76 106" ${s}/><circle cx="92" cy="32" r="14" fill="${C.red}"/>`,
  settings: `<path d="M20 36H108M20 66H108M20 96H108" ${s}/><circle cx="46" cy="36" r="11" fill="#fff" stroke="${C.blue}" stroke-width="6"/><circle cx="84" cy="66" r="11" fill="${C.red}"/><circle cx="58" cy="96" r="11" fill="#fff" stroke="${C.blue}" stroke-width="6"/>`,
};
for (const [k, body] of Object.entries(icons)) write('icon-' + k, 128, 128, `<rect width="128" height="128" rx="28" fill="#EAF1FB"/><g transform="translate(64 64) scale(.82) translate(-64 -64)">${body}</g>`);

const empty = (body) => `<ellipse cx="160" cy="206" rx="130" ry="12" fill="#C9D6EA" opacity=".6"/><path d="M26 176C90 224 220 214 300 130" fill="none" stroke="${C.red}" stroke-width="6" stroke-linecap="round"/>${body}`;
write('empty-courses', 320, 224, empty(`<g transform="translate(70 14) scale(.92)">${mark(onLight)}</g>`));
write('empty-page', 320, 224, empty(`<rect x="100" y="28" width="120" height="160" rx="10" fill="#fff" stroke="${C.navy}" stroke-width="6"/><path d="M132 96C132 60 188 60 188 96C188 118 160 116 160 140" fill="none" stroke="${C.blue}" stroke-width="12" stroke-linecap="round"/><circle cx="160" cy="166" r="8" fill="${C.red}"/>`));
write('empty-offline', 320, 224, empty(`<g fill="none" stroke="${C.blue}" stroke-width="14" stroke-linecap="round"><path d="M84 82C130 42 190 42 236 82"/><path d="M112 116C140 92 180 92 208 116"/><path d="M140 148C152 138 168 138 180 148"/></g><circle cx="160" cy="176" r="11" fill="${C.navy}"/><path d="M92 36L228 184" stroke="${C.red}" stroke-width="12" stroke-linecap="round"/>`));

fs.writeFileSync(path.join(OUT, 'render.json'), JSON.stringify(renders, null, 1) + '\n');
console.log(fs.readdirSync(SVG).length + ' SVG files, ' + renders.length + ' PNG renders listed');
