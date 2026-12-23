// ลารายชั่วโมงสองใบในวันเดียวกัน (เจ้าของสั่ง 2026-12-23)
// เหตุการณ์จริง: ลาป่วยครึ่งเช้า 4 ชม. ได้อนุมัติแล้ว แต่ตอนบ่ายมาไม่ไหว ⇒ ต้องยื่นเพิ่มช่วงบ่ายได้เอง
// โดยไม่ต้องรอ MD/บัญชีเพิกถอนใบเช้า · ด่านกันซ้ำเดิมดูแค่วันที่ จึงปฏิเสธทั้งที่เวลาไม่ทับกัน
//
// กติกาที่เจ้าของตัดสิน: ใบลา annual/sick/business แบบรายชั่วโมง (ใบเดียว วันเดียว) สองใบของคนเดียวกัน
// ในวันเดียวกัน ผ่านได้ก็ต่อเมื่อช่วงเวลาไม่ทับกัน · เวลาต่อชนกันพอดี (จบ 13:30 เริ่ม 13:30) ถือว่าไม่ทับ
// ทุกกรณีอื่นกันซ้ำตามวันที่เหมือนเดิม · ใบที่ยกเลิก/ปฏิเสธ/เพิกถอนแล้วไม่นับ (isVoidLeaveStatus)
//
// ฟังก์ชันถูกดึงจากซอร์สจริงทั้งสองฝั่ง (ไม่ใช่สำเนาในเทสต์) และเทียบสำเนาตัวตัดสินทีละตัวอักษร
// เพราะนี่คือ DUAL-SYNC: ฝั่งหน้าเว็บ (app.js) ดักก่อนส่ง ฝั่งเซิร์ฟเวอร์ (server.js) ตัดสินจริง
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'attendance/js/app.js'), 'utf8');
const SERVER_SRC = fs.readFileSync(path.join(ROOT, 'attendance-server/backend/server.js'), 'utf8');
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function extractFunction(src, name) {
  const m = new RegExp(`^(async )?function ${name}\\(`, 'm').exec(src);
  if (!m) throw new Error(`function ${name} not found`);
  const i = src.indexOf('{', m.index);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(m.index, j + 1); }
  }
  throw new Error(`unbalanced ${name}`);
}
function constLine(src, name) {
  const m = new RegExp(`^const ${name} = [^;]+;`, 'm').exec(src);
  if (!m) throw new Error(`const ${name} not found`);
  return m[0];
}

const SHARED = ['parseHHMMToMins', 'isVoidLeaveStatus', 'sameDayHourlyLeavesDisjoint'];
const SHARED_CONSTS = ['HOURLY_LEAVE_TYPES'];

function makeServer() {
  const ctx = { HHMM_RE };
  vm.createContext(ctx);
  vm.runInContext([
    ...SHARED_CONSTS.map(n => constLine(SERVER_SRC, n)),
    constLine(SERVER_SRC, 'DATE_OVERLAP_LEAVE_TYPES'),
    ...[...SHARED, 'findOverlappingLeave'].map(n => extractFunction(SERVER_SRC, n)),
  ].join('\n'), ctx);
  return ctx;
}
function makeClient(leaves, userId) {
  const ctx = { HHMM_RE, DATA_LEAVES: leaves, currentUser: { id: userId } };
  vm.createContext(ctx);
  vm.runInContext([
    ...SHARED_CONSTS.map(n => constLine(APP_SRC, n)),
    ...[...SHARED, 'findOverlappingOwnLeave'].map(n => extractFunction(APP_SRC, n)),
  ].join('\n'), ctx);
  return ctx;
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}

const DAY = '2026-12-23';
let nextId = 1;
const hourly = (type, from, to, extra) => ({ id: nextId++, userId: 1, type, status: 'approved',
  dateFrom: DAY, dateTo: DAY, days: 0, hourlyStart: from, hourlyEnd: to, ...extra });
const fullDay = (type, extra) => ({ id: nextId++, userId: 1, type, status: 'approved',
  dateFrom: DAY, dateTo: DAY, days: 1, ...extra });

// ตัวช่วยถามฝั่งเซิร์ฟเวอร์ แบบเดียวกับที่ POST /api/leaves เรียก
const S = makeServer();
const serverSays = (leaves, type, from, to, extra) =>
  S.findOverlappingLeave(leaves, 1, type, DAY, DAY, undefined, from, to, extra);

