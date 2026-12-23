// เจ้าของ 2026-12-23: หน้ารายงาน / สรุปวันลา / สรุป Upcountry เปิดให้พนักงานทุกคนเห็นข้อมูลของทุกคน "แค่ไม่เห็นจำนวนเงิน"
// ฝั่งเซิร์ฟเวอร์จึงต้องส่งให้พนักงานทั่วไป: ใบลา/คำขอของเพื่อนร่วมงานที่มีฟิลด์ไม่ใช่เงินครบพอให้หน้าเหล่านั้นคำนวณได้
// + การรีวิว/แก้เวลาของ MD/บัญชี (มีผลต่อจำนวน Early/Late Night) -- แต่ห้ามมี เหตุผล · ไฟล์แนบ · ฟิลด์เงิน · ข้อความส่วนตัว
// รันฟังก์ชันตัวจริงจาก server.js (ยามอยู่ที่ allow-list ไม่ใช่ deny-list: ฟิลด์ใหม่ในอนาคตจึงปิดไว้ก่อนเสมอ)
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'attendance-server/backend/server.js'), 'utf8');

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
function extractConst(src, name) {
  // statement ending on its own line first (PUBLIC_LEAVE_FIELDS), else a block closed by a line starting with "}"
  const one = new RegExp(`^const ${name}\\s*=[^\\n]*;[ \\t]*$`, 'm').exec(src);
  if (one) return one[0];
  const block = new RegExp(`^const ${name}\\s*=[\\s\\S]*?^\\};?`, 'm').exec(src);
  if (!block) throw new Error(`const ${name} not found`);
  return block[0];
}
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}

const ctx = {};
vm.createContext(ctx);
vm.runInContext([
  extractConst(SERVER_SRC, 'PUBLIC_LEAVE_FIELDS'),
  extractConst(SERVER_SRC, 'PUBLIC_LEAVE_TYPE_FIELDS'),
  extractFunction(SERVER_SRC, 'toPublicLeaveProjection'),
  extractFunction(SERVER_SRC, 'toPublicCheckinEdit'),
  extractFunction(SERVER_SRC, 'toPublicCheckoutReview'),
  extractFunction(SERVER_SRC, 'toPublicMorningReview'),
  extractFunction(SERVER_SRC, 'scopeKeyedStoreForViewer'),
  'this.leaf = toPublicLeaveProjection; this.edit = toPublicCheckinEdit; this.outR = toPublicCheckoutReview; this.morR = toPublicMorningReview; this.scope = scopeKeyedStoreForViewer;',
].join('\n'), ctx);

// คำที่ห้ามโผล่ในใบของเพื่อนร่วมงานไม่ว่าชนิดไหน
const FORBIDDEN = ['reason', 'note', 'attachment', 'attachmentName', 'personalCarRate', 'longDistanceAllowance',
  'rejectReason', 'approvedAt', 'approvalRoute', 'targetSnapshot', 'excusedReason'];
function rec(type, extra) {
  return { id: 1, userId: 7, type, status: 'approved', dateFrom: '2026-12-02', dateTo: '2026-12-02', days: 1,
    reason: 'ป่วยเป็นไข้หวัด', note: 'โน้ตลับ', attachment: 'x.pdf', attachmentName: 'ใบรับรองแพทย์.pdf',
    personalCarRate: 1000, longDistanceAllowance: 2500, approver: 'MD', approvedAt: '2026-12-03', approvalRoute: ['md'], ...extra };
}

