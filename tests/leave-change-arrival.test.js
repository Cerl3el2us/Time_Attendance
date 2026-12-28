// ด่านเวลาของคำขอเปลี่ยนใบลา (เจ้าของสั่ง 2026-12-28): ต้องมีสแกน/เช็กอิน · ลาชั่วโมงเต็ม · ลาเช้าสายได้ไม่ถึง 1 ชม.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

function load(file) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r/g, '');
  return name => {
    const m = new RegExp(`^function ${name}\\(`, 'm').exec(src);
    if (!m) throw new Error(`function ${name} not found in ${file}`);
    const i = src.indexOf(') {', m.index) + 2;
    for (let j = i, d = 0; j < src.length; j++) {
      if (src[j] === '{') d++;
      else if (src[j] === '}' && !--d) return src.slice(m.index, j + 1);
    }
    throw new Error(`unbalanced ${name}`);
  };
}
const NAMES = ['hourlyLeaveChargedMinutes', 'hourlyLeaveEndFromHours', 'wholeHourLeaveError', 'leaveChangeMorningEnds', 'leaveChangeSeen', 'leaveChangeTimeError'];
const PRELUDE = `
const WHOLE_HOUR_LEAVE_MAX_HOURS = 7, WHOLE_HOUR_LEAVE_GRID_MIN = 30, WHOLE_HOUR_LEAVE_DAY_END_MIN = 1050;
const parseHHMMToMins = s => { const m = /^(\\d{1,2}):(\\d{2})$/.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : NaN; };
const wholeHourLeaveDayStartMin = () => 510;
const lateNightCheckoutMins = s => { const m = /^(\\d{2}):(\\d{2})$/.exec(String(s || '')); if (!m) return NaN; const v = +m[1] * 60 + +m[2]; return v < 330 ? v + 1440 : v; };
`;
let n = 0;
const test = (name, fn) => { try { fn(); n++; } catch (e) { console.log(`  FAIL ${name}: ${e.message}`); process.exitCode = 1; } };
const server = load('attendance-server/backend/server.js'), web = load('attendance/js/app.js');
const ctx = {}; vm.createContext(ctx);
vm.runInContext(PRELUDE + NAMES.map(server).join('\n') + '\nthis.err = leaveChangeTimeError; this.ends = leaveChangeMorningEnds; this.seen = leaveChangeSeen;', ctx);
const at = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const err = (s, e, arrival) => ctx.err(s, e, arrival != null, arrival == null ? null : at(arrival));

test('ไม่มีสแกนหรือเช็กอินเลย ยื่นไม่ได้', () => assert.strictEqual(err('13:30', '17:30', null), 'no-scan'));
test('ต้องเป็นชั่วโมงเต็มเสมอ', () => {
  assert.strictEqual(err('13:00', '17:30', '08:20'), 'not-whole-hour');
  assert.strictEqual(err('15:00', '17:30', '08:20'), 'not-whole-hour');
});
test('ลาบ่ายไม่ต้องมีสแกนออก', () => assert.strictEqual(err('15:30', '17:30', '08:20'), null));
test('มาถึง 14:00 เลือก 13:30 (สาย) หรือ 14:30 ได้', () => {
  assert.strictEqual(err('08:30', '13:30', '14:00'), null);
  assert.strictEqual(err('08:30', '14:30', '14:00'), null);
});
test('มาถึง 14:00 เลือกจบก่อน 13:30 ไม่ได้', () => assert.strictEqual(err('08:30', '11:30', '14:00'), 'before-arrival'));
test('มาถึงตรงจุดลงตัว ต้องลาถึงเวลานั้น', () => {
  assert.strictEqual(err('08:30', '13:30', '14:30'), 'before-arrival');
  assert.strictEqual(err('08:30', '14:30', '14:30'), null);
});
test('มาถึงช้า จะลาช่วงอื่นที่ไม่เริ่มตอนเข้างานไม่ได้', () => {
  assert.strictEqual(err('09:00', '10:00', '11:40'), 'must-start-morning');
  assert.strictEqual(err('16:30', '17:30', '12:55'), 'must-start-morning');
  assert.strictEqual(err('09:00', '10:00', '09:20'), null); // สายไม่ถึง 1 ชม. เลือกช่วงได้ (เป็นสายปกติ)
});
test('เวลาเข้าที่บัญชีแก้ ✎ ชนะสแกนประตู', () => assert.strictEqual(ctx.seen({ checkIn: '11:40', checkInEdited: true, doorScans: ['07:00'] }).arrivalMin, at('11:40')));
test('ตัวเลือกลาเช้าของคนมาถึง 14:00', () => assert.deepStrictEqual({ ...ctx.ends(at('14:00')) }, { floor: '13:30', ceil: '14:30' }));
test('หน้าเว็บกับหลังบ้านใช้กฎเดียวกันทุกตัวอักษร', () => {
  for (const name of ['leaveChangeMorningEnds', 'leaveChangeSeen', 'leaveChangeTimeError']) assert.strictEqual(web(name), server(name));
});
console.log(`leave-change-arrival: ${n} passed`);