console.log('ฝั่งเซิร์ฟเวอร์: findOverlappingLeave()');
test('เหตุการณ์จริง: เช้า 08:30-13:30 อนุมัติแล้ว ยื่นบ่าย 13:30-17:30 ต้องผ่าน', () => {
  const leaves = [hourly('sick', '08:30', '13:30')];
  assert.strictEqual(serverSays(leaves, 'sick', '13:30', '17:30'), null);
});
test('ลำดับกลับกัน: บ่ายมาก่อน แล้วยื่นเช้าทีหลัง ก็ผ่าน', () => {
  const leaves = [hourly('sick', '13:30', '17:30')];
  assert.strictEqual(serverSays(leaves, 'sick', '08:30', '13:30'), null);
});
test('ช่วงเวลาทับกันแม้นิดเดียว (13:00-14:00 ชน 08:30-13:30) ต้องถูกกัน', () => {
  const leaves = [hourly('sick', '08:30', '13:30')];
  assert.ok(serverSays(leaves, 'sick', '13:00', '14:00'));
});
test('ช่วงเวลาเดียวกันเป๊ะ ต้องถูกกัน', () => {
  const leaves = [hourly('sick', '08:30', '13:30')];
  assert.ok(serverSays(leaves, 'sick', '08:30', '13:30'));
});
test('ช่วงใหม่ครอบช่วงเก่าทั้งหมด ต้องถูกกัน', () => {
  const leaves = [hourly('sick', '10:00', '11:00')];
  assert.ok(serverSays(leaves, 'sick', '08:30', '17:30'));
});
test('ใบเก่าลาเต็มวัน (days>0) แล้วยื่นรายชั่วโมงเพิ่ม ต้องถูกกัน', () => {
  const leaves = [fullDay('sick')];
  assert.ok(serverSays(leaves, 'sick', '13:30', '17:30'));
});
test('ใบเก่ารายชั่วโมง แล้วยื่นใบใหม่แบบเต็มวัน (ไม่มีเวลา) ต้องถูกกัน', () => {
  const leaves = [hourly('sick', '08:30', '13:30')];
  assert.ok(serverSays(leaves, 'sick', undefined, undefined));
});
test('ใบใหม่รายชั่วโมงแต่ใบเก่าเป็นช่วงหลายวันที่คลุมวันนี้ ต้องถูกกัน', () => {
  const leaves = [fullDay('annual', { dateFrom: '2026-12-22', dateTo: '2026-12-24', days: 3 })];
  assert.ok(serverSays(leaves, 'sick', '13:30', '17:30'));
});
test('ต่างประเภท (ป่วยเช้า + พักร้อนบ่าย) ผ่านได้ถ้าเวลาไม่ทับ', () => {
  const leaves = [hourly('sick', '08:30', '13:30')];
  assert.strictEqual(serverSays(leaves, 'annual', '13:30', '17:30'), null);
});
test('ใบเช้าที่ยังรออนุมัติ (pending) ก็ไม่กันช่วงบ่ายที่ไม่ทับ', () => {
  const leaves = [hourly('sick', '08:30', '13:30', { status: 'pending-manager' })];
  assert.strictEqual(serverSays(leaves, 'sick', '13:30', '17:30'), null);
});
test('ใบที่ถูกยกเลิกไม่นับอยู่แล้ว (พฤติกรรมเดิมต้องไม่เปลี่ยน)', () => {
  const leaves = [hourly('sick', '08:30', '13:30', { status: 'cancelled' })];
  assert.strictEqual(serverSays(leaves, 'sick', '09:00', '10:00'), null);
});
test('คนละคนไม่เกี่ยวกัน', () => {
  const leaves = [hourly('sick', '08:30', '13:30', { userId: 2 })];
  assert.strictEqual(serverSays(leaves, 'sick', '09:00', '10:00'), null);
});
test('คนละวัน ไม่ทับอยู่แล้ว', () => {
  const leaves = [hourly('sick', '08:30', '13:30', { dateFrom: '2026-12-24', dateTo: '2026-12-24' })];
  assert.strictEqual(serverSays(leaves, 'sick', '08:30', '13:30'), null);
});
test('แก้ใบตัวเอง (exceptId) ไม่ชนกับตัวเอง', () => {
  const mine = hourly('sick', '08:30', '13:30');
  assert.strictEqual(S.findOverlappingLeave([mine], 1, 'sick', DAY, DAY, mine.id, '08:30', '13:30'), null);
});
test('ประเภทที่ไม่ใช่ลารายชั่วโมง (holiday-work) ยังกันตามวันที่เหมือนเดิม', () => {
  const leaves = [{ id: nextId++, userId: 1, type: 'holiday-work', status: 'approved', dateFrom: DAY, dateTo: DAY,
    hourlyStart: '08:30', hourlyEnd: '12:00' }];
  assert.ok(serverSays(leaves, 'holiday-work', '13:00', '17:00'));
});
test('เวลาในใบเสียรูป (ไม่ใช่ HH:MM) ถอยกลับไปกันตามวันที่ ไม่ปล่อยผ่าน', () => {
  const leaves = [hourly('sick', '08:30', '13:30')];
  assert.ok(serverSays(leaves, 'sick', '13:3', '17:30'));
  assert.ok(serverSays(leaves, 'sick', '17:30', '13:30'), 'จบก่อนเริ่ม ห้ามถือว่าไม่ทับ');
});