console.log('ใบลา/คำขอของเพื่อนร่วมงาน: allow-list แยกตามประเภท');
test('ทุกประเภท: ไม่มีเหตุผล/ไฟล์แนบ/ฟิลด์เงิน/ผู้อนุมัติ หลุดออกไป', () => {
  ['annual', 'sick', 'business', 'upcountry', 'ot', 'holiday-work', 'late-out', 'early-morning', 'long-distance',
    'personal-car', 'time-correction', 'abroad', 'excused', 'clear-attachments'].forEach(t => {
    const out = ctx.leaf(rec(t, { locations: [{ name: 'A', time: '09:00' }], otHours: 2, lateOutTime: '20:00', earlyMorningTier: 2, distanceKm: 40 }));
    // 2026-12-23 (owner): personal-car's reason ("where did you go") is the one reason colleagues may see
    FORBIDDEN.filter(f => !(t === 'personal-car' && f === 'reason')).forEach(f => assert.ok(!(f in out), `${t}: ${f} หลุด`));
  });
});
test('รถส่วนตัว: เพื่อนร่วมงานเห็นเหตุผล (ไปไหนมา) · ชนิดอื่นยังไม่เห็น · ยังไม่มีอัตราเงิน', () => {
  const pc = ctx.leaf(rec('personal-car', { reason: 'ไปหาลูกค้า SIK ระยอง' }));
  assert.strictEqual(pc.reason, 'ไปหาลูกค้า SIK ระยอง');
  assert.ok(!('personalCarRate' in pc) && !('note' in pc) && !('attachment' in pc));
  ['annual', 'sick', 'upcountry', 'late-out', 'long-distance', 'abroad'].forEach(t =>
    assert.ok(!('reason' in ctx.leaf(rec(t))), `${t}: เหตุผลต้องยังซ่อน`));
});
test('ฟิลด์พื้นฐานยังมีครบ รวม timePart ของใบลาเก่าที่ไม่มี days', () => {
  const out = ctx.leaf(rec('sick', { timePart: '2 ชม.', hourlyStart: '08:30', hourlyEnd: '10:30' }));
  ['id', 'userId', 'type', 'status', 'dateFrom', 'dateTo', 'days', 'hourlyStart', 'hourlyEnd', 'timePart'].forEach(f => assert.ok(f in out, f));
});
test('Upcountry: เห็นสถานที่ (locations) เพราะหน้าสรุป Upcountry ต้องใช้', () => {
  assert.deepStrictEqual(ctx.leaf(rec('upcountry', { locations: [{ name: 'ลูกค้า A', time: '09:00' }] })).locations, [{ name: 'ลูกค้า A', time: '09:00' }]);
});
test('OT: เห็นชั่วโมง/ตัวคูณ แต่ไม่เห็นเงิน', () => {
  const out = ctx.leaf(rec('ot', { otHours: 3, otMultiplier: 1.5, otEndTime: '20:30', isDriverOT: false, otHours20: 0, otHours30: 1 }));
  assert.strictEqual(out.otHours, 3); assert.strictEqual(out.otMultiplier, 1.5); assert.strictEqual(out.otEndTime, '20:30');
});
test('ทำงานวันหยุด: เห็นเวลาเริ่ม-เลิก และสถานที่', () => {
  const out = ctx.leaf(rec('holiday-work', { workStartTime: '08:30', workEndTime: '17:30', locations: [{ name: 'B' }], compensationMode: 'ot' }));
  assert.strictEqual(out.workStartTime, '08:30'); assert.strictEqual(out.workEndTime, '17:30'); assert.ok(out.locations);
});
test('Late-out / Early-morning / แก้เวลา: เห็นเวลาและขั้น', () => {
  assert.strictEqual(ctx.leaf(rec('late-out', { lateOutTime: '21:00' })).lateOutTime, '21:00');
  assert.strictEqual(ctx.leaf(rec('early-morning', { earlyMorningTier: 2 })).earlyMorningTier, 2);
  const tc = ctx.leaf(rec('time-correction', { correctionField: 'checkIn', originalTime: '09:00', correctedTime: '08:30' }));
  assert.strictEqual(tc.correctedTime, '08:30');
});
test('ฟิลด์ของประเภทอื่นไม่ไหลข้ามประเภท (ลาป่วยที่มี locations ปนมา ต้องไม่ออก)', () => {
  assert.ok(!('locations' in ctx.leaf(rec('sick', { locations: [{ name: 'x' }] }))));
  assert.ok(!('otHours' in ctx.leaf(rec('annual', { otHours: 9 }))));
});
test('Long Distance / รถส่วนตัว: ไม่มียอดเบี้ยเลี้ยง/อัตรา', () => {
  const ld = ctx.leaf(rec('long-distance', { distanceKm: 120, mileageStart: 1000, mileageEnd: 1120 }));
  assert.ok(!('longDistanceAllowance' in ld));
  assert.ok(!('personalCarRate' in ctx.leaf(rec('personal-car'))));
});

