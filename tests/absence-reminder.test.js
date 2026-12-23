// อีเมลเตือนขาดงาน (เจ้าของสั่ง 2026-12-23) -- ส่วนที่ตัดสินใจได้โดยไม่ต้องมีเซิร์ฟเวอร์:
//  - ส่งให้เจ้าตัวเท่านั้น เฉพาะคนที่ยังมีชั่วโมงขางค้าง · ส่ง 08:30 ของวันทำงาน ไม่ส่งเสาร์-อาทิตย์/วันหยุด
//  - วันเว้นวัน (ข้ามหนึ่งวันทำงาน) วันละไม่เกิน 1 ฉบับ ไม่จำกัดจำนวนฉบับ
//  - เนื้ออีเมล 3 ภาษา บอกวันที่/ชั่วโมงที่ขาด และว่าต้องยื่นลาก่อน MD อนุมัติเงินเดือน (ไม่ใช่วันที่ 20)
// ไม่ส่งอีเมลจริงในเทสต์นี้ (ไม่มี transport)
'use strict';
const assert = require('assert');
const path = require('path');
const { absenceReminderDue, countWorkingDaysAfter, buildAbsenceReminderContent } =
  require(path.join(__dirname, '..', 'attendance-server', 'backend', 'absenceReminder.js'));

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}
// 2027-01-04 = จันทร์ · 01-09 เสาร์ · 01-10 อาทิตย์
const none = () => false;
const due = (over) => absenceReminderDue({ today: '2027-01-05', lastSent: undefined, hasOutstanding: true, isHoliday: none, ...over });

console.log('จังหวะการส่ง');
test('ยังไม่เคยส่ง มีชั่วโมงขาดค้าง วันทำงาน => ส่ง', () => assert.strictEqual(due({}), true));
test('ไม่มีชั่วโมงขาดค้าง => ไม่ส่ง', () => assert.strictEqual(due({ hasOutstanding: false }), false));
test('เสาร์/อาทิตย์ => ไม่ส่ง', () => {
  assert.strictEqual(due({ today: '2027-01-09' }), false);
  assert.strictEqual(due({ today: '2027-01-10' }), false);
});
test('วันหยุดนักขัตฤกษ์ => ไม่ส่ง', () => assert.strictEqual(due({ isHoliday: d => d === '2027-01-05' }), false));
test('ส่งไปแล้ววันนี้ => ไม่ส่งซ้ำ (วันละไม่เกิน 1 ฉบับ)', () => assert.strictEqual(due({ lastSent: '2027-01-05' }), false));
test('ส่งเมื่อวานทำการ => เว้น 1 วัน ไม่ส่ง', () => assert.strictEqual(due({ today: '2027-01-05', lastSent: '2027-01-04' }), false));
test('ส่งเมื่อสองวันทำการก่อน => ส่งได้ (วันเว้นวัน)', () => assert.strictEqual(due({ today: '2027-01-06', lastSent: '2027-01-04' }), true));
test('นับเฉพาะวันทำงาน: ส่งวันศุกร์ => วันจันทร์ยังไม่ครบ ส่งวันอังคาร', () => {
  assert.strictEqual(due({ today: '2027-01-11', lastSent: '2027-01-08' }), false);   // ศ. -> จ.
  assert.strictEqual(due({ today: '2027-01-12', lastSent: '2027-01-08' }), true);    // ศ. -> อ.
});
test('วันหยุดนักขัตฤกษ์คั่นกลางไม่นับเป็นวันทำงาน', () => {
  const hol = d => d === '2027-01-05';
  assert.strictEqual(due({ today: '2027-01-06', lastSent: '2027-01-04', isHoliday: hol }), false);  // นับได้แค่ 1
  assert.strictEqual(due({ today: '2027-01-07', lastSent: '2027-01-04', isHoliday: hol }), true);
});
test('ไม่จำกัดจำนวนฉบับ: ส่งต่อเนื่องทุกสองวันทำการได้เรื่อยๆ', () => {
  let last = '2027-01-04'; let sent = 0;
  for (const d of ['2027-01-06', '2027-01-08', '2027-01-12', '2027-01-14', '2027-01-18']) {
    if (due({ today: d, lastSent: last })) { sent++; last = d; }
  }
  assert.strictEqual(sent, 5);
});
test('countWorkingDaysAfter นับช่วง (จาก, ถึง] และไม่พังเมื่อกลับด้าน', () => {
  assert.strictEqual(countWorkingDaysAfter('2027-01-04', '2027-01-06', none), 2);
  assert.strictEqual(countWorkingDaysAfter('2027-01-08', '2027-01-12', none), 2);
  assert.strictEqual(countWorkingDaysAfter('2027-01-06', '2027-01-04', none), 0);
});

