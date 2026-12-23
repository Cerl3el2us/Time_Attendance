// รายการปีของหน้า 50 ทวิ (เจ้าของ 2026-12-23): เริ่มใช้จริงปี 2027 (งวดที่ 1 = 21 ธ.ค. 2026) ห้ามมีปี 2022-2026 · รันฟังก์ชันตัวจริงจาก app.js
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
function years(periodEndYear) {
  const opts = [];
  const sel = { innerHTML: '', appendChild: o => opts.push(o.value) };
  const ctx = {
    document: { getElementById: () => sel, createElement: () => ({}) },
    getPeriodBounds: () => ({ end: new Date(periodEndYear, 0, 20) }),
  };
  vm.createContext(ctx);
  vm.runInContext(`${/^const TAWI50_FIRST_YEAR\s*= [^;]+;/m.exec(APP_SRC)[0]}\n${extractFunction(APP_SRC, 'populateTawi50YearDropdown')}\nthis.go = populateTawi50YearDropdown;`, ctx);
  ctx.go();
  return opts;
}
console.log('50 ทวิ year dropdown');
test('ช่วง 21-31 ธ.ค. 2026 (งวดปัจจุบันจบ ม.ค. 2027) => มีปี 2027 ปีเดียว ไม่มี 2022-2026', () => {
  assert.deepStrictEqual(years(2027), [2027]);
});
test('ปี 2028 => 2028, 2027 (ไม่ย้อนก่อน 2027)', () => {
  assert.deepStrictEqual(years(2028), [2028, 2027]);
});
test('ปฏิทินยังเป็นปี 2026 แต่งวดจบปี 2026 => ยังต้องมี 2027 ให้เลือกอยู่ดี', () => {
  assert.deepStrictEqual(years(2026), [2027]);
});
test('render50Tawi ไม่ส่งปีมา ต้องใช้ปีในช่องเลือก ไม่ใช่ปฏิทินวันนี้ (21-31 ธ.ค. ช่องโชว์ 2027 แต่ตารางเคยวาด 2026)', () => {
  const body = extractFunction(APP_SRC.replace('async function render50Tawi', 'function render50Tawi'), 'render50Tawi');
  assert.ok(/getElementById\('tawi50-year'\)/.test(body), 'ต้องอ่านปีจากช่องเลือก');
  assert.ok(!/targetYear \|\| new Date\(\)\.getFullYear\(\)/.test(body), 'ห้าม fallback เป็นปีปฏิทิน');
});
console.log(`\n${passed} passed`);
