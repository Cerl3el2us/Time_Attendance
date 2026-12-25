// ผลตามมาของ "ลารายชั่วโมงสองใบในวันเดียวกัน" ต่อการสรุปวันทำงาน (เจ้าของสั่ง 2026-12-23)
// ที่มา: Opus ตรวจ diff ของ tests/hourly-leave-same-day.test.js แล้วพบว่าโค้ดสรุปวันสมมติว่า "หนึ่งวันมีใบลา
// รายชั่วโมงใบเดียว" ซึ่งหลังเปิดกฎใหม่ไม่จริงอีกแล้ว (ตรวจซ้ำกับโค้ดทั้งสองข้อแล้ว ไม่ได้เชื่อรายงานตรงๆ):
//   A. ลา 08:30-11:30 + 11:30-17:30 (ครอบทั้งวัน) ถูกจัดเป็น 'partial' ทั้งคู่ ⇒ วันนั้นขึ้น absent
//      ทั้งที่มีใบลาอนุมัติแล้วครบ 8 ชม. · ตัวเลขนี้ถูกแช่ในสแนปช็อตเงินเดือนของ MD
//   B. ลา 08:30-10:30 + 10:30-12:30 เข้างาน 12:25 ⇒ นับสายบนสลิป ทั้งที่ลาต่อเนื่องถึง 12:30
// วิธีแก้: รวมใบรายชั่วโมงที่ต่อกัน (รวมถึงที่คั่นด้วยพักเที่ยง) เป็นใบเดียวก่อนเข้าลูปของวัน แล้วให้
// leaveDayCoverage() ตัวเดิมตัดสิน ⇒ ใบรวมที่ครอบทั้งวันได้ 'full' ใบรวมที่ครอบเช้าได้ 'am' เหมือนใบเดียว
// DUAL-SYNC: mergeAdjacentHourlyLeaves() ต้องเหมือนกันทุกตัวอักษรใน app.js และ server.js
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
const CONSTS = ['LUNCH_START_MIN', 'LUNCH_END_MIN', 'STD_END_MIN', 'HALFDAY_TOL_MIN', 'PM_HALFDAY_LATEST_START_MIN'];
function load(src) {
  const ctx = { HHMM_RE };
  vm.createContext(ctx);
  vm.runInContext([...CONSTS.map(n => constLine(src, n)), extractFunction(src, 'leaveDayCoverage'),
    extractFunction(src, 'mergeAdjacentHourlyLeaves'), 'this.leaveDayCoverage = leaveDayCoverage;',
    'this.mergeAdjacentHourlyLeaves = mergeAdjacentHourlyLeaves;'].join('\n'), ctx);
  return ctx;
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}

const DAY = '2026-12-23';
const STD_START = 8 * 60 + 30;
let nextId = 1;
const hl = (type, from, to, extra) => ({ id: nextId++, userId: 1, type, status: 'approved',
  dateFrom: DAY, dateTo: DAY, days: 0, hourlyStart: from, hourlyEnd: to, ...extra });

