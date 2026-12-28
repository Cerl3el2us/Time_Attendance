// ชั่วโมงที่ขาดงานต่อวัน (เจ้าของตัดสิน 2026-12-23) · ยามของ absenceForDay() ใน app.js และ server.js
// กฎที่ล็อกไว้ที่นี่ (ทุกข้อเป็นคำของเจ้าของ ไม่ใช่การเดา):
//  - วันทำงาน 480 นาที (08:30-17:30 ไม่นับพักเที่ยง) · ขาด = นาทีที่หายไปโดยไม่มีใบลาครอบ
//  - ลาพักร้อนแล้วไม่สแกนหลังเวลาที่ลา = ขาดตามชั่วโมงที่หาย (ต้องยื่นลาเพิ่ม ไม่งั้นถูกหักเงิน)
//  - ลาป่วย/ลากิจรายชั่วโมงที่เริ่มตอนเข้างานแล้วไม่สแกนเลย = ลาเต็มวัน
//  - ลาป่วย/ลากิจกลางวันที่ไม่กลับมา = นับครอบช่วงหลังใบลาให้อัตโนมัติ
//  - ลาป่วย/ลากิจบ่ายแต่ไม่มาช่วงเช้าเลย = ช่วงเช้าขึ้นขาด
//  - มาแต่เกินเวลาที่ลา = สาย ไม่ใช่ขาด (ส่วนนั้นอยู่ที่ generatePeriodDays ไม่ใช่ที่นี่)
// DUAL-SYNC: absenceForDay() ต้องเหมือนกันทุกตัวอักษรใน app.js และ server.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'attendance/js/app.js'), 'utf8');
const SERVER_SRC = fs.readFileSync(path.join(ROOT, 'attendance-server/backend/server.js'), 'utf8');

function extractFunction(src, name) {
  const m = new RegExp(`^(async )?function ${name}\\(`, 'm').exec(src);
  if (!m) throw new Error(`function ${name} not found`);
  const i = src.indexOf('{', m.index);
  let d = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (!d) return src.slice(m.index, j + 1); }
  }
  throw new Error(`unbalanced ${name}`);
}
function constLine(src, name) {
  const m = new RegExp(`^const ${name}\\s*= [^;]+;`, 'm').exec(src);
  if (!m) throw new Error(`const ${name} not found`);
  return m[0];
}
const CONSTS = ['LUNCH_START_MIN', 'LUNCH_END_MIN', 'STD_END_MIN', 'HALFDAY_TOL_MIN', 'PM_HALFDAY_LATEST_START_MIN', 'SCAN_STRICT_FROM'];
function load(src) {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext([...CONSTS.map(n => constLine(src, n)), extractFunction(src, 'leaveDayCoverage'),
    extractFunction(src, 'hourlyChains'), extractFunction(src, 'returnFromMin'),
    extractFunction(src, 'absenceForDay'), 'this.absenceForDay = absenceForDay;'].join('\n'), ctx);
  return ctx;
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}

const DAY = '2026-12-29';
const STD = 8 * 60 + 30;
const T = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
let nextId = 1;
const hl = (type, from, to) => ({ id: nextId++, userId: 1, type, status: 'approved',
  dateFrom: DAY, dateTo: DAY, days: 0, hourlyStart: from, hourlyEnd: to });
const dayLeave = type => ({ id: nextId++, userId: 1, type, status: 'approved', dateFrom: DAY, dateTo: DAY, days: 1 });

// ไม่สแกน: hadScan=false · สแกนครั้งสุดท้ายที่ hh:mm: hadScan=true
const NO_SCAN = [false, null];
const scan = hhmm => [true, T(hhmm)];