console.log('ฝั่งหน้าเว็บ: findOverlappingOwnLeave() ต้องตอบตรงกับเซิร์ฟเวอร์');
test('เช้า 08:30-13:30 อนุมัติแล้ว ยื่นบ่าย 13:30-17:30 ผ่าน / ทับกันถูกกัน', () => {
  const C = makeClient([hourly('sick', '08:30', '13:30')], 1);
  assert.strictEqual(C.findOverlappingOwnLeave('sick', DAY, DAY, '13:30', '17:30', null), null);
  assert.ok(C.findOverlappingOwnLeave('sick', DAY, DAY, '13:00', '14:00', null));
});
test('ลาเต็มวันของเดิม แล้วยื่นรายชั่วโมง ถูกกัน · ใบที่ยกเลิกไม่นับ', () => {
  assert.ok(makeClient([fullDay('sick')], 1).findOverlappingOwnLeave('sick', DAY, DAY, '13:30', '17:30', null));
  assert.strictEqual(makeClient([hourly('sick', '08:30', '13:30', { status: 'cancelled' })], 1)
    .findOverlappingOwnLeave('sick', DAY, DAY, '09:00', '10:00', null), null);
});
test('ประเภท business/annual/sick นับรวมกัน · ประเภทอื่นไม่เข้าด่านนี้', () => {
  const C = makeClient([hourly('business', '08:30', '13:30')], 1);
  assert.strictEqual(C.findOverlappingOwnLeave('annual', DAY, DAY, '13:30', '17:30', null), null);
  assert.ok(C.findOverlappingOwnLeave('annual', DAY, DAY, '10:00', '11:00', null));
  assert.strictEqual(C.findOverlappingOwnLeave('ot', DAY, DAY, '10:00', '11:00', null), null);
});

console.log('DUAL-SYNC: ตัวตัดสินสองฝั่งต้องเหมือนกันทุกตัวอักษร');
test('sameDayHourlyLeavesDisjoint และ HOURLY_LEAVE_TYPES เหมือนกัน', () => {
  assert.strictEqual(extractFunction(APP_SRC, 'sameDayHourlyLeavesDisjoint'),
    extractFunction(SERVER_SRC, 'sameDayHourlyLeavesDisjoint'));
  assert.strictEqual(constLine(APP_SRC, 'HOURLY_LEAVE_TYPES'), constLine(SERVER_SRC, 'HOURLY_LEAVE_TYPES'));
});
test('POST และ PUT ของเซิร์ฟเวอร์ส่งเวลาเข้า findOverlappingLeave ทั้งสองเส้นทาง', () => {
  // ไม่ใช่การพิสูจน์พฤติกรรม (พฤติกรรมพิสูจน์ด้านบนแล้ว) แต่กันกรณีใครเพิ่มเส้นทางที่สามแล้วลืมส่งเวลา
  const calls = SERVER_SRC.match(/=\s*findOverlappingLeave\([^;]*\);/g) || [];
  assert.strictEqual(calls.length, 2, `คาดว่ามี 2 จุดเรียก พบ ${calls.length}`);
  for (const c of calls) assert.ok(/hourlyStart/.test(c), `จุดเรียกไม่ส่งเวลา: ${c}`);
});

console.log(`\n${passed} passed${process.exitCode ? ' (มีที่ FAIL)' : ''}`);
