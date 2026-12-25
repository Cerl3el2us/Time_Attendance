// ใบ "เวลากลับจากลา" เดินตามสายอนุมัติของใบลาที่ครอบเวลากลับ (เจ้าของสั่ง 2026-12-25) -- ทั้งสองไฟล์
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

function load(file, names) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const code = names.map(name => {
    const m = new RegExp(`^function ${name}\\(`, 'm').exec(src);
    if (!m) throw new Error(`${file}: function ${name} not found`);
    const i = src.indexOf(') {', m.index) + 2;
    for (let j = i, d = 0; j < src.length; j++) {
      if (src[j] === '{') d++;
      else if (src[j] === '}' && !--d) return src.slice(m.index, j + 1);
    }
    throw new Error(`unbalanced ${name}`);
  });
  const ctx = { DATA_USERS: [] };
  vm.createContext(ctx);
  vm.runInContext(code.join('\n'), ctx);
  return ctx;
}

const D = '2027-01-04';
const lv = (type, a, b, over = {}) => ({ userId: 7, type, status: 'approved', dateFrom: D, hourlyStart: a, hourlyEnd: b, ...over });
const day = [lv('annual', '13:00', '15:00'), lv('sick', '15:00', '16:00'), lv('business', '09:00', '10:00', { status: 'rejected' })];
const rec = { type: 'time-correction', correctionField: 'returnTime', returnLeaveType: 'sick' };
let n = 0;
function test(name, fn) { try { fn(); n++; } catch (e) { console.log(`  FAIL ${name}: ${e.message}`); process.exitCode = 1; } }

for (const [side, file, routeFn] of [['server', 'attendance-server/backend/server.js', 'routeKeyForLeave'], ['client', 'attendance/js/app.js', 'effectiveRouteType']]) {
  const of = time => load(file, ['returnLeaveTypeOf']).returnLeaveTypeOf(day, 7, D, time);
  test(`${side} ใช้ใบที่ครอบเวลากลับ`, () => assert.deepStrictEqual([of('14:00'), of('15:30'), of('09:30')], ['annual', 'sick', undefined]));
  test(`${side} สายอนุมัติเป็นของประเภทใบลา`, () => assert.strictEqual(load(file, [routeFn])[routeFn](rec), 'sick'));
  test(`${side} ใบแก้เวลาเข้าออกคงสายเดิม`, () =>
    assert.strictEqual(load(file, [routeFn])[routeFn]({ type: 'time-correction', correctionField: 'checkIn', returnLeaveType: 'sick' }), 'time-correction'));
}
// 2026-12-25 (รีวิว Opus): POST ใช้ leaves ก่อนประกาศ = 500 ทุกใบเวลากลับ
test('POST /api/leaves อ่าน leaves ก่อนใช้', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'attendance-server/backend/server.js'), 'utf8');
  const body = src.slice(src.indexOf("app.post('/api/leaves'"));
  assert.ok(body.indexOf('const leaves = readLeaves()') < body.indexOf('returnLeaveTypeOf(leaves'));
});
// 2026-12-25 (รีวิว Opus): ด่านต้องดูสถานะผลลัพธ์ ไม่ใช่ค่าที่ client ส่ง และต้องมี code ให้หน้าเว็บแปล
test('ด่านใบลาเปลี่ยน เช็กหลังคำนวณ newStatus และมีข้อความ 3 ภาษา', () => {
  const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const src = read('attendance-server/backend/server.js');
  assert.ok(src.includes("newStatus === 'approved' && leave.returnLeaveType"));
  assert.ok(src.indexOf("code:'return-leave-changed'") > src.indexOf("newStatus = 'rejected';"));
  const app = read('attendance/js/app.js');
  const at = app.indexOf("data.code === 'return-leave-changed'");
  assert.ok(at > 0);
  const block = app.slice(at, at + 700);
  assert.ok(/currentLang === 'ja'/.test(block) && /L\(/.test(block));
});
console.log(`return-time-route: ${n} passed`);