// Opus review 2026-12-23: หน้ารายงานนับ Long Distance จาก longDistanceAllowance>0 ซึ่งเป็นเงินที่ถูกตัด
// ⇒ พนักงานเห็น "—" ของคนขับ · ส่งเป็นธง จริง/เท็จ (ไม่ใช่ตัวเงิน) แทน
test('Long Distance: ส่งธง longDistancePaid (จริงเมื่อมีเบี้ยเลี้ยง) โดยไม่ส่งยอดเงิน', () => {
  const paid = ctx.leaf(rec('long-distance', { distanceKm: 120 }));
  assert.strictEqual(paid.longDistancePaid, true);
  assert.ok(!('longDistanceAllowance' in paid));
  assert.strictEqual(ctx.leaf(rec('long-distance', { longDistanceAllowance: 0 })).longDistancePaid, false);
  assert.ok(!('longDistancePaid' in ctx.leaf(rec('sick'))), 'ธงนี้มีเฉพาะใบ long-distance');
});
test('ธงสิทธิ์รถส่วนตัวรายคน (personalCarEligible) อยู่ในฟิลด์สาธารณะของพนักงาน', () => {
  assert.ok(/const PUBLIC_USER_FIELDS = \[[^\]]*'personalCarEligible'/.test(SERVER_SRC));
});

console.log('\nการรีวิว/แก้เวลาของ MD/บัญชี: ส่งให้ทุกคนแต่ตัดข้อความส่วนตัว');
test('แก้เวลาเข้า: เหลือแค่เวลา (ไม่มีเหตุผล/ประวัติ/ชื่อผู้แก้)', () => {
  const out = ctx.edit({ checkIn: '08:30', rawCheckIn: '09:10', reason: 'ลืมสแกน', by: 'X', byId: 3, at: 't', history: [{ reason: 'a' }] });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(out)), { checkIn: '08:30', rawCheckIn: '09:10' });
});
test('รีวิวเช็กเอาต์: เหลือ decision + เวลา', () => {
  const out = ctx.outR({ decision: 'allow', checkOut: '20:00', rawCheckOut: '20:00', by: 'X', byId: 3, at: 't' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(out)), { decision: 'allow', checkOut: '20:00', rawCheckOut: '20:00' });
});
test('รีวิวเช้า: เหลือ decision + checkIn (ไม่มีเหตุผล/doorScans ซึ่งมีตำแหน่ง)', () => {
  const out = ctx.morR({ decision: 'deny', reason: 'r', checkIn: '06:30', doorScans: [{ gps: '1,2' }], by: 'X', byId: 3, at: 't' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(out)), { decision: 'deny', checkIn: '06:30' });
});
test('scope: full access ได้ครบ · คนทั่วไปได้ของตัวเองเต็ม + ของคนอื่นแบบย่อ', () => {
  const all = { '7_2026-12-02': { checkIn: '08:30', reason: 'ของ 7' }, '8_2026-12-02': { checkIn: '09:00', reason: 'ของ 8' } };
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.scope(all, { id: 1 }, true, ctx.edit))), all);
  const v = JSON.parse(JSON.stringify(ctx.scope(all, { id: 7 }, false, ctx.edit)));
  assert.strictEqual(v['7_2026-12-02'].reason, 'ของ 7');
  assert.deepStrictEqual(v['8_2026-12-02'], { checkIn: '09:00' });
});
console.log(`\n${passed} passed`);
