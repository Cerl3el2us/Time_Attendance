// หน้า Finalize Payroll เลือกรอบได้ตั้งแต่ 21 ธ.ค. 2026 เท่านั้น (เจ้าของ 2026-12-23) · หน้าอื่นยังดูรอบ 2026 ได้ · รันฟังก์ชันตัวจริงจาก app.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const APP_SRC = fs.readFileSync(path.join(__dirname, '..', 'attendance/js/app.js'), 'utf8');

function extractFunction(src, name) {
  const m = new RegExp(`^function ${name}\\(`, 'm').exec(src);
  if (!m) throw new Error(`function ${name} not found`);
  const i = src.indexOf(') {', m.index) + 2;
  let d = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (!d) return src.slice(m.index, j + 1); }
  }
  throw new Error('unbalanced');
}
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}
// รอบที่ i เริ่มวันที่ 21 ของเดือนที่ (ฐาน - i) · ฐาน = 21 ม.ค. 2027 => i=0 คือ 21 ม.ค. 2027
function run(selectedIdx, baseY, baseM) {
  const opts = [];
  const sel = { children: [], appendChild(o) { this.children.push(o); opts.push(o.value); }, value: null };
  const ctx = {
    document: { getElementById: () => sel, createElement: () => ({}) },
    L: (en) => en,
    getPeriodOptions: n => Array.from({ length: n }, (_, i) => ({ index: i, start: new Date(baseY, baseM - i, 21), label: `p${i}` })),
    finalizeSelectedPeriodIndex: selectedIdx,
  };
  vm.createContext(ctx);
  vm.runInContext(`${/^const PAYROLL_FIRST_PERIOD_START\s*= [^;]+;/m.exec(APP_SRC)[0]}\n${extractFunction(APP_SRC, 'finalizePeriodOptions')}\n${extractFunction(APP_SRC, 'syncFinalizePeriodDropdown')}\nthis.go = syncFinalizePeriodDropdown;`, ctx);
  ctx.go();
  return { opts, selected: ctx.finalizeSelectedPeriodIndex, value: sel.value };
}
console.log('Finalize period dropdown');
test('งวดปัจจุบัน 21 ธ.ค. 2026 => มีรอบเดียว ไม่มีรอบ 2026 ก่อนหน้า', () => {
  const r = run(0, 2026, 11);
  assert.deepStrictEqual(r.opts.map(Number), [0]);
});
test('งวดปัจจุบัน 21 ม.ค. 2027 => 2 รอบ (21 ม.ค. กับ 21 ธ.ค.) ไม่ย้อนก่อน 21 ธ.ค. 2026', () => {
  assert.deepStrictEqual(run(0, 2027, 0).opts.map(Number), [0, 1]);
});
test('ดัชนีที่ค้างมาจากรอบเก่า (นอกรายการ) ถอยกลับรอบปัจจุบัน', () => {
  const r = run(5, 2027, 0);
  assert.strictEqual(r.selected, 0);
});
test('ดัชนีที่อยู่ในรายการคงเดิม', () => {
  assert.strictEqual(run(1, 2027, 0).selected, 1);
});
test('หน้าใบเงินเดือน (payslip) กรองรอบเริ่ม 21 ธ.ค. 2026 ด้วย และดัชนีเก่าถอยกลับรอบปัจจุบัน', () => {
  const opts = [];
  const sel = { children: [], appendChild(o) { opts.push(Number(o.value)); }, set value(v) { this._v = v; }, get value() { return this._v; } };
  const ctx = {
    document: { getElementById: () => sel, createElement: () => ({}) }, L: en => en, PAYSLIP_PERIOD_COUNT: 12, payslipPeriodIndex: 7,
    getPeriodOptions: n => Array.from({ length: n }, (_, i) => ({ index: i, start: new Date(2027, 0 - i, 21), label: `p${i}` })),
  };
  vm.createContext(ctx);
  vm.runInContext(`${/^const PAYROLL_FIRST_PERIOD_START\s*= [^;]+;/m.exec(APP_SRC)[0]}\n${extractFunction(APP_SRC, 'populatePayslipPeriodDropdown')}\nthis.go = populatePayslipPeriodDropdown;`, ctx);
  ctx.go();
  assert.deepStrictEqual(opts, [0, 1]);
  assert.strictEqual(ctx.payslipPeriodIndex, 0);
});
test('หน้าอื่นไม่ถูกกรอง: getPeriodOptions เดิมยังหยุดที่ APP_FIRST_PERIOD_START และตัวกรองอยู่เฉพาะ Finalize', () => {
  assert.ok(!/PAYROLL_FIRST_PERIOD_START/.test(extractFunction(APP_SRC, 'renderVoidHistory')), 'สถิติ/ประวัติยกเลิกยังดูรอบ 2026 ได้');
  assert.ok(!/PAYROLL_FIRST_PERIOD_START/.test(extractFunction(APP_SRC, 'getPeriodOptions')));
  assert.ok(/const APP_FIRST_PERIOD_START = new Date\(2026, 5, 21\)/.test(APP_SRC), 'ห้ามขยับค่าเดิม (ผูกกับยอดยกวันลา)');
});
console.log(`\n${passed} passed`);
