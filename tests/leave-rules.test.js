// Leave-rule unit tests (2026-09-24 backlog: carry-forward expiry FIFO, hourly lunch exclusion,
// probation earned pool, year-end snapshot). No framework: `node tests/leave-rules.test.js`.
//
// The helpers are NOT copied by hand -- each function is extracted from the real source files
// (attendance/js/app.js and attendance-server/backend/server.js) and evaluated in a sandbox with
// small stubs for data/settings, so the tests also prove the two DUAL-SYNC copies agree.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'attendance/js/app.js'), 'utf8');
const SERVER_SRC = fs.readFileSync(path.join(ROOT, 'attendance-server/backend/server.js'), 'utf8');
// 2026-10-02: the business-day boundary is read out of the real source instead of repeating the
// number here, so moving it can never leave these sandboxes asserting against the old value.
const BUSINESS_DAY_START_MINS = Number(/const BUSINESS_DAY_START_MINS = (\d+);/.exec(APP_SRC)[1]);

function extractFunction(src, name) {
  const re = new RegExp(`^(async )?function ${name}\\(`, 'm');
  const m = re.exec(src);
  if (!m) throw new Error(`function ${name} not found`);
  let i = src.indexOf('{', m.index);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(m.index, j + 1); }
  }
  throw new Error(`unbalanced ${name}`);
}
// 2026-11-03: ค่าคงที่ของกฎ "ลาเป็นชั่วโมงเต็ม" ถูกดึงออกจากซอร์สจริงเหมือนฟังก์ชัน ไม่พิมพ์ซ้ำที่นี่
// เพราะถ้าเจ้าของเปลี่ยนเพดาน 7 ชม. ในอนาคต เทสต์นี้ต้องขยับตามเอง ไม่ใช่ยืนยันค่าเก่าค้างไว้
function extractConst(src, name) {
  const re = new RegExp(`^const ${name} = [^;]+;`, 'm');
  const m = re.exec(src);
  if (!m) throw new Error(`const ${name} not found`);
  return m[0];
}
const SERVER_CONSTS = ['WHOLE_HOUR_LEAVE_MAX_HOURS', 'WHOLE_HOUR_LEAVE_GRID_MIN', 'WHOLE_HOUR_LEAVE_DAY_END_MIN'];

const SHARED = ['normalizeAnnualLeaveTiers', 'getAnnualLeaveTiers', 'getAnnualLeaveMinMonths',
  'annualLeaveUnlockDateStr', 'isAnnualLeaveUnlocked', 'annualLeaveEntitlementDays',
  'abroadTravelCreditDays', 'hourlyLeaveChargedMinutes', 'carryForwardExpiryEnabled',
  'carryForwardExpiryDateStr', 'leaveMinutesOnOrBefore',
  'carryForwardForfeitMinutes', 'annualLeaveEarnedPoolDays', 'isVoidLeaveStatus'];
const CLIENT_FNS = [...SHARED, 'leaveRecordMinutes', 'getApprovedHolidayWorkDays',
  'getCarryForwardKey', 'getCarryForwardCompKey', 'getCarryForwardDays', 'getCarryForwardCompDays',
  'getOpeningUsedKey', 'getOpeningUsedDays', 'computeLeaveBalance', 'canUseAnnualLeave', 'localDateStr', 'isYearEndCountedLeaveStatus', 'annualLeaveRemainingMinutes'];
const SERVER_FNS = [...SHARED, 'leaveMinutesOf', 'getApprovedHolidayWorkAnnualLeaveDays',
  'deriveLeaveDaysCount', 'ta_localDateStr', 'isValidDateStr', 'hourlyLeaveShapeError', 'parseHHMMToMins',
  'leaveBalanceError', 'leaveBalanceRemainingMinutes', 'annualLeaveServiceError', 'isYearEndCountedLeaveStatus', 'annualLeaveRemainingMinutes',
  // 2026-11-03: hourlyLeaveShapeError() เรียกกฎ "ลาเป็นชั่วโมงเต็ม" ⇒ ต้องอยู่ในกระบะทรายด้วย
  // ไม่งั้นด่านที่เทสต์ไฟล์นี้ตรวจอยู่จะพังเป็น ReferenceError · ยามของกฎนั้นเองคือ
  // tests/whole-hour-leave.test.js ซึ่งเทียบสำเนาสองฝั่งทีละตัวอักษร
  'wholeHourLeaveSettings', 'wholeHourLeaveDayStartMin', 'wholeHourLeaveRequired', 'wholeHourLeaveError'];

