// พักร้อนแล้วต่อด้วยป่วย/กิจรายชั่วโมง ไม่มีสแกนกลับ => ต่อใบป่วย/กิจถึง 17:30 และหักโควตาจริง (เจ้าของสั่ง 2026-12-25)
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
const FROM = /^const SICK_EXTEND_FROM = [^;]+;/m.exec(SRC);
vm.runInContext([FROM ? FROM[0] : '', 'const BUSINESS_DAY_START_MINS = 330;',
  extract('lateNightCheckoutMins'), extract('hourlyChains'), 'const LUNCH_START_MIN = 720, LUNCH_END_MIN = 780;', extract('returnFromMin'), extract('planSickExtensions')].join('\n') + '\nthis.plan = planSickExtensions;', ctx);

const D = '2027-01-04';                       // จันทร์
let id = 1;
const lv = (type, a, b, over = {}) => ({ id: id++, userId: 7, type, status: 'approved', dateFrom: D, dateTo: D, days: 0,
  hourlyStart: a, hourlyEnd: b, ...over });
const USER = { id: 7, role: 'user' };
const COLLEAGUE = { id: 8, role: 'user' };
const OUT = { checkIn: '08:20', checkInSource: 'device', checkOut: '17:35', checkOutSource: 'device' };
function plan(leaves, rec, { user = USER, today = '2027-01-05', holiday = false, locked = false, mdLocked = locked, nobody = false, colleague = OUT } = {}) {
  const logs = new Map([[7, rec ? { [D]: rec } : {}], [8, nobody ? {} : { [D]: colleague }]]);
  return JSON.parse(JSON.stringify(ctx.plan(leaves, [user, COLLEAGUE], logs, today, () => holiday, () => locked, () => mdLocked)));
}
const base = () => [lv('annual', '08:30', '10:30'), lv('sick', '10:30', '12:00')];
let n = 0;
function test(name, fn) { try { fn(); n++; } catch (e) { console.log(`  FAIL ${name}: ${e.message}`); process.exitCode = 1; } }
const ext = l => [{ id: l[1].id, action: 'extend' }];

