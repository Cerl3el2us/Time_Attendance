// ตัวกวาด "ล้างไฟล์แนบเก่า" ต้องเห็นไฟล์เดิมที่ถูกทับ (attachmentHistory) ด้วย
// เจ้าของสั่ง 2026-12-11: ใช้เกณฑ์วันตัดเดิม และยังผ่านการอนุมัติของ MD เหมือนเดิม
// รันฟังก์ชันจริงจากซอร์สใน vm ไม่ใช่จับข้อความ
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const APP_SRC = read('attendance/js/app.js');
const SERVER_SRC = read('attendance-server/backend/server.js');

function load(src, name) {
  const m = new RegExp(`^function ${name}\\([\\s\\S]*?^}`, 'm').exec(src);
  assert.ok(m, `function ${name} not found`);
  const ctx = { path };
  vm.createContext(ctx);
  vm.runInContext(m[0], ctx);
  return ctx[name];
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { process.exitCode = 1; console.log('  FAIL', name, '\n      ', e.message); }
}

const hist = (f, extra) => ({ attachment: f, attachmentName: f, replacedAt: '2026-02-01T00:00:00Z', ...extra });
const LEAVES = () => [
  { id: 1, type: 'sick', dateFrom: '2026-01-10', attachment: 'new1.jpg', attachmentHistory: [hist('old1.jpg')] },
  { id: 2, type: 'sick', dateFrom: '2026-06-10', attachment: 'new2.jpg', attachmentHistory: [hist('old2.jpg')] },
  { id: 3, type: 'ot', dateFrom: '2026-01-11', attachmentHistory: [hist('gone.jpg', { deletedAt: 'x' })] },
  { id: 4, type: 'ot', dateFrom: '2026-01-12', attachmentHistory: [hist('shared.jpg')] },
  { id: 5, type: 'ot', dateFrom: '2026-07-01', attachment: 'shared.jpg' },
];
const plan = record => [...load(SERVER_SRC, 'planAttachmentClear')(LEAVES(), record)].sort();
const rec = (ids, hf) => ({ dateFrom: '2026-03-01', targetIds: ids, targetHistoryFiles: hf });

