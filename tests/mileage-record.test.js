// เลขไมล์คนขับ (2026-12-13 เจ้าของสั่ง): บันทึกได้ทุกระยะ · วันที่ไม่มีเบี้ยไม่ต้องรออนุมัติ ·
// มีหน้าสรุปวันที่/เลขเริ่ม/เลขสิ้นสุด/ระยะทาง (ผู้บริหารเห็นทุกคน คนขับเห็นของตัวเอง)
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const APP = read('attendance/js/app.js');
const SERVER = read('attendance-server/backend/server.js');
const HTML = read('attendance/index.html');

function load(src, ...names) {
  const ctx = { currentLang: 'th', L: (en, th) => th, fmtDate: d => d.toISOString().slice(0, 10), t: k => k };
  vm.createContext(ctx);
  for (const name of names) {
    const m = new RegExp(`^function ${name}\\([\\s\\S]*?^}`, 'm').exec(src);
    assert.ok(m, `function ${name} not found`);
    vm.runInContext(m[0], ctx);
  }
  return ctx;
}
const plain = v => JSON.parse(JSON.stringify(v));

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { process.exitCode = 1; console.log('  FAIL', name, '\n      ', e.message); }
}

const S = { allowances: { longDistance: 150, longDistanceThresholdKm: 250 } };

test('หลังบ้าน: เบี้ยได้เมื่อ "เกิน" 250 กม. เท่านั้น และอัตรา 0 = ไม่มีเงิน', () => {
  const f = load(SERVER, 'longDistanceAllowanceFor').longDistanceAllowanceFor;
  assert.deepStrictEqual([f(100, S), f(250, S), f(251, S)], [0, 0, 150]);
  assert.strictEqual(f(900, { allowances: { longDistance: 0 } }), 0);
});

test('ใบที่ระบบบันทึกเอง = long-distance, อนุมัติแล้ว, ไม่มีผู้อนุมัติ, ไม่มีเงิน (สองฝั่งตรงกัน)', () => {
  const rec = { type: 'long-distance', status: 'approved', approver: null, longDistanceAllowance: 0 };
  const cases = [rec, { ...rec, longDistanceAllowance: 150 }, { ...rec, approver: 'บัญชี' },
    { ...rec, status: 'pending-accounting' }, { ...rec, type: 'upcountry' }];
  for (const src of [APP, SERVER]) {
    const f = load(src, 'isAutoRecordedMileage').isAutoRecordedMileage;
    assert.deepStrictEqual(cases.map(f), [true, false, false, false, false]);
  }
});

const USERS = [
  { id: 1, name: 'คนขับหนึ่ง', employeeNo: '7', role: 'driver' },
  { id: 2, name: '<b>คนขับสอง', employeeNo: '3', role: 'driver' },
];
const ld = (id, userId, dateFrom, s, e, status, pay) => ({ id, userId, type: 'long-distance', dateFrom,
  mileageStart: s, mileageEnd: e, distanceKm: e - s, longDistanceAllowance: pay, status: status || 'approved' });
const LEAVES = [
  ld(1, 1, '2026-11-20', 0, 10),
  ld(2, 1, '2026-11-25', 1400, 1700, 'pending-accounting', 150),
  ld(3, 1, '2026-11-21', 0, 100),
  ld(4, 1, '2026-12-01', 1700, 1750, 'cancelled'),
  ld(5, 2, '2026-12-20', 500, 560),
  { id: 6, userId: 1, type: 'upcountry', dateFrom: '2026-12-02', status: 'approved' },
];
const DEPS = ['isVoidLeaveStatus', 'isWithdrawnLeaveStatus', 'mileageSummaryGroups'];
const groups = only => load(APP, ...DEPS)
  .mileageSummaryGroups(LEAVES, USERS, '2026-11-21', '2026-12-20', only);

test('หน้าสรุป: เอาเฉพาะรอบนั้น เรียงวันที่ ใบยกเลิกแสดงแต่ไม่นับรวมระยะทางและเบี้ย', () => {
  const g = plain(groups(null));
  assert.deepStrictEqual(g.map(x => [x.user.id, x.rows.map(r => r.date), x.totalKm, x.totalPay]), [
    [2, ['2026-12-20'], 60, 0],
    [1, ['2026-11-21', '2026-11-25', '2026-12-01'], 400, 0],
  ]);
  assert.deepStrictEqual(g[1].rows[0], { date: '2026-11-21', start: 0, end: 100, km: 100, pay: 0, pending: false });
  assert.strictEqual(g[1].rows[1].pending, true);
});

