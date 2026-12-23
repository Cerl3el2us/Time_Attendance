// Opus review 2026-12-23 of the Long Distance place rows -- three defects, pinned here.
//  1. The places must reach whoever APPROVES the request (card, detail), the person who FILED it
//     (My Requests) and the result e-mail -- not only the Mileage Summary. The reason box no longer asks
//     for the destination, so a request with places and a blank reason showed the approver no destination at all.
//  2. The three new form texts need Japanese (TH/EN/JA always come together).
//  3. Rebuilding the rows must destroy the time pickers it removes (their calendars live on <body>).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const APP = read('attendance/js/app.js');
const SERVER = read('attendance-server/backend/server.js');
const JA = read('attendance/lang/ja.js');
const HTML = read('attendance/index.html');
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); } catch (e) { process.exitCode = 1; console.log('  FAIL', name, '\n      ', e.message); }
}
const fnSrc = (src, name) => { const m = new RegExp(`^(async )?function ${name}\\([\\s\\S]*?^}`, 'm').exec(src); assert.ok(m, `no function ${name}`); return m[0]; };

// ---- 1a. the helper --------------------------------------------------------------------------
const hctx = { escapeHtml: s => String(s).replace(/</g, '&lt;') };
vm.createContext(hctx);
test('longDistanceStopsHtml: หนึ่งบรรทัดต่อจุด · escape · ไม่มีจุด = ว่าง', () => {
  vm.runInContext(fnSrc(APP, 'longDistanceStopsHtml') + '\nthis.f = longDistanceStopsHtml;', hctx);
  const html = hctx.f({ locations: [{ time: '08:00', name: 'ลูกค้า <b>X' }, { name: 'คลัง ปราจีน' }, { name: '' }, null] });
  assert.ok(html.includes('08:00') && html.includes('ลูกค้า &lt;b>X') && html.includes('คลัง ปราจีน'));
  assert.ok(!html.includes('<b>X'));
  assert.strictEqual((html.match(/<div/g) || []).length, 2, 'ต้องข้ามจุดที่ไม่มีชื่อ');
  assert.strictEqual(hctx.f({}), '');
  assert.strictEqual(hctx.f({ locations: [] }), '');
});

// ---- 1b. every place the request is shown ----------------------------------------------------
const slice = (src, from, len) => { const i = src.indexOf(from); assert.ok(i >= 0, `anchor not found: ${from}`); return src.slice(i, i + len); };
test('การ์ดอนุมัติ: ใบ long-distance แสดงสถานที่', () => {
  assert.ok(/longDistanceStopsHtml\(l\)/.test(slice(APP, "} else if (l.type === 'long-distance') {\n    // SECURITY FIX 2026-08-09 (Opus audit finding 1.4)", 1900)));
});
test('หน้ารายละเอียดการอนุมัติ: แสดงสถานที่', () => {
  assert.ok(/longDistanceStopsHtml\(l\)/.test(slice(APP, "const ldThreshDisp = APP_SETTINGS.allowances.longDistanceThresholdKm", 1200)));
});
test('"คำขอของฉัน": แสดงสถานที่', () => {
  assert.ok(/longDistanceStopsHtml\(l\)/.test(slice(APP, ": l.type === 'long-distance'\n      ? (currentLang === 'ja' ? `🚗", 1400)));
});
test('อีเมลแจ้งผล: มีแถวสถานที่ของ long-distance', () => {
  const ctx = { EMAIL_I18N: { en: { lblLocation: 'Location', lblMileage: 'Mileage', lblDistance: 'Distance', lblReason: 'Reason', lblReturnTime: 'T', lblWorkedDate: 'W', lblRate: 'R' } } };
  vm.createContext(ctx);
  vm.runInContext(fnSrc(SERVER, 'buildResultDetailRows') + '\nthis.f = buildResultDetailRows;', ctx);
  const rows = ctx.f({ type: 'long-distance', mileageStart: 1000, mileageEnd: 1300, distanceKm: 300, locations: [{ time: '08:00', name: 'ลูกค้า XYZ' }, { name: 'คลัง' }] }, 'en');
  // JSON, not deepStrictEqual: the array comes out of a vm context (another realm's Array.prototype)
  assert.strictEqual(JSON.stringify(rows.filter(r => r[0] === 'Location').map(r => r[1])), JSON.stringify(['08:00 — ลูกค้า XYZ', 'คลัง']));
  assert.strictEqual(ctx.f({ type: 'long-distance', mileageStart: 1, mileageEnd: 2, distanceKm: 1 }, 'en').filter(r => r[0] === 'Location').length, 0);
});

// ---- 2. Japanese -----------------------------------------------------------------------------
test('คำแปลญี่ปุ่นของข้อความใหม่ในฟอร์ม Long Distance ครบ', () => {
  ['Customer / Location (if any)', '＋ Add row', 'Other details (optional)'].forEach(k => {
    assert.ok(HTML.includes(k), `index.html ไม่มี "${k}" แล้ว -- แก้เทสต์ให้ตรง`);
    assert.ok(new RegExp('^\\s*"' + k.replace(/[()/＋]/g, m => '\\' + m) + '":', 'm').test(JA), `ja.js ไม่มี "${k}"`);
  });
});

// ---- 3. pickers destroyed -------------------------------------------------------------------
test('resetLongDistanceLocations ทำลาย flatpickr ของแถวเดิมก่อนล้างกล่อง', () => {
  const destroyed = [];
  const mkInput = n => ({ _flatpickr: { destroy: () => destroyed.push(n) } });
  const inputs = [mkInput('a'), mkInput('b'), { /* a row input that never got a picker */ }];
  let htmlWasCleared = false;
  const box = { querySelectorAll: () => inputs, set innerHTML(v) { if (v === '') { htmlWasCleared = true; assert.deepStrictEqual(destroyed, ['a', 'b'], 'ต้องทำลายก่อนล้าง'); } } };
  const ctx = { document: { getElementById: id => (id === 'longdistance-locations' ? box : { value: '' }) }, LONG_DISTANCE_LOC_MAX: 20, LONG_DISTANCE_LOC_DEFAULT_ROWS: 0, longDistanceLocRowCount: 0, addLongDistanceLocRow() {} };
  vm.createContext(ctx);
  vm.runInContext(fnSrc(APP, 'resetLongDistanceLocations') + '\nthis.f = resetLongDistanceLocations;', ctx);
  ctx.f([]);
  assert.ok(htmlWasCleared);
});
console.log(`\n${passed} passed`);