test('2026-12-25: ไฟล์ถูกเปลี่ยนหลังยื่นคำขอลบ ต้องไม่ลบไฟล์ใหม่ที่ไม่มีใครเลือก', () => {
  const r = { ...rec([1], undefined), targetSnapshot: [{ leaveId: 1, file: 'picked-before.jpg', replaced: false }] };
  assert.deepStrictEqual(plan(r), []);
  r.targetSnapshot[0].file = 'new1.jpg';
  assert.deepStrictEqual(plan(r), ['new1.jpg']);
});
test('2026-12-25: ไฟล์ปัจจุบันที่ใบอื่นใช้ร่วมอยู่ (OT คนขับหลายแถว) ลบได้เมื่อเลือกครบทุกใบเท่านั้น', () => {
  const fn = load(SERVER_SRC, 'planAttachmentClear');
  const leaves = [
    { id: 7, type: 'ot', dateFrom: '2026-01-20', attachment: 'trip.jpg' },
    { id: 8, type: 'ot', dateFrom: '2026-01-20', attachment: 'trip.jpg' },
  ];
  assert.deepStrictEqual([...fn(leaves, rec([7]))], []);
  assert.deepStrictEqual([...fn(leaves, rec([7, 8]))], ['trip.jpg']);
  leaves[1].dateFrom = '2026-07-01';
  assert.deepStrictEqual([...fn(leaves, rec([7, 8]))], []);
});
test('2026-12-25: ข้อความ WebSocket หลังลบต้องไม่มีชื่อไฟล์ (ทุกคนที่ต่ออยู่ได้รับ)', () => {
  const m = /broadcast\(\{ type: 'LEAVES_ATTACHMENTS_CLEARED'[^}]*\}\)/.exec(SERVER_SRC);
  assert.ok(m && !/clearedHistoryFiles/.test(m[0]), m && m[0]);
});
test('2026-12-25 รอบสอง: คำขอที่มีรายชื่อไฟล์ ลบได้เฉพาะไฟล์ที่อยู่ในรายชื่อนั้น (ปัจจุบันและประวัติ)', () => {
  const snap = [{ leaveId: 1, file: 'new1.jpg', replaced: false }];
  const fn = load(SERVER_SRC, 'planAttachmentClear');
  assert.deepStrictEqual([...fn(LEAVES(), { ...rec([1, 4], ['old1.jpg']), targetSnapshot: snap })], ['new1.jpg']);
  assert.deepStrictEqual([...fn(LEAVES(), { ...rec([1], undefined), targetSnapshot: [{ leaveId: 2, file: 'x.jpg' }] })], []);
});
test('2026-12-25 รอบสอง: ไฟล์ปัจจุบันที่ยังอยู่ในประวัติของใบที่ไม่ได้เลือก ไม่ลบ', () => {
  const fn = load(SERVER_SRC, 'planAttachmentClear');
  const leaves = [{ id: 1, type: 'ot', dateFrom: '2026-01-01', attachment: 'a.jpg' },
    { id: 2, type: 'ot', dateFrom: '2026-01-02', attachmentHistory: [hist('a.jpg')] }];
  assert.deepStrictEqual([...fn(leaves, rec([1]))], []);
});
test('2026-12-25 รอบสาม: รายชื่อมีแต่ไฟล์ประวัติ ต้องไม่ลบไฟล์ปัจจุบันของใบที่แอบใส่ใน targetIds', () => {
  const r = { ...rec([1], ['old1.jpg']), targetSnapshot: [{ leaveId: 1, file: 'old1.jpg', replaced: true }] };
  assert.deepStrictEqual(plan(r), ['old1.jpg']);
});
test('หน้าเว็บ: รายการมีทั้งไฟล์ปัจจุบันและไฟล์เดิมที่เก่ากว่าวันตัด ไม่รวมที่ลบไปแล้ว', () => {
  const got = load(APP_SRC, 'clearableAttachments')(LEAVES(), '2026-03-01')
    .map(c => `${c.leave.id}:${c.file}:${c.replaced}`).sort();
  assert.deepStrictEqual(Array.from(got),
    ['1:new1.jpg:false', '1:old1.jpg:true', '4:shared.jpg:true']);
});
test('เลือกเฉพาะไฟล์เดิม ต้องไม่ลบไฟล์ปัจจุบันของใบเดียวกัน', () => {
  assert.deepStrictEqual(plan(rec([], ['old1.jpg'])), ['old1.jpg']);
});
test('เลือกเฉพาะใบ (คำขอแบบเดิม) ลบแค่ไฟล์ปัจจุบัน', () => {
  assert.deepStrictEqual(plan(rec([1], undefined)), ['new1.jpg']);
});
test('ไฟล์เดิมของใบที่ใหม่กว่าวันตัด ลบไม่ได้', () => {
  assert.deepStrictEqual(plan(rec([], ['old2.jpg'])), []);
});
test('ชื่อที่ไม่อยู่ในประวัติของใบใดเลย ลบไม่ได้', () => {
  assert.deepStrictEqual(plan(rec([], ['new2.jpg', '../users.json', 'nothing.jpg'])), []);
});
test('ไฟล์ที่ยังเป็นไฟล์ปัจจุบันของใบอื่น ลบไม่ได้', () => {
  assert.deepStrictEqual(plan(rec([], ['shared.jpg'])), []);
});
test('เซิร์ฟเวอร์รับฟิลด์ targetHistoryFiles และจำกัดขนาด', () => {
  assert.ok(/'clear-attachments': \[[^\]]*'targetHistoryFiles'/.test(SERVER_SRC), 'ไม่อยู่ใน whitelist');
  assert.ok(/body\.targetHistoryFiles\.length > TARGET_MAX/.test(SERVER_SRC), 'ไม่มีเพดาน');
});

console.log(`\nattachment-history-sweep: ${passed} passed`);
