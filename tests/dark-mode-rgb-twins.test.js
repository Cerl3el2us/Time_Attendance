// กฎโหมดมืดที่ดักข้อความใน attribute style ต้องดักรูปที่เบราว์เซอร์เขียนใหม่ด้วย (2026-12-13)
//
// ที่มา: เจ้าของเห็นบางจุดในโหมดมืดยังเป็นสีขาว · วัดเจอที่หน้าต่างรายละเอียดวัน: HTML เขียน
// `background:#f8fafc` แต่พอ JavaScript แตะ style ตัวใดก็ตาม (แม้แค่ style.display) เบราว์เซอร์
// เขียน attribute ใหม่ทั้งก้อนเป็น `background: rgb(248, 250, 252)` ⇒ selector ที่หา #hex หลุด
// ⇒ ทุกกฎที่ดัก #hex ต้องมีคู่ `rgb(...)` อยู่ในกฎเดียวกัน
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const CSS = read('attendance/css/style.css').replace(/\/\*[\s\S]*?\*\//g, '');
const ALL = read('attendance/css/style.css') + read('attendance/index.html') + read('attendance/js/app.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { process.exitCode = 1; console.log('  FAIL', name, '\n      ', e.message); }
}

const rgb = hex => {
  const h = hex.length === 3 ? hex.split('').map(c => c + c).join('') : hex;
  return `rgb(${[0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).join(', ')})`;
};
const splitSelectors = s => (s.match(/(?:[^,"]|"[^"]*")+/g) || []).map(x => x.trim()).filter(Boolean);

test('ทุกกฎโหมดมืดที่ดัก style="...#hex" มีคู่ rgb() ในกฎเดียวกัน', () => {
  const missing = [];
  for (const m of CSS.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    const sels = splitSelectors(m[1]);
    for (const sel of sels) {
      if (!sel.startsWith('[data-theme="dark"]')) continue;
      const a = sel.match(/\[style([*^$])="(;?)(background|color):#([0-9a-fA-F]{3}|[0-9a-fA-F]{6});?"\]/);
      if (!a) continue;
      const [whole, op, semi, prop, hex] = a;
      const want = sel.replace(whole,
        `[style${op === '^' ? '^' : '*'}="${semi ? '; ' : ''}${prop}: ${rgb(hex)}"]`);
      if (!sels.includes(want)) missing.push(sel);
    }
  }
  assert.strictEqual(missing.length, 0, `${missing.length} selectors ไม่มีคู่ เช่น\n` + missing.slice(0, 5).join('\n'));
});

test('var() ที่มีค่าสำรองเป็นสี ต้องอ้างตัวแปรที่มีอยู่จริง', () => {
  // `var(--bg-soft,#f8fafc)` -- ตัวแปรไม่มี ⇒ ได้ค่าสำรองสีอ่อนทั้งสองธีม
  const bad = [...ALL.matchAll(/var\((--[\w-]+)\s*,\s*#[0-9a-fA-F]{3,6}/g)]
    .map(m => m[1]).filter(v => !new RegExp(v + '\\s*:').test(ALL));
  assert.deepStrictEqual(bad, []);
});

test('ส่วนควบคุมบนแผนที่มีพื้นของโหมดมืด', () => {
  for (const sel of ['#gps-map-wrap', '.gps-map-style-toggle', '.maplibregl-ctrl-group', '.maplibregl-ctrl-attrib']) {
    const re = new RegExp('\\[data-theme="dark"\\][^{}]*' + sel.replace(/\./g, '\\.') + '[^{}]*\\{[^}]*background');
    assert.ok(re.test(CSS), sel);
  }
});

test('เส้นขอบเทาอ่อนที่ฝังใน style มีกฎโหมดมืด ทั้งรูป #hex และ rgb()', () => {
  // 2026-12-13: เส้นคั่นสีเกือบขาวในหน้าต่างรายละเอียดวัน ฯลฯ -- ไม่เคยมีกฎโหมดมืดเลย
  const src = read('attendance/index.html') + read('attendance/js/app.js');
  const RE = /(border(?:-top|-bottom|-left|-right)?):( ?)([0-9.]+px) (solid|dashed) #(e2e8f0|f1f5f9|cbd5e1|ddd|bfdbfe|bae6fd|fde68a|fed7aa|fecaca|bbf7d0|86efac|ddd6fe)\b/g;
  const missing = new Set();
  for (const [, side, sp, w, kind, hex] of src.matchAll(RE)) {
    for (const v of [`${side}:${sp}${w} ${kind} #${hex}`, `${side}: ${w} ${kind} ${rgb(hex)}`]) {
      if (!CSS.includes(`[data-theme="dark"] [style*="${v}"]`)) missing.add(v);
    }
  }
  assert.strictEqual(missing.size, 0, `${missing.size} แบบไม่มีกฎ เช่น ${[...missing].slice(0, 4).join(' | ')}`);
});

console.log(`\ndark-mode-rgb-twins: ${passed} passed`);