test('ไม่มีสแกนเลย => ต่อใบป่วย', () => { const l = base(); assert.deepStrictEqual(plan(l, null), ext(l)); });
test('สแกนเข้าช่วงพักร้อนแล้วหายไป => ต่อ', () => { const l = base(); assert.deepStrictEqual(plan(l, { checkIn: '09:00' }), ext(l)); });
test('ลากิจก็เหมือนกัน', () => { const l = [lv('annual', '08:30', '10:30'), lv('business', '10:30', '12:00')]; assert.deepStrictEqual(plan(l, null), ext(l)); });
test('สแกนกลับหลังใบป่วย => ไม่ต่อ', () => assert.deepStrictEqual(plan(base(), { checkOut: '13:10' }), []));
test('สแกนครั้งแรกอยู่ในช่วงใบป่วย = มาแล้ว => ไม่ต่อ', () => assert.deepStrictEqual(plan(base(), { checkIn: '11:00' }), []));
// 2026-12-25 (เจ้าของตัดสิน): "ครอบให้ แต่ต้องไปหักโควตาเพิ่ม" -- ไม่ต้องมีใบพักร้อนอยู่ก่อน
test('ป่วย/กิจใบเดียว ไม่กลับ => ต่อใบและหักโควตา', () => {
  for (const type of ['sick', 'business']) {
    const l = [lv(type, '13:00', '14:00')];
    assert.deepStrictEqual(plan(l, { checkIn: '08:20', lastScan: '12:05', doorScans: ['08:20', '12:05'] }), [{ id: l[0].id, action: 'extend' }]);
  }
});
test('พักร้อนเป็นใบหลัง => ไม่ต่อ', () => {
  assert.deepStrictEqual(plan([lv('sick', '08:30', '10:30'), lv('annual', '10:30', '12:00')], null), []);
});
test('ใบป่วยถึง 17:30 อยู่แล้ว / ยังรออนุมัติ => ไม่ต่อ', () => {
  assert.deepStrictEqual(plan([lv('annual', '08:30', '10:30'), lv('sick', '10:30', '17:30')], null), []);
  assert.deepStrictEqual(plan([lv('annual', '08:30', '10:30'), lv('sick', '10:30', '12:00', { status: 'pending' })], null), []);
});
test('ยังไม่จบวัน / ก่อนวันเริ่มใช้ / หยุด / เงินเดือนอนุมัติแล้ว / ไม่มีใครสแกนทั้งบริษัท / MD => ไม่ต่อ', () => {
  assert.deepStrictEqual(plan(base(), null, { today: D }), []);
  const old = base().map(l => ({ ...l, dateFrom: '2026-12-24', dateTo: '2026-12-24' }));
  assert.deepStrictEqual(plan(old, null), []);
  assert.deepStrictEqual(plan(base(), null, { holiday: true }), []);
  assert.deepStrictEqual(plan(base(), null, { locked: true }), []);
  assert.deepStrictEqual(plan(base(), null, { nobody: true }), []);
  assert.deepStrictEqual(plan(base(), null, { user: { id: 7, role: 'md' } }), []);
});
test('มีคำขอแก้เวลารออนุมัติ หรือได้รับยกเว้น => ไม่ต่อ', () => {
  assert.deepStrictEqual(plan([...base(), lv('time-correction', undefined, undefined, { status: 'pending' })], null), []);
  assert.deepStrictEqual(plan([...base(), lv('excused')], null), []);
});
test('ต่อแล้ว และคำขอแก้เวลาได้รับอนุมัติ => คืนค่าเดิม (เว้นรอบที่อนุมัติเงินเดือนแล้ว)', () => {
  const l = [lv('annual', '08:30', '10:30'), lv('sick', '10:30', '17:30', { autoExtended: { fromEnd: '12:00' } }),
    lv('time-correction', undefined, undefined)];
  assert.deepStrictEqual(plan(l, null), [{ id: l[1].id, action: 'revert' }]);
  assert.deepStrictEqual(plan(l, null, { locked: true }), []);
});
test('ต่อแล้ว ไม่ต่อซ้ำ', () => assert.deepStrictEqual(plan([lv('annual', '08:30', '10:30'),
  lv('sick', '10:30', '17:30', { autoExtended: { fromEnd: '12:00' } })], null), []));
test('คำขอแก้เวลารอ MD / รอบัญชี => ไม่ต่อ', () => {
  for (const status of ['pending-md', 'pending-accounting']) {
    assert.deepStrictEqual(plan([...base(), lv('time-correction', undefined, undefined, { status })], null), []);
  }
});
test('มีใบลาอื่นของวันนั้นรออนุมัติ => ไม่ต่อ (กันหักโควตาซ้อน)', () =>
  assert.deepStrictEqual(plan([...base(), lv('annual', '13:00', '17:30', { status: 'pending-manager' })], null), []));