for (const [side, src] of [['server', SERVER_SRC], ['client', APP_SRC]]) {
  const E = load(src);
  const abs = (leaves, [had, last]) => E.absenceForDay(leaves, STD, had, last);

  console.log(`${side}: absenceForDay`);
  test('Opus หลัง deploy: ลาเช้า 08:30-10:30 เช็กอิน 10:20 ไม่เช็กเอาต์ => กลับมาแล้ว ไม่ขาด (มาเร็วต้องไม่ถูกหักมากกว่ามาสาย)', () => {
    assert.strictEqual(abs([hl('annual', '08:30', '10:30')], scan('10:20')).absentMinutes, 0);
    assert.strictEqual(abs([hl('annual', '08:30', '10:30')], scan('10:45')).absentMinutes, 0);
  });
  test('ใบลาบ่ายเริ่ม 13:30 สแกนแค่ช่วงเช้า => ยังขาดตามกติกาเดิม (ต้องมีสแกนหลังเวลาลาจบ)', () => {
    assert.strictEqual(abs([hl('annual', '13:30', '15:30')], scan('12:00')).absentMinutes, 120);
  });
  test('2026-12-25 รีวิว: ใบลาใบที่สองช่วงบ่ายต้องไม่ลบชั่วโมงที่หายตรงกลาง (เช้าไม่กลับ 11:00-15:00 = 180)', () => {
    assert.strictEqual(abs([hl('annual', '10:00', '11:00')], scan('08:20')).absentMinutes, 330);
    assert.strictEqual(abs([hl('annual', '10:00', '11:00'), hl('annual', '15:00', '17:30')], scan('08:20')).absentMinutes, 180);
  });
  test('2026-12-25 รีวิว: ลาเช้า + ลาบ่าย กลับจากใบเช้าแล้วแต่ไม่มีสแกนหลังใบบ่าย => คิดใบบ่ายตามกติกาของมันเอง (150)', () => {
    assert.strictEqual(abs([hl('annual', '08:30', '09:30'), hl('annual', '14:00', '15:00')], scan('09:25')).absentMinutes, 150);
    assert.strictEqual(abs([hl('annual', '08:30', '09:30'), hl('annual', '14:00', '15:00')], scan('17:30')).absentMinutes, 0);
  });
  test('2026-12-25 รีวิวรอบสอง: ลาป่วย/ลากิจใบหลังยังครอบช่วงหลังใบของมันเอง (พักร้อน 10-11 + ป่วย 15-16, สแกน 08:20 = 180)', () => {
    assert.strictEqual(abs([hl('annual', '10:00', '11:00'), hl('sick', '15:00', '16:00')], scan('08:20')).absentMinutes, 180);
  });
  test('2026-12-25 รีวิวรอบสอง: ใบเช้าสองใบเว้นช่องสั้นๆ มาเร็วต้องไม่ถูกหักมากกว่ามาสาย', () => {
    assert.strictEqual(abs([hl('annual', '08:30', '09:30'), hl('annual', '09:45', '10:30')], scan('10:20')).absentMinutes, 0);
    assert.strictEqual(abs([hl('annual', '08:00', '08:30'), hl('annual', '08:40', '10:30')], scan('10:20')).absentMinutes, 0);
  });
  test('2026-12-25 รีวิวรอบสาม: ป่วย/กิจที่ไม่กลับต้องครอบต่อ ไม่ใช่ถือว่ากลับแล้วจนใบพักร้อนใบถัดไปถูกคิด', () => {
    assert.strictEqual(abs([hl('sick', '08:30', '09:30'), hl('sick', '09:45', '10:30'), hl('annual', '10:45', '12:15')], scan('10:24')).absentMinutes, 0);
  });
  test('ไม่มีใบลา ไม่สแกน => ขาดทั้งวัน 480 นาที', () => {
    assert.deepStrictEqual({ ...abs([], NO_SCAN) }, { absentMinutes: 480, coveredAsFull: false });
  });
  test('ไม่มีใบลา มีสแกน => ไม่ขาด', () => {
    assert.strictEqual(abs([], scan('08:30')).absentMinutes, 0);
  });
  test('ใบลาเต็มวัน (days>0) => ไม่ขาด', () => {
    assert.strictEqual(abs([dayLeave('annual')], NO_SCAN).absentMinutes, 0);
  });
  test('พักร้อน 08:30-10:30 ไม่สแกน => ขาด 360 (ลา 2 ชม. หาย = ขาด 6 ชม.)', () => {
    assert.deepStrictEqual({ ...abs([hl('annual', '08:30', '10:30')], NO_SCAN) }, { absentMinutes: 360, coveredAsFull: false });
  });
  test('พักร้อน 08:30-13:30 (ครึ่งเช้า 4 ชม.) ไม่สแกน => ขาด 240', () => {
    assert.strictEqual(abs([hl('annual', '08:30', '13:30')], NO_SCAN).absentMinutes, 240);
  });
  test('ลาป่วย 08:30-10:30 ไม่สแกน => ลาเต็มวัน ไม่ขาด', () => {
    assert.deepStrictEqual({ ...abs([hl('sick', '08:30', '10:30')], NO_SCAN) }, { absentMinutes: 0, coveredAsFull: true });
  });
  test('ลากิจ 08:30-13:30 ไม่สแกน => ลาเต็มวัน ไม่ขาด', () => {
    assert.deepStrictEqual({ ...abs([hl('business', '08:30', '13:30')], NO_SCAN) }, { absentMinutes: 0, coveredAsFull: true });
  });
  test('ลาป่วยบ่าย 13:30-17:30 แต่ไม่มีสแกนช่วงเช้า => ช่วงเช้าขึ้นขาด 240', () => {
    assert.deepStrictEqual({ ...abs([hl('sick', '13:30', '17:30')], NO_SCAN) }, { absentMinutes: 240, coveredAsFull: false });
  });
  test('พักร้อนบ่าย 13:30-17:30 ไม่สแกน => ขาด 240', () => {
    assert.strictEqual(abs([hl('annual', '13:30', '17:30')], NO_SCAN).absentMinutes, 240);
  });
  test('ลาป่วย 13:30-15:30 มีสแกนเช้า ไม่มีสแกนหลัง 15:30 => ครอบให้อัตโนมัติ ไม่ขาด', () => {
    assert.deepStrictEqual({ ...abs([hl('sick', '13:30', '15:30')], scan('08:30')) }, { absentMinutes: 0, coveredAsFull: false });
  });
  test('พักร้อน 13:30-15:30 มีสแกนเช้า ไม่มีสแกนหลัง 15:30 => ขาด 120 (ต้องยื่นพักร้อนเพิ่ม)', () => {
    assert.strictEqual(abs([hl('annual', '13:30', '15:30')], scan('08:30')).absentMinutes, 120);
  });
  test('พักร้อน 08:30-10:30 สแกนเข้า 11:00 => ไม่ขาด (เป็นสาย 30 นาที ซึ่งเป็นเรื่องของ generatePeriodDays)', () => {
    assert.strictEqual(abs([hl('annual', '08:30', '10:30')], scan('11:00')).absentMinutes, 0);
  });
  test('สแกนล่าสุดตรงเวลาที่ลาจบพอดี => ถือว่ากลับมาแล้ว ไม่ขาด', () => {
    assert.strictEqual(abs([hl('annual', '13:30', '15:30')], scan('15:30')).absentMinutes, 0);
  });
  test('ใบรวมพักร้อน 08:30-12:30 (ทับพักเที่ยง 30 นาที) ไม่สแกน => ขาด 270', () => {
    assert.strictEqual(abs([hl('annual', '08:30', '12:30')], NO_SCAN).absentMinutes, 270);
  });
  test('พักร้อน 11:30-13:30 คร่อมพักเที่ยง มีสแกนเช้า ไม่กลับ => ขาด 240 (13:30-17:30)', () => {
    assert.strictEqual(abs([hl('annual', '11:30', '13:30')], scan('08:30')).absentMinutes, 240);
  });
  test('ใบเริ่มก่อนเวลาเข้างาน 08:00-12:00 ถูกตัดให้อยู่ในวันทำงาน (ไม่สแกน => ขาด 270 ไม่ใช่ 240)', () => {
    assert.strictEqual(abs([hl('annual', '08:00', '12:00')], NO_SCAN).absentMinutes, 270);
  });
  test('เช็กเอาต์ข้ามเที่ยงคืน (ผู้เรียกส่ง +1440) ไม่ถูกมองว่าไม่กลับมา', () => {
    assert.strictEqual(abs([hl('annual', '13:30', '15:30')], [true, 60 + 1440]).absentMinutes, 0);
  });
  test('ใบเสียรูป (เวลาไม่ใช่ HH:MM) ไม่ทำให้พัง และไม่ถูกนับเป็นขาด', () => {
    assert.doesNotThrow(() => abs([hl('annual', 'xx', '10:30')], NO_SCAN));
    assert.strictEqual(abs([hl('annual', 'xx', '10:30')], NO_SCAN).absentMinutes, 0);
  });
  test('ประเภทอื่นนอกจาก annual/sick/business ไม่ถูกนับเป็นใบลา', () => {
    assert.strictEqual(abs([hl('ot', '17:30', '19:00')], NO_SCAN).absentMinutes, 480);
  });
}

