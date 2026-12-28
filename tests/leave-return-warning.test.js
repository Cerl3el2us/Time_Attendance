// คำเตือนตอนคีย์ใบลารายชั่วโมงที่ "ต้องกลับมาทำงาน" (เจ้าของสั่ง 2026-12-23) · รันฟังก์ชันตัวจริงจาก app.js กับ DOM ปลอม
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const APP_SRC = fs.readFileSync(path.join(__dirname, '..', 'attendance/js/app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'attendance/index.html'), 'utf8');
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
const constLine = n => new RegExp(`^const ${n}\\s*= [^;]+;`, 'm').exec(APP_SRC)[0];

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}

function run({ start, end, date = '2027-01-12', type = 'sick', mode = 'hours', lang = 'th', policy = { enabled: true, effectiveFromPeriod: '20261221' } }) {
  const els = {
    'leave-return-warning': { style: {}, textContent: 'old' },
    'leave-form-start': { value: start }, 'leave-form-end': { value: end },
    'leave-form-date': { value: date }, 'leave-form-type': { value: type },
  };
  const ctx = {
    document: { getElementById: id => els[id] || null, documentElement: { getAttribute: () => 'light' } },
    _leaveMode: mode, currentLang: lang,
    L: (en, th) => (ctx.currentLang === 'th' ? th : en),
    isPublicHoliday: d => d === '2027-01-01', isCompanyTripDay: d => d === '2027-01-15',
    APP_SETTINGS: { workSchedule: { standardStartHour: 8, standardStartMinute: 30 }, absenceDeductPolicy: policy },
  };
  vm.createContext(ctx);
  vm.runInContext([constLine('STD_END_MIN'), constLine('HALFDAY_TOL_MIN'), constLine('LUNCH_START_MIN'), constLine('LUNCH_END_MIN'), constLine('SCAN_STRICT_FROM'),
    extractFunction(APP_SRC, 'returnFromMin'),
    extractFunction(APP_SRC, 'absenceRulesOn'), extractFunction(APP_SRC, 'updateLeaveReturnWarning'),
    'this.go = updateLeaveReturnWarning;'].join('\n'), ctx);
  ctx.go();
  const w = els['leave-return-warning'];
  return { shown: w.style.display === '', text: w.textContent };
}

console.log('คำเตือนตอนคีย์ใบลารายชั่วโมง');
test('ลาป่วยเช้า 08:30-09:30 => เตือนว่าต้องกลับมาสแกนหลัง 09:30 · ถ้าไม่สแกนนับลาเต็มวัน', () => {
  const r = run({ start: '08:30', end: '09:30' });
  assert.ok(r.shown && r.text.includes('09:30') && r.text.includes('ลาเต็มวัน') && r.text.includes('สาย'), r.text);
});
test('ลาพักร้อนเช้า 08:30-09:30 => เตือนว่าไม่สแกนจะขาดและถูกหักเงิน ต้องยื่นลาเพิ่ม', () => {
  const r = run({ start: '08:30', end: '09:30', type: 'annual' });
  assert.ok(r.shown && r.text.includes('หักเงินเดือน') && r.text.includes('ยื่นลาเพิ่ม') && !r.text.includes('ลาเต็มวัน'), r.text);
  assert.ok(r.text.includes('09:00'), r.text); // 2026-12-28: ต้องสแกนตั้งแต่ 30 นาทีก่อนลาจบ
});
test('ลากิจนับเหมือนลาป่วย (ครอบอัตโนมัติ)', () => {
  assert.ok(run({ start: '08:30', end: '13:30', type: 'business' }).text.includes('ลาเต็มวัน'));
});
test('ลาบ่ายกลางวัน 13:30-15:30 => เตือนให้สแกนหลังลาจบ และต้องมีสแกนเช้า', () => {
  const r = run({ start: '13:30', end: '15:30' });
  assert.ok(r.shown && r.text.includes('15:30') && r.text.includes('ตอนเช้า'), r.text);
});
test('ลาบ่ายจนเลิกงาน 13:30-17:30 => ไม่ต้องกลับมา ไม่เตือน', () => {
  assert.strictEqual(run({ start: '13:30', end: '17:30' }).shown, false);
});
test('ก่อนวันที่กติกามีผล / ปิดค่าตั้ง / โหมดลาเป็นวัน / ยังไม่เลือกเวลา => ไม่เตือน', () => {
  assert.strictEqual(run({ start: '08:30', end: '09:30', date: '2026-12-10' }).shown, false);
  assert.strictEqual(run({ start: '08:30', end: '09:30', policy: { enabled: false } }).shown, false);
  assert.strictEqual(run({ start: '08:30', end: '09:30', mode: 'days' }).shown, false);
  assert.strictEqual(run({ start: '', end: '' }).shown, false);
});
test('เสาร์-อาทิตย์ / นักขัตฤกษ์ / ทริปบริษัท ไม่มีการนับขาด => ไม่เตือน', () => {
  for (const date of ['2027-01-16', '2027-01-17', '2027-01-01', '2027-01-15']) {
    assert.strictEqual(run({ start: '08:30', end: '09:30', date }).shown, false, date);
  }
});
test('ข้อความต้องตรงกับกฎสายจริง: พักเที่ยงไม่นับ (lateAfterLeaveMin)', () => {
  assert.ok(run({ start: '08:30', end: '09:30' }).text.includes('พักเที่ยง 12:00-13:00 ไม่นับ'));
  assert.ok(/not counted/.test(run({ start: '08:30', end: '09:30', lang: 'en' }).text));
  assert.ok(run({ start: '08:30', end: '09:30', lang: 'ja' }).text.includes('昼休みは含みません'));
});
test('สามภาษา: EN/JA มีข้อความและเวลาจบ ไม่ใช่ภาษาไทย', () => {
  const en = run({ start: '08:30', end: '09:30', lang: 'en' }).text, ja = run({ start: '08:30', end: '09:30', lang: 'ja' }).text;
  assert.ok(en.includes('09:30') && /scan/.test(en) && !/[ก-๙]/.test(en), en);
  assert.ok(ja.includes('09:30') && /打刻/.test(ja) && !/[ก-๙]/.test(ja), ja);
});
test('มีกล่อง #leave-return-warning ใน index.html และ calcLeaveHours/setLeaveType เรียกฟังก์ชันนี้', () => {
  assert.ok(HTML.includes('id="leave-return-warning"'));
  assert.ok(extractFunction(APP_SRC, 'calcLeaveHours').includes('updateLeaveReturnWarning()'));
  assert.ok(extractFunction(APP_SRC, 'setLeaveType').includes('updateLeaveReturnWarning()'));
});

console.log(`\n${passed} passed`);