test('ใบคร่อมพักเที่ยง => ต่อ', () => {
  const l = [lv('annual', '08:30', '12:00'), lv('sick', '13:00', '14:00')];
  assert.deepStrictEqual(plan(l, null), ext(l));
});
test('มีสแกนกลางใบป่วย (ไม่ใช่สแกนออกตอนเริ่มลา) => ไม่ต่อ · สแกนออกตอนเริ่มลา => ต่อ', () => {
  assert.deepStrictEqual(plan(base(), { checkIn: '08:20', lastScan: '11:50' }), []);
  const l = base(); assert.deepStrictEqual(plan(l, { checkIn: '08:20', lastScan: '10:35' }), ext(l));
});
test('เครื่องสแกนล่ม: มีแค่สแกนเว็บ หรือไม่มีสแกนเครื่องหลังเวลาลาจบ => ไม่ต่อ', () => {
  assert.deepStrictEqual(plan(base(), null, { colleague: { checkIn: '08:20', checkInSource: 'web', checkOut: '17:35', checkOutSource: 'web' } }), []);
  assert.deepStrictEqual(plan(base(), null, { colleague: { checkIn: '08:20', checkInSource: 'device' } }), []);
});
test('ต่อแล้ว ภายหลังพบสแกนกลับ หรือได้รับยกเว้น => คืนค่าเดิม', () => {
  const l = [lv('annual', '08:30', '10:30'), lv('sick', '10:30', '17:30', { autoExtended: { fromEnd: '12:00' } })];
  assert.deepStrictEqual(plan(l, { checkOut: '17:40' }), [{ id: l[1].id, action: 'revert' }]);
  assert.deepStrictEqual(plan([...l, lv('excused')], null), [{ id: l[1].id, action: 'revert' }]);
});
test('คืนค่าได้แม้ Accounting ยืนยันรอบแล้ว ถ้า MD ยังไม่อนุมัติเงินเดือน', () => {
  const l = [lv('annual', '08:30', '10:30'), lv('sick', '10:30', '17:30', { autoExtended: { fromEnd: '12:00' } })];
  assert.deepStrictEqual(plan(l, { checkOut: '17:40' }, { locked: true, mdLocked: false }), [{ id: l[1].id, action: 'revert' }]);
});
test('สามใบต่อกัน พักร้อน-ป่วย-กิจ => ต่อใบสุดท้าย', () => {
  const l = [lv('annual', '08:30', '09:30'), lv('sick', '09:30', '10:30'), lv('business', '10:30', '11:30')];
  assert.deepStrictEqual(plan(l, null), [{ id: l[2].id, action: 'extend' }]);
});
test('เครื่องสแกนดับกลางวัน (สแกนสุดท้ายของบริษัทแค่ 12:30) => ไม่ต่อ', () =>
  assert.deepStrictEqual(plan(base(), null, { colleague: { checkIn: '08:20', checkInSource: 'device', checkOut: '12:30', checkOutSource: 'device' } }), []));