const TIERS = [{ afterMonths: 6, days: 3 }, { afterMonths: 12, days: 6 }, { afterMonths: 24, days: 8 }, { afterMonths: 36, days: 10 }];
function leaveSettings(over) {
  return { carryForwardMax: 20, carryForwardExpiryEnabled: true, carryForwardExpiryMonth: 11, carryForwardExpiryDay: 30,
    carryForwardNotifyDays: 30, annualLeaveMinMonths: 6, annualLeaveTiers: TIERS, sickLeaveDays: 30, businessLeaveDays: 3, ...over };
}

// World = { today, leaves, cf, openingUsed, leave }
function makeClient(world) {
  const ctx = {
    APP_SETTINGS: { leave: world.leave },
    DATA_LEAVES: world.leaves, LEAVE_CARRY_FORWARD: world.cf, LEAVE_OPENING_USED: world.openingUsed,
    DEFAULT_ANNUAL_LEAVE_TIERS: TIERS,
    bangkokDateStr: () => world.today, businessDateStr: () => world.today, bangkokYear: () => Number(world.today.slice(0, 4)),
    isPublicHoliday: () => false, isCompanyTripDay: () => false,
    isNonWorkDayForComp: d => { const x = new Date(d + 'T12:00:00').getDay(); return x === 0 || x === 6; },
    computeLateDeductMinutes: () => ({ count: 0, deductMin: 0 }),
  };
  ctx.BUSINESS_DAY_START_MINS = BUSINESS_DAY_START_MINS;
  vm.createContext(ctx);
  vm.runInContext(CLIENT_FNS.map(n => extractFunction(APP_SRC, n)).join('\n'), ctx);
  return ctx;
}
function makeServer(world) {
  const ctx = {
    HHMM_RE: /^([01]\d|2[0-3]):[0-5]\d$/,
    DATE_RE: /^\d{4}-\d{2}-\d{2}$/,
    DEFAULT_ANNUAL_LEAVE_TIERS: TIERS,
    getAppSettings: () => ({ leave: world.leave }),
    readSettings: () => ({ leaveCarryForward: world.cf, leaveOpeningUsed: world.openingUsed }),
    bangkokDateStr: () => world.today,
    isPublicHoliday: () => false, isCompanyTripDay: () => false,
    isNonWorkDayForComp: d => { const x = new Date(d + 'T12:00:00').getDay(); return x === 0 || x === 6; },
    businessLeaveEntitlementDays: () => 3,
    annualLateDeductMinutes: () => 0,
  };
  ctx.BUSINESS_DAY_START_MINS = BUSINESS_DAY_START_MINS;
  vm.createContext(ctx);
  vm.runInContext([
    ...SERVER_CONSTS.map(n => extractConst(SERVER_SRC, n)),
    ...SERVER_FNS.map(n => extractFunction(SERVER_SRC, n)),
  ].join('\n'), ctx);
  return ctx;
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}
const D = 480;
const U = { id: 1, startDate: '2020-01-01' }; // 36+ months -> 10 days
function world(over) {
  return { today: '2026-12-05', leaves: [], cf: { '2026_1': 5 }, openingUsed: {}, leave: leaveSettings(), ...over };
}
let nextId = 1;
function annual(dateFrom, dateTo, days, status = 'approved') {
  return { id: nextId++, userId: 1, type: 'annual', status, dateFrom, dateTo, days };
}
// Both sides must agree on the forfeit for every scenario.
function forfeitBoth(w, asOf, includePending, exceptId) {
  const c = makeClient(w).carryForwardForfeitMinutes(U, 2026, asOf, includePending, exceptId);
  const s = makeServer(w).carryForwardForfeitMinutes(w.leaves, U, 2026, asOf, includePending, exceptId, w.cf);
  assert.strictEqual(c, s, `client ${c} != server ${s}`);
  return c;
}