console.log('สแกนที่ใช้ตัดสินว่า "กลับมาแล้ว" และสายของคนขับ');
for (const [side, src] of [['server', SERVER_SRC], ['client', APP_SRC]]) {
  // ตัดถึงคอลัมน์แรกที่ปิดฟังก์ชัน: ฝั่ง server มีค่าเริ่มต้น = {} ในวงเล็บพารามิเตอร์ extractFunction จึงใช้ไม่ได้
  const from = src.indexOf('function generatePeriodDays(');
  const body = src.slice(from, src.indexOf(src.includes('\r\n') ? '\r\n}' : '\n}', from));
  test(`${side}: สแกนล่าสุดของวัน (lastScan) ถูกนับ -- สแกนกลับก่อนเที่ยงไม่อยู่ใน checkIn/checkOut`, () => {
    const m = /const _absScanMins = \[([^\]]*)\]/.exec(body);
    assert.ok(m && /_absLastScan/.test(m[1]), '_absScanMins ต้องมี _absLastScan');
    assert.ok(/const _absLastScan = [^;]*lastScan/.test(body));
    assert.ok(/!!\(checkIn \|\| checkOut \|\| _absLastScan \|\|/.test(body));
  });
  test(`${side}: คนขับไม่ถูกนับสายจากใบลาครึ่งเช้าที่กลับหลังพักเที่ยง`, () => {
    const m = /status = ([^;]*)returnLateMinutes\(/.exec(body);
    assert.ok(m && /role !== 'driver'/.test(m[1]));
  });
}

console.log('ข้อความฟังก์ชันตรงกันทั้งสองไฟล์ (DUAL-SYNC)');
test('absenceForDay เหมือนกันทุกตัวอักษรใน app.js และ server.js', () => {
  assert.strictEqual(extractFunction(APP_SRC, 'absenceForDay'), extractFunction(SERVER_SRC, 'absenceForDay'));
});

test('absenceRulesOn เหมือนกันทุกตัวอักษรใน app.js และ server.js', () => {
  assert.strictEqual(extractFunction(APP_SRC, 'absenceRulesOn'), extractFunction(SERVER_SRC, 'absenceRulesOn'));
});

console.log(`\n${passed} passed`);