test('พักร้อนกับป่วยไม่ต่อกันก็ต่อใบป่วย', () => {
  const l = [lv('annual', '08:30', '10:30'), lv('sick', '14:00', '15:00')];
  assert.deepStrictEqual(plan(l, null), ext(l));
});
test('ใบไม่ต่อกัน แม้มาทำงานระหว่างสองใบแล้วไม่กลับหลังใบป่วย => ต่อ (เจ้าของตัดสิน 2026-12-25)', () => {
  const l = [lv('annual', '08:30', '10:30'), lv('sick', '14:00', '15:00')];
  assert.deepStrictEqual(plan(l, { checkIn: '10:25', lastScan: '14:02' }), ext(l));
  assert.deepStrictEqual(plan(l, { checkIn: '10:15' }), ext(l));
  assert.deepStrictEqual(plan(l, { checkIn: '10:25', checkOut: '15:10' }), []);
});
test('ต่อเพิ่ม (topup) ต้องไม่ทับใบลาที่ยื่นครอบช่วงหลังแล้ว หรือมีคำขอค้าง', () => {
  const l = [lv('annual', '08:30', '10:30'), lv('business', '10:30', '11:30', { quotaShort: true }), lv('annual', '13:00', '17:30')];
  assert.deepStrictEqual(plan(l, null), []);
  assert.deepStrictEqual(plan([l[0], l[1], { ...l[2], status: 'pending-md' }], null), []);
});
test('ไม่พบข้อมูลพนักงานของใบ quotaShort => ข้าม ไม่พัง', () => {
  assert.deepStrictEqual(plan([lv('annual', '08:30', '10:30', { userId: 99 }), lv('sick', '10:30', '12:00', { userId: 99, quotaShort: true })], null), []);
});
test('ขาออกของใบลาช่วงสายไม่ถือว่ากลับมา', () => {
  const l = [lv('annual', '10:00', '11:00'), lv('sick', '14:00', '15:00')];
  assert.deepStrictEqual(plan(l, { checkIn: '08:20', lastScan: '10:01' }), ext(l));
});
test('สแกนก่อนลาจบเกิน 30 นาที => ยังต่อ · ภายใน 30 นาทีถือว่ากลับมา', () => {
  const l = base(); assert.deepStrictEqual(plan(l, { checkIn: '08:20', lastScan: '11:29' }), ext(l));
  assert.deepStrictEqual(plan(base(), { checkIn: '08:20', lastScan: '11:30' }), []);
});
test('แก้ "เวลากลับ" ของใบพักร้อนเช้า ไม่ยกเลิกการต่อใบป่วยบ่าย · เวลาหลังเริ่มลาป่วยยกเลิก', () => {
  const tc = t => ({ id: id++, userId: 7, type: 'time-correction', status: 'approved', dateFrom: D, dateTo: D, correctionField: 'returnTime', correctedTime: t });
  const l = [lv('annual', '08:30', '10:30'), lv('sick', '14:00', '15:00')];
  assert.deepStrictEqual(plan([...l, tc('10:25')], { checkIn: '10:25', lastScan: '14:02' }), ext(l));
  assert.deepStrictEqual(plan([...l, tc('14:55')], { checkIn: '10:25', lastScan: '14:02' }), []);
});
test('ลาป่วย 13:00-14:00 สแกน 13:10 อาจแค่แวะเอาของ => ต่อ · 13:30 ถือว่ากลับมา', () => {
  const l = [lv('annual', '08:30', '10:30'), lv('sick', '13:00', '14:00')];
  assert.deepStrictEqual(plan(l, { checkIn: '10:25', lastScan: '13:10', doorScans: ['10:25', '12:05', '13:10'] }), ext(l));
  assert.deepStrictEqual(plan(l, { checkIn: '10:25', lastScan: '13:30', doorScans: ['10:25', '13:30'] }), []);
});
test('ใบที่โควตาไม่พอ (quotaShort) ถูกลองต่อเพิ่มใหม่ และคืนได้เมื่อมีสแกนกลับ', () => {
  const l = [lv('annual', '08:30', '10:30'), lv('sick', '10:30', '12:00', { quotaShort: true })];
  assert.deepStrictEqual(plan(l, null), [{ id: l[1].id, action: 'topup' }]);
  assert.deepStrictEqual(plan(l, null, { locked: true }), []);
  assert.deepStrictEqual(plan(l, { checkOut: '17:40' }), [{ id: l[1].id, action: 'revert' }]);
});
const q = {};
vm.createContext(q);
vm.runInContext([extract('hourlyLeaveChargedMinutes'), extract('quotaExtendEnd')].join('\n') + '\nthis.f = quotaExtendEnd;', q);
test('ต่อใบตามโควตาที่เหลือ ทีละ 1 ชั่วโมง', () => {
  assert.strictEqual(q.f('10:30', '12:00', 9999), '17:30');
  assert.strictEqual(q.f('10:30', '12:00', 330), '17:30');   // 10:30-17:30 = 360 นาที ใช้ไปแล้ว 90 เพิ่ม 270
  assert.strictEqual(q.f('10:30', '12:00', 60), '14:00');    // ข้ามพักเที่ยง · เพิ่มได้ชั่วโมงเต็มเท่านั้น
  assert.strictEqual(q.f('10:30', '11:30', 120), '14:30');
  assert.strictEqual(q.f('10:30', '12:00', 59), '12:00');
  assert.strictEqual(q.f('10:30', '12:00', -60), '12:00');
});
console.log(`sick-auto-extend: ${n} passed`);