console.log('T1 carry-forward expiry (FIFO), expiry = 2026-11-30');
test('expiry date clamps day to month length (Feb 31 -> Feb 28)', () => {
  const w = world({ leave: leaveSettings({ carryForwardExpiryMonth: 2, carryForwardExpiryDay: 31 }) });
  assert.strictEqual(makeClient(w).carryForwardExpiryDateStr(2026), '2026-02-28');
  assert.strictEqual(makeServer(w).carryForwardExpiryDateStr(2026), '2026-02-28');
});
test('CF 5, used 3 before E -> forfeit 2 days', () => {
  const w = world({ leaves: [annual('2026-03-02', '2026-03-04', 3)] });
  assert.strictEqual(forfeitBoth(w, '2026-12-01', false), 2 * D);
});
test('CF 5, used 6 before E -> forfeit 0', () => {
  const w = world({ leaves: [annual('2026-03-02', '2026-03-09', 6)] });
  assert.strictEqual(forfeitBoth(w, '2026-12-01', false), 0);
});
test('leave used AFTER E does not count as CF usage', () => {
  const w = world({ leaves: [annual('2026-12-07', '2026-12-09', 3)] });
  assert.strictEqual(forfeitBoth(w, '2026-12-10', false), 5 * D);
});
// 2026-09-24 (owner, review HIGH): this test used to expect the straddling leave to count only its
// 2 working days up to E (forfeit 3). Owner rule: a leave that STARTS on/before E uses
// carry-forward for the WHOLE leave.
test('leave starting on/before E counts WHOLLY as carry-forward usage (owner rule)', () => {
  assert.strictEqual(new Date('2026-11-27T12:00:00').getDay(), 5); // Friday
  // Fri 27, (Sat/Sun), Mon 30 = E, Tue 1, Wed 2 -> 4 working days, all 4 count
  const w = world({ leaves: [annual('2026-11-27', '2026-12-02', 4)] });
  assert.strictEqual(forfeitBoth(w, '2026-12-03', false), 1 * D);
  const w2 = world({ leaves: [annual('2026-11-30', '2026-12-04', 5)] }); // starts ON E
  assert.strictEqual(forfeitBoth(w2, '2026-12-07', false), 0);
});
test('review scenario: 10 December days first, then 30 Nov-4 Dec -> gate consistent, never negative', () => {
  // CF 5 + entitlement 10 = 15. Dec requests see the forfeit (5), so 10 Dec days fit exactly.
  const dec = annual('2026-12-07', '2026-12-18', 10, 'pending-manager');
  const w = world({ leaves: [dec] });
  const S = makeServer(w);
  assert.strictEqual(S.leaveBalanceRemainingMinutes(w.leaves, U, 'annual', undefined, '2026-12-21'), 0);
  // 30 Nov (= E) - 4 Dec: 5 working days, starts on E -> may use the whole carry-forward.
  assert.strictEqual(S.leaveBalanceError(w.leaves, U, 'annual', 5 * D, undefined, '2026-11-30'), null);
  const straddle = annual('2026-11-30', '2026-12-04', 5, 'pending-manager');
  w.leaves.push(straddle);
  // Every later gate / date sees exactly 0 left -- the old per-day split made this -3 days.
  for (const asOf of ['2026-11-30', '2026-12-01', '2026-12-21', '2026-12-31']) {
    assert.strictEqual(S.leaveBalanceRemainingMinutes(w.leaves, U, 'annual', undefined, asOf), 0, asOf);
  }
  assert.ok(S.leaveBalanceError(w.leaves, U, 'annual', 60, undefined, '2026-12-28'));
  // Editing the straddling request (exceptId) still sees its own 5 days as available.
  assert.strictEqual(S.leaveBalanceError(w.leaves, U, 'annual', 5 * D, straddle.id, '2026-11-30'), null);
  // Year-end pool (both sides): 15 - 15 used - 0 forfeit = 0.
  assert.strictEqual(S.annualLeaveRemainingMinutes(w.leaves, U, 2026, w.cf), 0);
  assert.strictEqual(makeClient({ ...w, today: '2027-01-05' }).annualLeaveRemainingMinutes(U, 2026), 0);
});
test('year-end pool counts PENDING last-year annual leave (both sides); rejected / cancelled do not', () => {
  const w = world({ today: '2027-01-05', leaves: [annual('2026-03-02', '2026-03-06', 5),
    annual('2026-12-21', '2026-12-22', 2, 'pending-manager'), annual('2026-12-23', '2026-12-23', 1, 'pending-md'),
    annual('2026-12-28', '2026-12-28', 1, 'rejected'), annual('2026-12-29', '2026-12-29', 1, 'cancelled')] });
  const s = makeServer(w).annualLeaveRemainingMinutes(w.leaves, U, 2026, w.cf);
  const c = makeClient(w).annualLeaveRemainingMinutes(U, 2026);
  assert.strictEqual(s, c);
  assert.strictEqual(s, (15 - 5 - 3) * D);
});
test('year-end pool: a pending leave dated on/before E counts as carry-forward usage', () => {
  const w = world({ today: '2027-01-05', leaves: [annual('2026-11-02', '2026-11-06', 5, 'pending-manager')] });
  // 15 - 5 pending - 0 forfeit (CF covered by the pending leave) = 10
  assert.strictEqual(makeServer(w).annualLeaveRemainingMinutes(w.leaves, U, 2026, w.cf), 10 * D);
  assert.strictEqual(makeClient(w).annualLeaveRemainingMinutes(U, 2026), 10 * D);
});
test('hourly leave before E counts its (lunch-excluded) minutes', () => {
  const l = { id: 99, userId: 1, type: 'annual', status: 'approved', dateFrom: '2026-05-05', days: 0, hourlyStart: '10:00', hourlyEnd: '15:00' };
  const w = world({ leaves: [l] });
  assert.strictEqual(forfeitBoth(w, '2026-12-01', false), 5 * D - 240);
});
test('go-live opening-used counts as used before E (credit does not)', () => {
  assert.strictEqual(forfeitBoth(world({ openingUsed: { '2026_1_annual': 1.5 } }), '2026-12-01', false), 3.5 * D);
  assert.strictEqual(forfeitBoth(world({ openingUsed: { '2026_1_annual': -2 } }), '2026-12-01', false), 5 * D);
});
test('toggle off -> forfeit 0', () => {
  const w = world({ leave: leaveSettings({ carryForwardExpiryEnabled: false }) });
  assert.strictEqual(forfeitBoth(w, '2026-12-31', false), 0);
});
test('missing toggle key is treated as ON', () => {
  const lv = leaveSettings(); delete lv.carryForwardExpiryEnabled;
  assert.strictEqual(forfeitBoth(world({ leave: lv }), '2026-12-01', false), 5 * D);
});
test('asOf on/before E -> nothing forfeited yet', () => {
  assert.strictEqual(forfeitBoth(world(), '2026-11-30', false), 0);
  assert.strictEqual(forfeitBoth(world(), '2026-09-24', false), 0);
});
test('pending before E counts only when includePending (gate), not for balances', () => {
  const w = world({ leaves: [annual('2026-11-10', '2026-11-11', 2, 'pending-manager')] });
  assert.strictEqual(forfeitBoth(w, '2026-12-01', true), 3 * D);
  assert.strictEqual(forfeitBoth(w, '2026-12-01', false), 5 * D);
});
test('display: today before E -> no forfeit; today after E -> forfeit applied', () => {
  const leaves = [annual('2026-03-02', '2026-03-04', 3)];
  const before = makeClient(world({ leaves, today: '2026-09-24' })).computeLeaveBalance(U, 'annual', 10, 2026);
  assert.strictEqual(before.forfeitMin, 0);
  assert.strictEqual(before.remMin, 12 * D);
  const after = makeClient(world({ leaves, today: '2026-12-05' })).computeLeaveBalance(U, 'annual', 10, 2026);
  assert.strictEqual(after.forfeitMin, 2 * D);
  assert.strictEqual(after.remMin, 10 * D);
});
test('server gate after E: pool reduced by forfeit; before E: full pool', () => {
  const w = world({ leaves: [annual('2026-03-02', '2026-03-04', 3)] });
  const S = makeServer(w);
  assert.strictEqual(S.leaveBalanceError(w.leaves, U, 'annual', 10 * D, undefined, '2026-12-10'), null);
  assert.ok(S.leaveBalanceError(w.leaves, U, 'annual', 11 * D, undefined, '2026-12-10'));
  assert.strictEqual(S.leaveBalanceError(w.leaves, U, 'annual', 12 * D, undefined, '2026-11-20'), null);
});
test('server gate: pending request before E is not double-penalised', () => {
  const w = world({ leaves: [annual('2026-03-02', '2026-03-04', 3), annual('2026-11-10', '2026-11-11', 2, 'pending-manager')] });
  // pool 15 - used 5 (approved+pending) - forfeit 0 (5 CF covered by 3+2 before E) = 10
  assert.strictEqual(makeServer(w).leaveBalanceError(w.leaves, U, 'annual', 10 * D, undefined, '2026-12-10'), null);
});
test('year-end snapshot: server annualLeaveRemainingMinutes == client computeLeaveBalance (post-forfeit)', () => {
  const w = world({ today: '2027-01-05', leaves: [annual('2026-03-02', '2026-03-04', 3), annual('2026-12-14', '2026-12-15', 2)] });
  const c = makeClient(w).computeLeaveBalance(U, 'annual', 10, 2026).remMin;
  const s = makeServer(w).annualLeaveRemainingMinutes(w.leaves, U, 2026, w.cf);
  assert.strictEqual(c, s);
  assert.strictEqual(c, (15 - 3 - 2 - 2) * D);
});