test('คนขับเห็นเฉพาะของตัวเอง', () => {
  assert.deepStrictEqual(plain(groups(1)).map(x => x.user.id), [1]);
});

test('ชื่อถูก escape และแสดงเลขเริ่ม เลขสิ้นสุด ระยะทาง', () => {
  const ctx = load(APP, 'escapeHtml', ...DEPS, 'mileageSummaryHtml');
  const html = ctx.mileageSummaryHtml(ctx.mileageSummaryGroups(LEAVES, USERS, '2026-11-21', '2026-12-20', null), false);
  assert.ok(!html.includes('<b>คนขับ') && html.includes('&lt;b&gt;'));
  for (const v of ['1,400', '1,700', '300', '+฿150']) assert.ok(html.includes(v), v);
});

test('มีหน้าและเมนู และเมนูซ่อนตามสิทธิ์', () => {
  assert.ok(HTML.includes('id="page-mileage-summary"'));
  assert.ok(APP.includes('data-page="mileage-summary"'));
  const ctx = load(APP, 'canSeeMileageSummary');
  ctx.APP_SETTINGS = { allowanceEligibility: null };
  ctx.isAllowanceEligible = (e, role) => role === 'driver';
  assert.deepStrictEqual(['md', 'accounting', 'manager', 'superadmin', 'driver', 'user', 'marketing']
    .map(ctx.canSeeMileageSummary), [true, true, true, true, true, false, false]);
});

// 2026-12-13 (ตรวจบั๊ก): ตั้งแต่ใบสั้นเป็น approved ทันที ตัวนับ "กี่ครั้ง" นับวันที่ไม่มีเงินรวมไปด้วย
test('ตัวนับ Long Distance บนแดชบอร์ดและรายงาน นับเฉพาะใบที่มีเบี้ย (ตรงกับสลิป)', () => {
  const f = load(APP, 'isPaidLongDistance').isPaidLongDistance;
  assert.deepStrictEqual([{ longDistanceAllowance: 150 }, { longDistanceAllowance: 0 }, {}].map(f), [true, false, false]);
  const counting = APP.split('\n').filter(l => /const (ldLeaves|ldCount|longDistanceCount) = .*DATA_LEAVES/.test(l));
  assert.strictEqual(counting.length, 3);
  for (const line of counting) {
    const at = APP.indexOf(line);
    assert.ok(APP.slice(at, at + 320).includes('isPaidLongDistance(l)'), line.trim());
  }
});

test('ยอดเงินบนหัวการ์ดไม่รวมใบที่ยังรออนุมัติ แต่แถวยังแสดงยอดพร้อมป้าย', () => {
  const ctx = load(APP, ...DEPS);
  const g = ctx.mileageSummaryGroups([ld(1, 1, '2026-12-01', 0, 400, 'pending-accounting', 150),
    ld(2, 1, '2026-12-02', 400, 700, 'approved', 150)], USERS, '2026-11-21', '2026-12-20', null);
  assert.deepStrictEqual(plain([g[0].totalPay, g[0].rows.map(r => r.pay)]), [150, [150, 150]]);
});

