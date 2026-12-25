// คำเตือนในหน้า Finalize: วันที่ไม่มีสแกนทั้งบริษัท (เจ้าของสั่ง 2026-12-25)
// เกณฑ์เดียวกับอีเมลเตือนขาดงานใน server.js: คนที่ตรวจ >= 3 และขาดทุกคน · เตือนอย่างเดียว ไม่แตะเงิน
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const APP = fs.readFileSync(path.join(__dirname, '..', 'attendance/js/app.js'), 'utf8');
function extract(name) {
  const m = new RegExp(`^function ${name}\\(`, 'm').exec(APP);
  if (!m) throw new Error(`function ${name} not found`);
  const i = APP.indexOf(') {', m.index) + 2;
  for (let j = i, d = 0; j < APP.length; j++) {
    if (APP[j] === '{') d++;
    else if (APP[j] === '}' && !--d) return APP.slice(m.index, j + 1);
  }
  throw new Error(`unbalanced ${name}`);
}
const D = '2026-12-22';
const miss = { date: D, status: 'absent', absentMinutes: 480 };
const came = { date: D, status: 'present', absentMinutes: 0 };
function run(rows, { approved = [] } = {}) {
  const ctx = {
    DATA_USERS: rows.map((r, i) => ({ id: i + 1, role: r.role || 'employee', isObserver: r.observer })),
    finalizeData: Object.fromEntries(approved.map(id => [`md|${id}`, { approved: true }])),
    getMdApprovalKey: (s, id) => `md|${id}`,
    isActiveEmployee: () => true,
    businessDateStr: () => '2026-12-25',
    generatePeriodDays: (s, e, cur, uid) => [rows[uid - 1].day],
  };
  vm.createContext(ctx);
  vm.runInContext(extract('companyNoScanDates') + '\nthis.f = companyNoScanDates;', ctx);
  return Array.from(ctx.f(null, null, 0));
}
let n = 0;
function test(name, fn) { try { fn(); n++; } catch (e) { console.log(`  FAIL ${name}: ${e.message}`); process.exitCode = 1; } }

test('สามคนขาดหมด => เตือน', () => assert.deepStrictEqual(run([{ day: miss }, { day: miss }, { day: miss }]), [D]));
test('มีคนสแกนหนึ่งคน => ไม่เตือน', () => assert.deepStrictEqual(run([{ day: miss }, { day: miss }, { day: miss }, { day: came }]), []));
test('ตรวจแค่สองคน => ไม่เตือน', () => assert.deepStrictEqual(run([{ day: miss }, { day: miss }]), []));
test('MD / observer / คนที่ MD อนุมัติแล้ว ไม่ถูกนับ', () => {
  assert.deepStrictEqual(run([{ day: miss }, { day: miss }, { day: miss, role: 'md' }]), []);
  assert.deepStrictEqual(run([{ day: miss }, { day: miss }, { day: miss, observer: true }]), []);
  assert.deepStrictEqual(run([{ day: miss }, { day: miss }, { day: miss }], { approved: [3] }), []);
});
test('วันลา/วันหยุด และวันนี้ ไม่ถูกนับ', () => {
  const leave = { date: D, status: 'leave', absentMinutes: 0 };
  assert.deepStrictEqual(run([{ day: miss }, { day: miss }, { day: miss }, { day: leave }]), [D]);
  const today = { date: '2026-12-25', status: 'absent', absentMinutes: 480 };
  assert.deepStrictEqual(run([{ day: today }, { day: today }, { day: today }]), []);
});
test('หน้า Finalize เรียกใช้และมีครบ 3 ภาษา', () => {
  const fn = extract('renderNoScanWarning');
  assert.ok(/companyNoScanDates\(/.test(fn) && /currentLang === 'ja'/.test(fn) && /L\(/.test(fn));
  assert.ok(APP.includes('renderNoScanWarning(start, end, finalizeSelectedPeriodIndex)'));
});
console.log(`finalize-noscan-warning: ${n} passed`);