console.log('T4 hourly leave excludes the 12:00-13:00 lunch overlap');
const LUNCH = [['10:00', '15:00', 240], ['12:30', '14:00', 60], ['12:00', '13:00', 0], ['08:30', '12:00', 210],
  ['13:00', '17:30', 270], ['11:00', '12:30', 60], ['08:30', '17:30', 480], ['12:15', '12:45', 0], ['14:00', '13:00', 0]];
for (const [a, b, want] of LUNCH) {
  test(`${a}-${b} -> ${want} min (both sides)`, () => {
    const w = world();
    assert.strictEqual(makeClient(w).hourlyLeaveChargedMinutes(a, b), want);
    assert.strictEqual(makeServer(w).hourlyLeaveChargedMinutes(a, b), want);
    const rec = { days: 0, hourlyStart: a, hourlyEnd: b };
    assert.strictEqual(makeClient(w).leaveRecordMinutes(rec), want);
    assert.strictEqual(makeServer(w).leaveMinutesOf(rec), want);
  });
}
test('server refuses an hourly request whose charged time is 0', () => {
  const S = makeServer(world());
  assert.ok(/lunch/.test(S.hourlyLeaveShapeError('12:00', '13:00', '2026-10-01', '2026-10-01')));
  assert.strictEqual(S.hourlyLeaveShapeError('11:00', '13:00', '2026-10-01', '2026-10-01'), null);
});

