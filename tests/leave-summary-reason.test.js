// เจ้าของ 2026-12-23: หน้ารายละเอียดวันลา (หน้าสรุปวันลา) ต้องเห็นเหตุผล "ยื่นขอลาไปไหน ทำอะไร" ของแต่ละใบ
// (หน้า Activity มีเหตุผลอยู่แล้ว จึงดึงมาแสดงที่นี่ด้วย) · เหตุผลของเพื่อนร่วมงานที่เซิร์ฟเวอร์ซ่อนไว้ (มติ 2026-08-13)
// ⇒ แสดงเป็น — ไม่ใช่ช่องว่างที่ดูเหมือนบั๊ก
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const APP = fs.readFileSync(path.join(__dirname, '..', 'attendance/js/app.js'), 'utf8').replace(/\r\n/g, '\n');
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); } catch (e) { process.exitCode = 1; console.log('  FAIL', name, '\n      ', e.message); }
}
const ctx = { L: (en, th) => th, escapeHtml: s => String(s).replace(/</g, '&lt;'), leaveSummaryDateLabel: l => l.dateFrom, leaveSummaryDurationLabel: () => '1 วัน' };
vm.createContext(ctx);
vm.runInContext(/^function leaveSummaryGroupHtml\([\s\S]*?^}/m.exec(APP)[0] + '\nthis.f = leaveSummaryGroupHtml;', ctx);
const cfg = { type: 'sick', emoji: '🤒', label: 'ลาป่วย', color: '#000', bg: '#fff' };

test('มีหัวคอลัมน์ "เหตุผล" และแสดงเหตุผลของทุกใบ (escape แล้ว)', () => {
  const html = ctx.f(cfg, [{ dateFrom: '2026-12-03', approver: 'MD', reason: 'ไปโรงพยาบาลตรวจตา' }, { dateFrom: '2026-12-04', approver: 'MD', reason: '<b>ไข้' }]);
  assert.ok(html.includes('เหตุผล'), 'ไม่มีหัวคอลัมน์');
  assert.ok(html.includes('ไปโรงพยาบาลตรวจตา') && html.includes('&lt;b>ไข้') && !html.includes('<b>ไข้'));
});
test('ไม่มีเหตุผล (ซ่อนจากเซิร์ฟเวอร์ หรือ "-") ⇒ แสดง — และแถว "ไม่มีวันลา" คลุมสี่คอลัมน์', () => {
  const html = ctx.f(cfg, [{ dateFrom: '2026-12-03', approver: 'MD' }, { dateFrom: '2026-12-04', approver: 'MD', reason: '-' }]);
  assert.strictEqual((html.match(/>—</g) || []).length, 2);
  assert.ok(/colspan="4"/.test(ctx.f(cfg, [])), 'แถว "ไม่มีวันลา" ต้องคลุมสี่คอลัมน์');
});
console.log(`\n${passed} passed`);
