// หน้าต่างรายละเอียดรายคนของหน้ารายงาน (เจ้าของ 2026-12-23): "รถส่วนตัว" ต้องแสดงเป็น "จำนวนครั้ง" เหมือน Early/Late Night
// ไม่ใช่ยอดเงิน ฿ (หน้ารายงานจะเปิดให้พนักงานทุกคนเห็น ยอดเงินของเพื่อนร่วมงานห้ามโผล่) · รันฟังก์ชันตัวจริงจาก app.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const APP_SRC = fs.readFileSync(path.join(__dirname, '..', 'attendance/js/app.js'), 'utf8');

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
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}

// paid = รายการจ่ายของสลิป (computePayroll.allowanceDays) · รถส่วนตัวมี amount จริง ต้องไม่หลุดไปที่หน้าจอ
function render(paid) {
  const ctx = {
    APP_SETTINGS: { workSchedule: {} }, currentLang: 'th',
    L: (en, th) => th, t: k => k, fmtDate: d => d.toISOString().slice(0, 10), escapeHtml: s => String(s),
    reportOtVisible: () => false, reportOtRecords: () => [], otRecordTotalHours: () => 0, reportOtRateLabel: () => '',
    lateArrivalTime: () => null, dayLateMinutes: () => 0,
  };
  vm.createContext(ctx);
  vm.runInContext(`${extractFunction(APP_SRC, 'buildReportDetailTables')}\nthis.go = buildReportDetailTables;`, ctx);
  return ctx.go({ role: 'user' }, [], '2026-12-21', '2027-01-20', paid);
}

console.log('รายงานรายคน: รถส่วนตัวเป็นจำนวนครั้ง');
const paid = [
  { kind: 'personalcar', date: '2026-12-02', amount: 1000, points: 1, reason: 'SIK' },
  { kind: 'personalcar', date: '2026-12-09', amount: 1000, points: 1, reason: 'ABC' },
];
test('ไม่มีสัญลักษณ์ ฿ และไม่มียอดเงินในส่วนรถส่วนตัว', () => {
  const html = render(paid);
  assert.ok(html.includes('รถส่วนตัว'), 'ต้องมีหัวข้อรถส่วนตัว');
  assert.ok(!html.includes('฿'), 'ห้ามมี ฿');
  assert.ok(!/1,?000/.test(html), 'ห้ามมียอด 1,000');
});
test('ส่วนหัวเป็น "จำนวนครั้ง" ไม่ใช่ "ยอด" และแถวละ 1 ครั้ง · รวม 2 ครั้ง', () => {
  const html = render(paid);
  assert.ok(html.includes('จำนวนครั้ง'), 'ต้องมีคอลัมน์จำนวนครั้ง');
  assert.ok(!/>ยอด</.test(html), 'ห้ามมีคอลัมน์ยอด');
  assert.strictEqual((html.match(/1 ครั้ง/g) || []).length, 2, 'สองแถว แถวละ 1 ครั้ง');
  assert.ok(/รวม<\/td><td[^>]*>2 ครั้ง/.test(html), 'แถวรวมต้องเป็น 2 ครั้ง');
});
test('วันที่ยังแสดงครบทั้งสองวัน', () => {
  const html = render(paid);
  assert.ok(html.includes('2026-12-02') && html.includes('2026-12-09'));
});
// เจ้าของ 2026-12-23 (ข้อความที่สอง): "ใช้รถส่วนตัวไปไหน เหตุผล" ต้องยังเห็นในหน้าสรุป · ตอนเปลี่ยนเป็นนับครั้งผมทำคอลัมน์นี้หายไปเอง
test('แต่ละแถวยังมีเหตุผล/ไปไหน (คอลัมน์ "เหตุผล") ครบ และเป็นข้อความที่ escape แล้ว', () => {
  const html = render(paid);
  assert.ok(html.includes('เหตุผล'), 'ต้องมีหัวคอลัมน์เหตุผล');
  assert.ok(html.includes('SIK') && html.includes('ABC'), 'ต้องมีเหตุผลของทั้งสองวัน');
  const noReason = render([{ kind: 'personalcar', date: '2026-12-02', amount: 1000, points: 1 }]);
  assert.ok(noReason.includes('—'), 'ไม่มีเหตุผล (เช่นของเพื่อนร่วมงานที่ถูกซ่อน) ⇒ ขีด —');
  assert.ok(!noReason.includes('฿'), 'ยังห้ามมี ฿');
});
console.log(`\n${passed} passed`);