console.log('T3 probation: earned days usable before the tenure unlock');
const P = { id: 1, startDate: '2026-06-01' }; // unlock 2026-12-01
const hw = (date, status = 'approved') => ({ id: nextId++, userId: 1, type: 'holiday-work', compensationMode: 'annual-leave', status, dateFrom: date, days: 1 });
test('no earned days -> locked both sides (existing message kept)', () => {
  const w = world({ today: '2026-09-24', cf: {} });
  assert.strictEqual(makeClient(w).canUseAnnualLeave(P), false);
  assert.ok(/unlocks after 6 months/.test(makeServer(w).annualLeaveServiceError(P, 'annual', '2026-10-05', w.leaves)));
});
test('1 approved holiday-work day -> usable up to 1 day, quota part 0', () => {
  const w = world({ today: '2026-09-24', cf: {}, leaves: [hw('2026-08-08')] });
  const C = makeClient(w), S = makeServer(w);
  assert.strictEqual(C.canUseAnnualLeave(P), true);
  assert.strictEqual(S.annualLeaveServiceError(P, 'annual', '2026-10-05', w.leaves), null);
  const bal = C.computeLeaveBalance(P, 'annual', C.annualLeaveEntitlementDays(P), 2026);
  assert.strictEqual(bal.remMin, 1 * D);
  assert.strictEqual(S.leaveBalanceError(w.leaves, P, 'annual', 1 * D, undefined, '2026-10-05'), null);
  assert.ok(S.leaveBalanceError(w.leaves, P, 'annual', 2 * D, undefined, '2026-10-05'));
});
test('pending holiday work does not open annual leave', () => {
  const w = world({ today: '2026-09-24', cf: {}, leaves: [hw('2026-08-08', 'pending-manager')] });
  assert.strictEqual(makeClient(w).canUseAnnualLeave(P), false);
});
test('abroad travel day on a weekend (already arrived) opens annual leave', () => {
  const sat = '2026-09-05'; assert.strictEqual(new Date(sat + 'T12:00:00').getDay(), 6);
  const trip = { id: nextId++, userId: 1, type: 'abroad', status: 'approved', dateFrom: sat, dateTo: '2026-09-09' };
  const w = world({ today: '2026-09-24', cf: {}, leaves: [trip] });
  assert.strictEqual(makeClient(w).canUseAnnualLeave(P), true);
  assert.strictEqual(makeServer(w).annualLeaveServiceError(P, 'annual', '2026-10-05', w.leaves), null);
});
test('year-end: probation user carries quota (3, unlocked 1 Dec) + unused earned day', () => {
  const w = world({ today: '2027-01-05', cf: {}, leaves: [hw('2026-08-08')] });
  const C = makeClient(w);
  const c = C.computeLeaveBalance(P, 'annual', C.annualLeaveEntitlementDays(P, '2026-12-31'), 2026).remMin;
  const s = makeServer(w).annualLeaveRemainingMinutes(w.leaves, P, 2026, w.cf);
  assert.strictEqual(c, s);
  assert.strictEqual(c, 4 * D);
});
test('still in probation at year-end: earned days are carried, not zeroed', () => {
  const late = { id: 1, startDate: '2026-09-01' }; // unlock 2027-03-01
  const w = world({ today: '2027-01-05', cf: {}, leaves: [hw('2026-10-10')] });
  const C = makeClient(w);
  assert.strictEqual(C.computeLeaveBalance(late, 'annual', C.annualLeaveEntitlementDays(late, '2026-12-31'), 2026).remMin, 1 * D);
  assert.strictEqual(makeServer(w).annualLeaveRemainingMinutes(w.leaves, late, 2026, w.cf), 1 * D);
});
test('owner example: 6m in Nov -> 3d; next year at 12m -> 6 + 3 carried = 9', () => {
  const nov = { id: 1, startDate: '2026-05-15' }; // 6m = 2026-11-15, 12m = 2027-05-15
  const C = makeClient(world({ today: '2027-06-01', cf: { '2027_1': 3 } }));
  assert.strictEqual(C.annualLeaveEntitlementDays(nov, '2026-12-31'), 3);
  assert.strictEqual(C.computeLeaveBalance(nov, 'annual', C.annualLeaveEntitlementDays(nov), 2027).effectiveMax, 9);
});