// 2026-12-13 (เจ้าของสั่ง): ยกเลิกใบที่ไม่มีเบี้ยไม่ต้องแจ้ง แต่ต้องเก็บประวัติและดูย้อนหลังได้ในหน้าสรุป
test('ใบที่ยกเลิก/เพิกถอน ดูเลขเริ่ม เลขจบ ระยะทางได้ มีชื่อคนยกเลิก ขีดฆ่า · ใบถูกปฏิเสธไม่แสดง', () => {
  const ctx = load(APP, 'escapeHtml', ...DEPS, 'mileageSummaryHtml');
  const g = ctx.mileageSummaryGroups([
    { ...ld(1, 1, '2026-12-01', 1700, 1750, 'cancelled'), cancelledBy: '<i>คนยกเลิก', cancelledAt: '2026-12-02T03:00:00.000Z' },
    { ...ld(2, 1, '2026-12-03', 1800, 2200, 'revoked', 150), revokedBy: 'บัญชี', revokedAt: '2026-12-04T03:00:00.000Z' },
    ld(3, 1, '2026-12-05', 2200, 2210, 'rejected'),
  ], USERS, '2026-11-21', '2026-12-20', null);
  assert.deepStrictEqual(plain([g[0].days, g[0].totalKm, g[0].totalPay, g[0].rows.map(r => [r.voided, r.start, r.end, r.km, r.pending])]),
    [0, 0, 0, [['cancelled', 1700, 1750, 50, false], ['revoked', 1800, 2200, 400, false]]]);
  const html = ctx.mileageSummaryHtml(g, true);
  for (const v of ['1,700', '1,750', '1,800', '2,200', '2026-12-02', 'ยกเลิกแล้ว', 'เพิกถอนแล้ว', 'บัญชี', '&lt;i&gt;คนยกเลิก']) assert.ok(html.includes(v), v);
  assert.strictEqual((html.match(/class="mls-void"/g) || []).length, 2);
  assert.ok(!html.includes('<i>') && !html.includes('+฿'), 'ใบที่ถอนแล้วไม่โชว์เงิน');
});

test('หลังบ้าน: ยกเลิกใบเลขไมล์ที่ไม่มีเงินไม่แจ้ง MD/บัญชี แต่ยังเก็บใบและลง server.log', () => {
  assert.ok(/if \(!autoMileage\) notifyApprovedRecordCancelled\(/.test(SERVER), 'ยังแจ้งอยู่');
  assert.ok(/softCancel = [^;]*autoMileage/.test(SERVER));
  const log = /\[LEAVE\] mileage record cancelled[^\n]*/.exec(SERVER);
  assert.ok(log, 'ไม่มีบรรทัด log');
  for (const k of ['mileageStart', 'mileageEnd', 'distanceKm']) assert.ok(log[0].includes(k), k);
});

// 2026-12-13 (เจ้าของสั่ง "แก้เลย"): รอบที่ล็อก/บัญชี confirm แล้ว ไม่โชว์ปุ่มยกเลิกที่กดแล้วถูกปฏิเสธ
test('ใบเลขไมล์ไม่มีเบี้ย: ปิดปุ่มยกเลิกเมื่อรอบล็อกหรือ confirm แล้ว (MD อนุมัติรอบไม่ปิด ตรงกับหลังบ้าน)', () => {
  const ctx = load(APP, 'isAutoRecordedMileage', 'autoMileageCancelBlockCode');
  const rec = { type: 'long-distance', status: 'approved', approver: null, longDistanceAllowance: 0, dateFrom: '2026-12-01', userId: 1 };
  const codes = ['period-locked', 'period-confirmed', 'period-frozen', ''].map(reason => {
    ctx.payPeriodBlockedForRange = () => ({ blocked: !!reason, reason });
    return ctx.autoMileageCancelBlockCode(rec);
  });
  assert.deepStrictEqual(codes, ['period-locked', 'period-confirmed', '', '']);
  ctx.payPeriodBlockedForRange = () => ({ blocked: true, reason: 'period-locked' });
  assert.strictEqual(ctx.autoMileageCancelBlockCode({ ...rec, status: 'pending-accounting' }), '');
  assert.ok(APP.includes('(isAutoRecordedMileage(l) && !autoMileageCancelBlockCode(l))'), 'ป๊อปอัป');
  assert.ok(/const approvedCancelBlock = [^\n]*autoMileageCancelBlockCode\(l\)/.test(APP), 'การ์ดรายการ');
});

test('พิมพ์ในโหมดมืด: เลขของใบยกเลิกและป้ายเป็นสีเข้มบนกระดาษ', () => {
  const css = read('attendance/css/style.css');
  const print = css.split('@media print').slice(1).map(b => b.slice(0, b.indexOf('\n}'))).join('\n');
  assert.ok(/\.mls-table \.mls-void td\.mls-num \{ color: #555 !important/.test(print), 'เลขใบยกเลิก');
  for (const sel of ['.mls-table .badge', '.ucs-day .badge']) assert.ok(print.includes(sel), sel);
});

console.log(`\nmileage-record: ${passed} passed`);