console.log('เนื้ออีเมล');
const PERIODS = [{ label: 'x', days: [{ date: '2027-01-04', minutes: 480 }, { date: '2027-01-05', minutes: 360 }], deduction: 1750 }];
const fmt = d => `D${d}`;
for (const lang of ['th', 'en', 'ja']) {
  test(`${lang}: มีทุกวันที่ขาด ชั่วโมง และยอดโดยประมาณ`, () => {
    const c = buildAbsenceReminderContent(lang, 'สมชาย <b>x</b>', PERIODS, fmt);
    for (const s of ['D2027-01-04', 'D2027-01-05', '8', '6', '1,750.00']) assert.ok(c.bodyHtml.includes(s), `${lang} ขาด ${s}`);
    assert.ok(c.subject && c.title);
  });
  test(`${lang}: ไม่ใส่วันที่ 20 ม.ค. ตายตัว และไม่ปล่อย HTML จากชื่อ`, () => {
    const c = buildAbsenceReminderContent(lang, 'สมชาย <b>x</b>', PERIODS, fmt);
    assert.ok(!/20 ม\.ค\.|20 January|1月20日/.test(c.bodyHtml));
    assert.ok(!c.bodyHtml.includes('<b>x</b>'));
  });
}
test('th: บอกว่าให้ยื่นลาก่อน MD อนุมัติเงินเดือน และเมื่อไม่มีวันลาพักร้อนคือถูกหักเงิน', () => {
  const c = buildAbsenceReminderContent('th', 'ก', PERIODS, fmt);
  assert.ok(/MD/.test(c.bodyHtml) && /อนุมัติ/.test(c.bodyHtml) && /หัก/.test(c.bodyHtml));
});
test('ภาษาที่ไม่รู้จักถอยไปเป็นไทย ไม่พัง', () => {
  assert.ok(buildAbsenceReminderContent('xx', 'ก', PERIODS, fmt).bodyHtml.length > 50);
});

console.log('การต่อสายใน server.js (ตรวจข้อความ -- พิสูจน์แค่ว่าสายต่ออยู่)');
const SERVER_SRC = require('fs').readFileSync(path.join(__dirname, '..', 'attendance-server', 'backend', 'server.js'), 'utf8');
test("cron ตั้ง 08:30 จันทร์-ศุกร์ เวลาไทย และ 'ไม่' รันตอนสตาร์ตเซิร์ฟเวอร์", () => {
  assert.ok(SERVER_SRC.includes("cron.schedule('30 8 * * 1-5'"));
  assert.ok(!/setTimeout\(\s*runAbsenceReminders/.test(SERVER_SRC), 'ห้ามรันตอนสตาร์ต');
  const i = SERVER_SRC.indexOf("cron.schedule('30 8 * * 1-5'");
  assert.ok(SERVER_SRC.slice(i, i + 400).includes("timezone: 'Asia/Bangkok'"));
});
test('บันทึกวันที่ส่งก่อนส่งจริง และข้ามผู้ใช้ MD/observer/บัญชีระบบ/ไม่มีอีเมล', () => {
  const i = SERVER_SRC.indexOf('async function runAbsenceReminders');
  const body = SERVER_SRC.slice(i, SERVER_SRC.indexOf('// Manual button (Settings -> Year-End', i));
  assert.ok(body.indexOf("writeJSON('settings.json'") > 0 && body.indexOf("writeJSON('settings.json'") < body.indexOf('transport.sendMail'));
  for (const s of ["user.role === 'md'", 'user.isObserver === true', 'isSystemAccountUser(user)', '!user.email']) assert.ok(body.includes(s), s);
  assert.ok(!/emailNotifyOnResult/.test(body), 'เจ้าของให้ส่งทุกคนที่มีอีเมล ไม่ดูค่านี้');
  assert.ok(!/\bcc\s*:/.test(body), 'ส่งเจ้าตัวคนเดียว ห้าม cc');
});

test('Opus หลัง deploy: รายการเตือนล่าสุด (รหัสพนักงาน->วันที่) ถูกซ่อนจากพนักงานทั่วไป', () => {
  const i = SERVER_SRC.indexOf('delete out.cfExpiryRemindersSent;');
  assert.ok(i > 0 && SERVER_SRC.slice(i, i + 200).includes('delete out.absenceReminderLastSent;'));
});
test('Opus หลัง deploy: เขียน settings.json จากสำเนาที่อ่านใหม่หลัง await และข้ามวันที่ทุกคนขาดพร้อมกัน', () => {
  const i = SERVER_SRC.indexOf('async function runAbsenceReminders');
  const body = SERVER_SRC.slice(i, SERVER_SRC.indexOf('// Manual button (Settings -> Year-End', i));
  assert.ok(body.includes('setImmediate'), 'ต้องคืนคิวให้ event loop');
  assert.ok(body.indexOf("const fresh = readJSON('settings.json'") > body.indexOf('setImmediate'));
  assert.ok(!/writeJSON\('settings.json', settings\)/.test(body), 'ห้ามเขียนทับจากสำเนาเก่า');
  assert.ok(body.includes('outageDates'));
});
test('Opus หลัง deploy: ตั้ง effectiveFromPeriod ว่าง/วันที่ปลอมไม่ได้', () => {
  const i = SERVER_SRC.indexOf('if (A.absenceDeductPolicy) {');
  const blk = SERVER_SRC.slice(i, i + 1400);
  assert.ok(blk.includes('must be a real date as YYYYMMDD') && !blk.includes("=== ''"));
});

console.log(`\n${passed} passed`);