// 2026-12-23 (เจ้าของสั่ง): ลาป่วย/ลากิจ คืนเต็มโควตาทุก 1 ม.ค. · มีแต่ลาพักร้อนที่ระบบยกยอดข้ามปีให้อัตโนมัติ
// โควตาไม่ได้ "รีเซ็ตด้วยงานตั้งเวลา" -- ยอดใช้ไปนับเฉพาะใบลาที่ dateFrom อยู่ในปีปฏิทินนั้น และยกยอดมีแค่ annual
// เทสต์นี้ล็อกพฤติกรรมนั้นไว้ ถ้าใครเพิ่มการยกยอดให้ sick/business หรือเปลี่ยนวิธีนับปี เทสต์นี้จะแดง
console.log('\nT-NY sick/business quota is full again on 1 Jan; only annual carries over');
function lv(type, dateFrom, dateTo, days) { return { id: nextId++, userId: 1, type, status: 'approved', dateFrom, dateTo, days }; }
const usedUp2026 = () => [lv('sick', '2026-03-02', '2026-04-10', 30), lv('business', '2026-05-04', '2026-05-06', 3)];
test('ลาป่วย 30 วันใช้หมดในปี 2026 => 1 ม.ค. 2027 กลับเป็น 30 วันเต็ม ไม่มียอดยก (หน้าเว็บ)', () => {
  const w = world({ today: '2027-01-01', cf: { '2027_1': 5 }, leaves: usedUp2026() });
  const C = makeClient(w);
  const y26 = C.computeLeaveBalance(U, 'sick', 30, 2026), y27 = C.computeLeaveBalance(U, 'sick', 30, 2027);
  assert.strictEqual(y26.remMin, 0, 'ปี 2026 ต้องหมดจริง');
  assert.strictEqual(y27.remMin, 30 * D);
  assert.strictEqual(y27.usedMin, 0);
  assert.strictEqual(y27.effectiveMax, 30, 'ยอดยกมาของพักร้อน (2027_1) ห้ามไหลเข้าลาป่วย');
});
test('ลากิจ 3 วันใช้หมดในปี 2026 => 1 ม.ค. 2027 กลับเป็น 3 วันเต็ม ไม่มียอดยก (หน้าเว็บ)', () => {
  const w = world({ today: '2027-01-01', cf: { '2027_1': 5, 'comp_2027_1': 2 }, leaves: usedUp2026() });
  const C = makeClient(w);
  assert.strictEqual(C.computeLeaveBalance(U, 'business', 3, 2026).remMin, 0);
  const y27 = C.computeLeaveBalance(U, 'business', 3, 2027);
  assert.strictEqual(y27.remMin, 3 * D);
  assert.strictEqual(y27.effectiveMax, 3);
});
test('ลากิจ ด่านเซิร์ฟเวอร์: 31 ธ.ค. 2026 หมด · 1 ม.ค. 2027 เต็ม 3 วัน แม้มียอดยกพักร้อนปี 2027', () => {
  const w = world({ today: '2027-01-01', cf: { '2027_1': 5 }, leaves: usedUp2026() });
  const S = makeServer(w);
  assert.strictEqual(S.leaveBalanceRemainingMinutes(w.leaves, U, 'business', undefined, '2026-12-31'), 0);
  assert.strictEqual(S.leaveBalanceRemainingMinutes(w.leaves, U, 'business', undefined, '2027-01-01'), 3 * D);
  assert.strictEqual(S.leaveBalanceError(w.leaves, U, 'business', 3 * D, undefined, '2027-01-01'), null);
  assert.strictEqual(S.leaveBalanceError(w.leaves, U, 'business', 3 * D + 1, undefined, '2027-01-01'), 'Insufficient leave balance');
});
test('เทียบกัน: ลาพักร้อนยังยกยอดข้ามปีตามเดิม (ปี 2027 = สิทธิ์ 10 + ยกมา 5 = 15)', () => {
  const w = world({ today: '2027-01-01', cf: { '2027_1': 5 }, leaves: [annual('2026-03-02', '2026-03-13', 10)] });
  assert.strictEqual(makeClient(w).computeLeaveBalance(U, 'annual', 10, 2027).effectiveMax, 15);
  assert.strictEqual(makeServer(w).leaveBalanceRemainingMinutes(w.leaves, U, 'annual', undefined, '2027-01-01'), 15 * D);
});

