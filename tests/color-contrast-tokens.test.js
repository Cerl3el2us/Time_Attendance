// คู่สีหลักที่วัดว่าอ่านยาก (2026-12-13 เจ้าของสั่งตรวจสีทั้งแอปทั้งสองธีม) ต้องไม่ถอยกลับ
// ค่าที่ตรวจคำนวณจากกฎใน style.css จริง ไม่ได้จดตัวเลขสีไว้ในเทสต์
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const CSS = read('attendance/css/style.css').replace(/\/\*[\s\S]*?\*\//g, '');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { process.exitCode = 1; console.log('  FAIL', name, '\n      ', e.message); }
}

const lum = hex => {
  const h = hex.length === 3 ? hex.split('').map(c => c + c).join('') : hex;
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const body = sel => {
  const m = CSS.match(new RegExp('(?:^|\\n)' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
  assert.ok(m, 'ไม่พบกฎ ' + sel);
  return m[1];
};

test('ตัวหนังสือขาวบนปุ่มและรูปย่อ ผ่าน 4.5 ทุกจุดสีของพื้นไล่สี', () => {
  const bad = [];
  for (const sel of ['.btn-primary', '.btn-primary:hover', '.btn-success', '.btn-success:hover',
    '.btn-danger', '.btn-danger:hover', '.scan-ready', '.user-avatar', '.ma-profile-card']) {
    const grad = body(sel).match(/linear-gradient\(([^;]*)\)/);
    assert.ok(grad, sel + ' ไม่มี gradient');
    const stops = grad[1].match(/#[0-9a-fA-F]{6}/g) || [];
    assert.strictEqual(stops.length, 2, sel + ' ต้องเขียนจุดสีเป็น #hex (var() เปลี่ยนตามธีมได้)');
    for (const s of stops) if (ratio('ffffff', s.slice(1)) < 4.5) bad.push(`${sel} ${s}`);
  }
  assert.deepStrictEqual(bad, []);
});

test('สีข้อความรองของโหมดสว่างผ่าน 4.5 บนพื้นหน้าและพื้นการ์ด', () => {
  const root = body(':root');
  const v = n => root.match(new RegExp(n + ':\\s*#([0-9a-fA-F]{6})'))[1];
  for (const bg of ['--bg', '--bg-card']) {
    assert.ok(ratio(v('--text-muted'), v(bg)) >= 4.5, `--text-muted บน ${bg} = ${ratio(v('--text-muted'), v(bg)).toFixed(2)}`);
  }
});

test('สีเทา #94a3b8 ที่ฝังใน style ถูกทับทั้งรูป #hex และ rgb() ในโหมดสว่าง', () => {
  for (const sel of ['[style^="color:#94a3b8"]', '[style^="color: rgb(148, 163, 184)"]', '[style*="; color: rgb(148, 163, 184)"]']) {
    assert.ok(CSS.includes('\n' + sel), sel);
  }
});

test('หน้าล็อกอินโหมดมืด: ปุ่มอ่านได้ และโลโก้ตัวหนังสือดำมีพื้นขาวรอง', () => {
  const stops = body('[data-theme="dark"] .btn-login').match(/#[0-9a-fA-F]{6}/g) || [];
  for (const s of stops) assert.ok(ratio('ffffff', s.slice(1)) >= 4.5, 'ปุ่ม ' + s);
  assert.ok(/background:\s*#fff/.test(body('[data-theme="dark"] .login-logo-img')));
});

console.log(`\ncolor-contrast-tokens: ${passed} passed`);
