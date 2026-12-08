// แนบไฟล์ย้อนหลังในใบที่อนุมัติแล้ว (2026-12-08)
// Spec: docs/superpowers/specs/2026-12-08-retro-attachment-design.md
//
// ยามของฟีเจอร์นี้ ตั้งใจให้ **รันตรรกะจริง** ไม่ใช่จับข้อความ: ดึงฟังก์ชันออกมาจากไฟล์ต้นฉบับ
// แล้วรันใน vm ตามแบบ tests/leave-partial-cancel.test.js ซึ่งเป็นยามของฟีเจอร์พี่น้องกัน
// (ยกเลิกวันลาบางวันของใบที่อนุมัติแล้ว) -- เหตุที่ต้องรันจริงเพราะด่านของงานนี้มี 6 ชั้น
// และ "ข้อความอยู่ในไฟล์" ไม่ได้พิสูจน์ว่าด่านทำงานถูก
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'attendance/js/app.js'), 'utf8');
const SERVER_SRC = fs.readFileSync(path.join(ROOT, 'attendance-server/backend/server.js'), 'utf8');

// สำเนาของตัวดึงฟังก์ชันที่ข้ามวงเล็บของรายการพารามิเตอร์ก่อน (ไม่ใช่หา `{` ตัวแรก ซึ่งจะได้
// signature ที่ถูกตัดและทำให้ทุก assertion ผ่าน/แดงด้วยเหตุผลผิด -- คำเตือนนี้ลอกมาจาก
// tests/write-gate.test.js ที่เจอกับดักนี้มาแล้ว)
function extractFunction(src, name) {
  const re = new RegExp(`^(async )?function ${name}\\(`, 'm');
  const m = re.exec(src);
  if (!m) throw new Error(`function ${name} not found`);
  let i = src.indexOf('(', m.index);
  let paren = 0;
  for (; i < src.length; i++) {
    if (src[i] === '(') paren++;
    else if (src[i] === ')') { paren--; if (paren === 0) { i++; break; } }
  }
  const bodyStart = src.indexOf('{', i);
  let depth = 0;
  for (let j = bodyStart; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(m.index, j + 1); }
  }
  throw new Error(`unbalanced ${name}`);
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { process.exitCode = 1; console.log(`  FAIL  ${name}\n        ${e.message}`); }
}

// ---------- ชุดที่ 1: predicate ต้องตอบเหมือนกันทั้งสองฝั่ง ----------
// ดึงบรรทัดประกาศ `const NAME = new Set([...]);` จริงจากซอร์ส เพื่อให้เทสต์รันชุดที่ไฟล์นั้นประกาศเอง
// (ไม่ใช่สำเนาที่เทสต์เตรียมให้ ซึ่งทำให้ถ้ามีใครเพิ่ม 'annual' หรือถอด 'driver-ot' ฝั่งเดียว เทสต์ก็ยังเขียวอยู่)
function extractConstLine(src, name, label) {
  const re = new RegExp(`^const ${name} = new Set\\(\\[.*\\]\\);$`, 'm');
  const m = re.exec(src);
  if (!m) throw new Error(`const ${name} declaration not found in ${label}`);
  return m[0];
}
function makePredicate(src) {
  const label = src === APP_SRC ? 'attendance/js/app.js'
    : src === SERVER_SRC ? 'attendance-server/backend/server.js' : 'unknown source';
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(extractConstLine(src, 'ATTACHABLE_LEAVE_TYPES', label), ctx);
  vm.runInContext(extractFunction(src, 'canAttachToApprovedLeave'), ctx);
  return ctx;
}
const bothSides = () => [['client', makePredicate(APP_SRC)], ['server', makePredicate(SERVER_SRC)]];
const SICK_APPROVED = {
  id: 7, userId: 1, type: 'sick', status: 'approved',
  dateFrom: '2026-11-20', dateTo: '2026-11-21', days: 2,
};

console.log('predicate: สองฝั่งต้องตอบเหมือนกัน');
test('ใบลาป่วยที่อนุมัติแล้ว แนบได้', () => {
  for (const [side, X] of bothSides()) {
    assert.strictEqual(X.canAttachToApprovedLeave(SICK_APPROVED), true, side);
  }
});
test('ครบทั้ง 4 ประเภทที่รับไฟล์แนบ', () => {
  for (const [side, X] of bothSides()) {
    for (const type of ['sick', 'ot', 'driver-ot', 'holiday-work']) {
      assert.strictEqual(X.canAttachToApprovedLeave({ ...SICK_APPROVED, type }), true, `${side} ${type}`);
    }
  }
});
test('ประเภทที่ไม่มีช่องแนบไฟล์ แนบไม่ได้', () => {
  for (const [side, X] of bothSides()) {
    for (const type of ['annual', 'business', 'offsite', 'long-distance',
                        'personal-car', 'upcountry', 'abroad', 'time-correction']) {
      assert.strictEqual(X.canAttachToApprovedLeave({ ...SICK_APPROVED, type }), false, `${side} ${type}`);
    }
  }
});
test('ใบที่ยังไม่อนุมัติ หรือถูกถอน/ปฏิเสธ/ยกเลิก แนบทางนี้ไม่ได้', () => {
  for (const [side, X] of bothSides()) {
    for (const status of ['pending', 'pending-accounting', 'pending-md',
                          'rejected', 'cancelled', 'revoked']) {
      assert.strictEqual(X.canAttachToApprovedLeave({ ...SICK_APPROVED, status }), false, `${side} ${status}`);
    }
    assert.strictEqual(X.canAttachToApprovedLeave(null), false, side + ' null');
    assert.strictEqual(X.canAttachToApprovedLeave({}), false, side + ' empty');
  }
});
test('สำเนาทั้งสองฝั่งมีคอมเมนต์ DUAL-SYNC กำกับ', () => {
  for (const [name, src] of [['app.js', APP_SRC], ['server.js', SERVER_SRC]]) {
    const fn = extractFunction(src, 'canAttachToApprovedLeave');
    // อ่านคอมเมนต์ทั้งบล็อกที่อยู่เหนือฟังก์ชัน ไม่ว่ายาวแค่ไหน -- การนับอักขระถอยหลังจะหยุดอ่าน
    // เงียบๆ เมื่อคอมเมนต์ของสำเนาใดโตขึ้น (กับดักเดียวกับที่ leave-partial-cancel เขียนไว้)
    const before = src.slice(0, src.indexOf(fn)).split('\n');
    // ตัวสุดท้ายคือ "" (ข้อความก่อนคำว่า function บนบรรทัดเดียวกัน) -- ต้องทิ้ง ไม่งั้นลูปด้านล่าง
    // หยุดทันทีเพราะบรรทัดว่างไม่ขึ้นต้นด้วย `//` แล้วไม่เคยอ่านคอมเมนต์เลย
    before.pop();
    let block = '';
    for (let i = before.length - 1; i >= 0 && before[i].trim().startsWith('//'); i--) {
      block = before[i] + '\n' + block;
    }
    assert.ok(/DUAL-SYNC/.test(block), `${name} ไม่มีคอมเมนต์ DUAL-SYNC เหนือ canAttachToApprovedLeave`);
  }
});

console.log(`\n${passed} passed`);