// 2026-12-28 (เจ้าของสั่งทาง ข): เปลี่ยนใบลาที่คาบช่วง ทุกท่อนยังหักโควตาตามวันเริ่มของใบเดิม
function changeOneDay(w, orig, date) {
  const req = { id: 900, userId: 1, type: 'annual', status: 'pending-md', dateFrom: date, dateTo: date, days: 0,
    hourlyStart: '08:30', hourlyEnd: '13:30', replacesLeaveId: orig.id };
  w.leaves.push(req);
  const ctx = { nextId: a => a.reduce((m, x) => Math.max(m, x.id), 0) + 1,
    isPublicHoliday: () => false };
  vm.createContext(ctx);
  vm.runInContext(['addDaysToDateStr', 'deriveLeaveDaysCount', 'ta_localDateStr', 'applyLeaveChange']
    .map(n => extractFunction(SERVER_SRC, n)).join('\n'), ctx);
  assert.strictEqual(ctx.applyLeaveChange(w.leaves, 900, 'MD', '2027-01-09T00:00:00.000Z'), true);
  req.status = 'approved'; // ของจริงเส้นอนุมัติตั้งสถานะให้
}
function both(w) {
  const S = makeServer(w), C = makeClient(w);
  return [2026, 2027].map(y => {
    const c = C.computeLeaveBalance(U, 'annual', 10, y).remMin;
    const s = S.leaveBalanceRemainingMinutes(w.leaves, U, 'annual', undefined, y === 2026 ? '2026-12-28' : '2027-01-09');
    return { c, s };
  });
}
[['ใบคาบปีใหม่', '2026-12-28', '2027-01-08', 10, '2027-01-05'],
  ['ใบคาบวันหมดอายุยอดยกมา', '2026-11-27', '2026-12-04', 6, '2026-12-02']].forEach(([name, from, to, days, date]) => {
  test(`เปลี่ยนหนึ่งวันใน${name}: ปีเดิมได้คืน 4 ชม. ปีใหม่ไม่ขยับ (ทั้งสองฝั่ง)`, () => {
    const orig = annual(from, to, days);
    const w = world({ today: '2027-01-09', leaves: [orig] });
    const before = both(w);
    changeOneDay(w, orig, date);
    const after = both(w);
    assert.strictEqual(after[0].s - before[0].s, 240);
    assert.strictEqual(after[0].c - before[0].c, 240);
    assert.strictEqual(after[1].s, before[1].s);
    assert.strictEqual(after[1].c, before[1].c);
  });
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`);
