// กติกาลาเช้า (เจ้าของยืนยัน 2026-12-28 · มีผล 2026-12-29):
//  ก. สแกนครั้งแรกคือเข้างาน -- มีสแกนครั้งเดียวหลังบ่ายโมงก็ต้องขึ้นสาย
//  ข. ลาพักร้อนเช้า มีสแกนกี่โมงก็ได้ = มาแล้ว (เจ้าของตัดสินรอบสุดท้าย) · ไม่มีสแกนเลย = ขาด · มาหลังลาจบ = สาย ไม่ใช่ขาด
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

let n = 0;
const test = (name, fn) => { try { fn(); n++; } catch (e) { console.log(`  FAIL ${name}: ${e.message}`); process.exitCode = 1; } };
const at = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

for (const file of ['attendance/js/app.js', 'attendance-server/backend/server.js']) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r/g, '');
  const fn = name => {
    const m = new RegExp(`^function ${name}\\(`, 'm').exec(src);
    for (let j = src.indexOf(') {', m.index) + 2, d = 0; j < src.length; j++) {
      if (src[j] === '{') d++;
      else if (src[j] === '}' && !--d) return src.slice(m.index, j + 1);
    }
    throw new Error(`unbalanced ${name}`);
  };
  const c = name => {
    const m = new RegExp(`^const ${name}\\s*= [^;]+;`, 'm').exec(src);
    if (!m) throw new Error(`const ${name} not found in ${file}`);
    return m[0];
  };
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext([...['LUNCH_START_MIN', 'LUNCH_END_MIN', 'STD_END_MIN', 'HALFDAY_TOL_MIN', 'PM_HALFDAY_LATEST_START_MIN', 'SCAN_STRICT_FROM'].map(c),
    ...['leaveDayCoverage', 'hourlyChains', 'returnFromMin', 'absenceForDay', 'lateAfterLeaveMin', 'returnLateMinutes'].map(fn),
    'this.abs = absenceForDay; this.late = returnLateMinutes;'].join('\n'), ctx);

  const leave = (end, date, type = 'annual') => [{ type, hourlyStart: '08:30', hourlyEnd: end, days: 0, dateFrom: date }];
  const absent = (scans, end = '09:30', date = '2027-01-04', type) =>
    ctx.abs(leave(end, date, type), 510, true, at(scans[scans.length - 1]), at(scans[0]), at(scans[0])).absentMinutes;
  const side = file.includes('server') ? 'server' : 'web';

  test(`${side}: สแกนครั้งเดียวกี่โมงก็ได้ ไม่ขาด`, () => { for (const t of ['08:20', '08:40', '09:05']) assert.strictEqual(absent([t]), 0, t); });
  // build 278 นับจากเวลาจบ ทำให้คนมาก่อนเวลาแล้วไม่สแกนออกโดนขาด
  test(`${side}: ลาครึ่งเช้า มา 08:20 11:40 12:45 สแกนเดียว ไม่ขาด`, () => { for (const t of ['08:20', '11:40', '12:45']) assert.strictEqual(absent([t], '13:30'), 0, t); });
  test(`${side}: ไม่มีสแกนเลย = ขาด 7 ชม.`, () => assert.strictEqual(ctx.abs(leave('09:30', '2027-01-04'), 510, false, null, null, null).absentMinutes, 420));
  test(`${side}: มาเกินเวลาลา = สาย ไม่ใช่ขาด`, () => assert.strictEqual(absent(['10:30']), 0));
  test(`${side}: มาก่อนแล้วมีสแกนออกตอนเย็น ไม่ขาด`, () => assert.strictEqual(absent(['08:40', '17:35']), 0));
  test(`${side}: ก่อนวันมีผล ผลเดิม`, () => assert.strictEqual(absent(['08:20'], '09:30', '2026-12-28'), 420));
  test(`${side}: ป่วย/กิจยังใช้การต่อใบแบบเดิม`, () => assert.strictEqual(absent(['08:40'], '09:30', '2027-01-04', 'sick'), 0));
  const pl = { hourlyStart: '08:30', hourlyEnd: '13:30', coverage: 'am' };
  test(`${side}: สแกนเดียว 14:00 หลังลาเช้า = สาย 30 นาที`, () => assert.strictEqual(ctx.late(pl, '14:00', '14:00', '2027-01-04'), 30));
  test(`${side}: สแกนเดียว ก่อนวันมีผล ผลเดิม`, () => assert.strictEqual(ctx.late(pl, '14:00', '14:00', '2026-12-28'), 0));
}
console.log(`morning-return: ${n} passed`);
