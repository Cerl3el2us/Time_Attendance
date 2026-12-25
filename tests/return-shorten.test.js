// กลับก่อนกำหนด: ใบ "เวลากลับจากลา" อนุมัติแล้ว => ย่อใบลารายชั่วโมงเป็นชั่วโมงเต็มและคืนโควตา (เจ้าของสั่ง 2026-12-25)
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'attendance-server/backend/server.js'), 'utf8');
function extract(name) {
  const m = new RegExp(`^function ${name}\\(`, 'm').exec(SRC);
  if (!m) throw new Error(`function ${name} not found`);
  const i = SRC.indexOf(') {', m.index) + 2;
  for (let j = i, d = 0; j < SRC.length; j++) {
    if (SRC[j] === '{') d++;
    else if (SRC[j] === '}' && !--d) return SRC.slice(m.index, j + 1);
  }
  throw new Error(`unbalanced ${name}`);
}
const ctx = {};
vm.createContext(ctx);
vm.runInContext([extract('hourlyLeaveChargedMinutes'), extract('planReturnShorten')].join('\n') + '\nthis.plan = planReturnShorten;', ctx);

const D = '2027-01-04';
let id = 1;
const lv = (type, a, b, over = {}) => ({ id: id++, userId: 7, type, status: 'approved', dateFrom: D, dateTo: D, days: 0, hourlyStart: a, hourlyEnd: b, ...over });
const ret = (t, over = {}) => ({ id: id++, userId: 7, type: 'time-correction', status: 'approved', dateFrom: D, dateTo: D, correctionField: 'returnTime', correctedTime: t, ...over });
const plan = (leaves, locked = false) => JSON.parse(JSON.stringify(ctx.plan(leaves, () => locked)));
let n = 0;
function test(name, fn) { try { fn(); n++; } catch (e) { console.log(`  FAIL ${name}: ${e.message}`); process.exitCode = 1; } }

test('ตารางที่เจ้าของเห็น: เศษปัดขึ้นเป็นชั่วโมงเต็ม', () => {
  for (const [back, end] of [['14:00', '14:00'], ['14:20', '15:00'], ['13:20', '14:00']]) {
    const l = lv('annual', '13:00', '17:00');
    assert.deepStrictEqual(plan([l, ret(back)]), [{ id: l.id, end, fromEnd: '17:00' }]);
  }
  assert.deepStrictEqual(plan([lv('annual', '13:00', '14:00'), ret('13:40')]), []);
});
test('ป่วยและกิจก็คืนได้ · พักเที่ยงไม่นับ · ใบเช้าก็คืนได้', () => {
  const s = lv('sick', '10:00', '15:00'), b = lv('business', '08:30', '12:00');
  assert.deepStrictEqual(plan([s, ret('13:00')]), [{ id: s.id, end: '12:00', fromEnd: '15:00' }]);
  assert.deepStrictEqual(plan([b, ret('10:20')]), [{ id: b.id, end: '10:30', fromEnd: '12:00' }]);
});
test('รออนุมัติ / งวดปิดแล้ว => ไม่แตะ', () => {
  assert.deepStrictEqual(plan([lv('annual', '13:00', '17:00'), ret('14:00', { status: 'pending-md' })]), []);
  assert.deepStrictEqual(plan([lv('annual', '13:00', '17:00'), ret('14:00')], true), []);
});
test('ย่อแล้วไม่ย่อซ้ำ · ถอนใบเวลากลับ => คืนเวลาเดิม', () => {
  const l = lv('annual', '13:00', '14:00', { returnShortened: { fromEnd: '17:00' } });
  assert.deepStrictEqual(plan([l, ret('14:00')]), []);
  assert.deepStrictEqual(plan([l]), [{ id: l.id, end: '17:00', fromEnd: '17:00' }]);
});
test('สองใบในวันเดียว เวลากลับเป็นของใบที่เริ่มก่อนเวลานั้นใบล่าสุด', () => {
  const a = lv('annual', '09:30', '11:30'), c = lv('annual', '13:00', '17:00');
  assert.deepStrictEqual(plan([a, c, ret('14:00')]), [{ id: c.id, end: '14:00', fromEnd: '17:00' }]);
});
test('ใบป่วยที่ระบบต่อไว้ ให้ขั้นคืนค่าการต่อทำก่อน', () => {
  assert.deepStrictEqual(plan([lv('sick', '13:00', '17:30', { autoExtended: { fromEnd: '14:00' } }), ret('14:00')]), []);
});
// เจ้าของตัดสิน 2026-12-25: คืนเฉพาะใบที่ครอบเวลากลับ ใบที่ต่อท้ายคงเดิม
test('มีใบต่อท้ายติดกัน => ย่อเฉพาะใบที่ครอบเวลากลับ', () => {
  const a = lv('annual', '13:00', '15:00');
  assert.deepStrictEqual(plan([a, lv('sick', '15:00', '16:00'), ret('14:00')]), [{ id: a.id, end: '14:00', fromEnd: '15:00' }]);
});
test('ใบที่เริ่มในพักเที่ยง นับชั่วโมงจาก 13:00', () => {
  const l = lv('annual', '12:00', '15:00');
  assert.deepStrictEqual(plan([l, ret('13:50')]), [{ id: l.id, end: '14:00', fromEnd: '15:00' }]);
});
test('อนุมัติสองใบ ใช้ใบที่ยื่นล่าสุด', () => {
  const l = lv('annual', '13:00', '17:00');
  assert.deepStrictEqual(plan([l, ret('14:00'), ret('16:00')]), [{ id: l.id, end: '16:00', fromEnd: '17:00' }]);
});
test('คืนเวลาเดิมต้องไม่ทับใบที่ยื่นมาทีหลัง', () => {
  const l = lv('annual', '13:00', '14:00', { returnShortened: { fromEnd: '17:00' } });
  assert.deepStrictEqual(plan([l, lv('annual', '15:00', '17:00', { status: 'pending-md' })]), [{ id: l.id, end: '15:00', fromEnd: '17:00' }]);
});
test('ใบล่าสุดบอกว่าอยู่จนลาจบ => ไม่ย่อ', () => {
  assert.deepStrictEqual(plan([lv('annual', '13:00', '17:00'), ret('14:00'), ret('17:00')]), []);
});
console.log(`return-shorten: ${n} passed`);