for (const [side, src] of [['server', SERVER_SRC], ['client', APP_SRC]]) {
  const E = load(src);
  // สิ่งที่ลูปของวันทำ: รวมใบก่อน แล้วจัดประเภททีละใบ
  const classify = leaves => E.mergeAdjacentHourlyLeaves(leaves, DAY).map(l => E.leaveDayCoverage(l, DAY, STD_START));

  console.log(`${side}: ใบรายชั่วโมงที่ต่อกันถูกรวมเป็นใบเดียวก่อนจัดประเภท`);
  test('A: 08:30-11:30 + 11:30-17:30 ครอบทั้งวัน ⇒ full ใบเดียว (ไม่ใช่ partial สองใบ)', () => {
    assert.deepStrictEqual(classify([hl('sick', '08:30', '11:30'), hl('sick', '11:30', '17:30')]), ['full']);
  });
  test('A: ลำดับใบในอาร์เรย์สลับกันก็ได้ผลเดียวกัน', () => {
    assert.deepStrictEqual(classify([hl('sick', '11:30', '17:30'), hl('sick', '08:30', '11:30')]), ['full']);
  });
  test('A: กฎใหม่ 4+4 ชม. เช้า 08:30-13:30 + บ่าย 13:30-17:30 ⇒ full', () => {
    assert.deepStrictEqual(classify([hl('sick', '08:30', '13:30'), hl('sick', '13:30', '17:30')]), ['full']);
  });
  test('A: กฎเดิม เช้า 08:30-12:00 + บ่าย 13:00-17:30 คั่นพักเที่ยง ⇒ full', () => {
    assert.deepStrictEqual(classify([hl('sick', '08:30', '12:00'), hl('sick', '13:00', '17:30')]), ['full']);
  });
  test('B: 08:30-10:30 + 10:30-12:30 ต่อกัน ⇒ am (เหมือนลาเช้าใบเดียว) ไม่ใช่ partial ที่ทำให้สาย', () => {
    assert.deepStrictEqual(classify([hl('sick', '08:30', '10:30'), hl('sick', '10:30', '12:30')]), ['am']);
  });
  test('ช่วงว่างที่เป็นเวลางานจริง (11:00 ถึง 14:00 ไม่มีใบ) ไม่ถูกรวมข้าม', () => {
    assert.deepStrictEqual(classify([hl('sick', '08:30', '11:00'), hl('sick', '14:00', '17:30')]).sort(), ['partial', 'partial']);
  });
  test('ช่องว่างเล็กๆ ในเวลางาน (10:30-11:00) ไม่ถูกรวมข้าม', () => {
    assert.strictEqual(E.mergeAdjacentHourlyLeaves([hl('sick', '08:30', '10:30'), hl('sick', '11:00', '12:30')], DAY).length, 2);
  });
  test('ต่างประเภทที่ต่อกัน (ป่วยเช้า + พักร้อนบ่าย) รวมเป็นใบเดียวและใช้ประเภทของใบที่เริ่มก่อน', () => {
    const out = E.mergeAdjacentHourlyLeaves([hl('annual', '13:30', '17:30'), hl('sick', '08:30', '13:30')], DAY);
    assert.strictEqual(out.length, 1);
    assert.strictEqual(out[0].type, 'sick');
    assert.strictEqual(E.leaveDayCoverage(out[0], DAY, STD_START), 'full');
  });
  test('ไม่แตะใบที่ไม่เข้าข่าย: ใบลาเต็มวัน, ใบวันอื่น, ใบประเภทอื่น, ใบใบเดียว คืนอาร์เรย์เดิมเป๊ะ', () => {
    const one = [hl('sick', '08:30', '13:30')];
    assert.strictEqual(E.mergeAdjacentHourlyLeaves(one, DAY), one);
    const mixed = [{ id: 90, userId: 1, type: 'sick', status: 'approved', dateFrom: DAY, dateTo: DAY, days: 1 },
      hl('sick', '08:30', '10:30', { dateFrom: '2026-12-24', dateTo: '2026-12-24' }), hl('ot', '17:30', '19:00')];
    assert.strictEqual(E.mergeAdjacentHourlyLeaves(mixed, DAY), mixed);
  });
  test('ใบเสียรูป (เวลาไม่ใช่ HH:MM / จบก่อนเริ่ม) ไม่ถูกรวม ไม่ทำให้พัง', () => {
    const bad = [hl('sick', '08:30', '10:30'), hl('sick', 'xx', '12:30'), hl('sick', '12:30', '11:00')];
    assert.strictEqual(E.mergeAdjacentHourlyLeaves(bad, DAY), bad);
  });
  test('ไม่แก้ใบเดิม (รายการที่อ่านมาจากข้อมูลจริงต้องไม่ถูกดัดแปลง) และคืนใบรวมที่เป็นสำเนาใหม่', () => {
    const a = hl('sick', '08:30', '11:30'), b = hl('sick', '11:30', '17:30');
    const out = E.mergeAdjacentHourlyLeaves([a, b], DAY);
    assert.strictEqual(a.hourlyEnd, '11:30'); assert.strictEqual(b.hourlyStart, '11:30');
    assert.notStrictEqual(out[0], a);
    assert.strictEqual(out[0].id, a.id);
  });
}

console.log('DUAL-SYNC และการต่อสายเข้าลูปของวัน');
test('mergeAdjacentHourlyLeaves เหมือนกันทุกตัวอักษรทั้งสองไฟล์', () => {
  assert.strictEqual(extractFunction(APP_SRC, 'mergeAdjacentHourlyLeaves'), extractFunction(SERVER_SRC, 'mergeAdjacentHourlyLeaves'));
});
test('generatePeriodDays ทั้งสองเอนจินส่งใบที่อนุมัติแล้วผ่าน mergeAdjacentHourlyLeaves ก่อนวนทีละใบ', () => {
  // ชั้นนี้เป็นการจับข้อความ พิสูจน์แค่ว่าสายต่ออยู่ ไม่ใช่พฤติกรรม (พฤติกรรมพิสูจน์ในสองชั้นบน)
  for (const [side, src] of [['server', SERVER_SRC], ['client', APP_SRC]]) {
    const i = src.indexOf('function generatePeriodDays(');
    const j = src.indexOf('days.push({', i);
    const body = src.slice(i, j);
    // 2026-12-23: ผลของการรวมถูกเก็บใน _approvedDay ครั้งเดียว (ใช้ทั้งคิดชั่วโมงขาดและวนทับซ้อนใบลา) แล้วลูป
    // forEach วนจากตัวแปรนั้น -- ต้องยังเป็น "ใบที่อนุมัติแล้วของคนนี้ ผ่านการรวมแล้ว" ไม่ใช่รายการดิบ
    // 2026-12-25: _approvedRaw คือผลการรวม แล้ว _approvedDay แปลงเฉพาะ "เวลากลับ" ของใบเช้าเป็นเวลาเข้า
    assert.ok(/const _approvedRaw = [^;]*mergeAdjacentHourlyLeaves\(\s*(?:DATA_LEAVES|leaves)\.filter\(l => l\.userId == uid && l\.status === 'approved'\)\s*,\s*dateStr\s*\)/.test(body) &&
      /const _approvedDay = _approvedRaw\.map\(/.test(body),
      `${side}: _approvedDay ไม่ได้มาจาก mergeAdjacentHourlyLeaves ของใบที่อนุมัติแล้ว`);
    assert.ok(/_approvedDay\.forEach\(l => \{/.test(body), `${side}: ลูปของวันไม่ได้วนจาก _approvedDay`);
  }
});

console.log(`\n${passed} passed${process.exitCode ? ' (มีที่ FAIL)' : ''}`);
