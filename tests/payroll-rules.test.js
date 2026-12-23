// Payroll-rule unit tests (2026-09-24 backlog: Company Trip exclusions, office OT past midnight,
// driver OT hours to 2 decimals, Holiday Work OT in OT counts). No framework:
// `node tests/payroll-rules.test.js`.
//
// Same approach as tests/leave-rules.test.js: every function is extracted from the real source
// files (attendance/js/app.js and attendance-server/backend/server.js) and run in a sandbox with
// small stubs, so the tests also prove the two DUAL-SYNC copies agree.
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
  const i = src.indexOf('{', m.index);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(m.index, j + 1); }
  }
  throw new Error(`unbalanced ${name}`);
}

// 2026-10-13: earlyLateRateFor() closes over EARLY_LATE_RATE_KEYS, a module-level const rather
// than a function, so extractFunction() alone leaves the sandbox with the function and not the
// list it reads. Same trick COMPANY_TRIP_NO_CLAIM_TYPES already uses below: evaluate the real
// declaration line out of the real source, so the sandbox can never hold a stale copy of it.
function constLine(src, name) {
  const m = src.match(new RegExp(`^const ${name} = .*$`, 'm'));
  if (!m) throw new Error(`const ${name} not found`);
  return m[0].replace(/^const /, '');
}

const TRIPS = ['2026-11-27', '2026-11-28']; // Fri + Sat
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const isWeekend = d => { const x = new Date(d + 'T12:00:00').getDay(); return x === 0 || x === 6; };
const SETTINGS = {
  allowances: {
    earlyMorning1: 240, earlyMorning2: 480, earlyThreshold1Min: 450, earlyThreshold2Min: 390,
    lateNight1: 100, lateNight2: 200, lateNightThreshold1Hour: 19, lateNightThreshold2Hour: 20,
    upcountry: 240, holidayTransport: 500, abroad: 1100, personalCar: 1000, phone: 1000, diligence: 0,
  },
  sso: { rate: 5, maxAmount: 875, minSalary: 1650 },
  tax: { personalAllowanceAnnual: 60000 },
  workSchedule: { standardStartHour: 8, standardStartMinute: 30 },
  allowanceEligibility: {},
  payroll: { periodStartDay: 21 },
  // 2026-10-13 (test-quality review): the per-role rate table, SWITCHED ON for USER.role ('user')
  // with values deliberately unlike the central ones above. Without this the two engines were only
  // ever compared in the fallback path, where the role rate and the company-wide rate are the same
  // number -- so a server engine that read the amount directly (under any holder name) would pay
  // the central amount while the web paid the override, and every assertion below stayed green.
  // The early/late money assertions in this file now ride on these numbers, in BOTH engines.
  allowanceRoleRates: { enabled: true, byRole: { user: { earlyMorning1: 555, earlyMorning2: 666, lateNight1: 777, lateNight2: 888 } } },
};

const SHARED = [
  // 2026-10-13: the per-role early/late rate reader. It lives in both files under the dual-sync
  // rule, so the payroll sandboxes below must have it available once payroll reads rates through it.
  'earlyLateRateFor',
  'isVoidLeaveStatus', 'round2HalfUp', 'round1HalfUp', 'deriveOfficeOtFromEndTime', 'lateNightCheckoutMins', 'lateNightThresholdMins', 'lateNightThresholdHourOf', 'parseHHMMToMins',
  'isHolidayWorkDay', 'isNonWorkDayForComp', 'isHolidayWorkOtRecord', 'companyTripDateInRange',
  'isFullDayPersonalLeaveStatus', 'isRestAttendanceDay', 'isDeviceScanSource', 'isEarlyMorningDayStatus',
  'deviceScanQualifiesForEarlyMorning', 'earlyMorningAutoPayEnabled', 'earlyMorningCheckInOk', 'deviceScanQualifiesForLateNight', 'lateNightCheckoutOk',
  'addOtHours', 'accumulateApprovedOtHours', 'otPayFromHourBuckets', 'effectiveOtMultiplier', 'computePayroll', 'splitHolidayWorkOtMinutes', 'holidayWorkEndMins',
  // 2026-09-28: extracted out of computePayroll so the in-form pay preview reuses the same rules.
  'hasUpcountryLocation', 'holidayTransportForRecord',
  'lateNightPoints', 'holidayWorkTooLong'];
const CLIENT_FNS = [...SHARED, 'scanWindowError', 'getApprovedHolidayWorkDays', 'abroadTravelCreditDays',
  'otEndCrossesMidnight', 'loggedInUser', 'isSuperAdmin', 'effectiveRole', 'gateRoleFor', 'canSubmitHolidayWorkForDate', 'standardOtMultiplier', 'otPayAmountFromLeave'];
const SERVER_FNS = [...SHARED, 'scanWindowError', 'getApprovedHolidayWorkAnnualLeaveDays', 'abroadTravelCreditDays',
  'isCompanyTripClaimBlocked', 'companyTripNoClaimMessage', 'standardOtMultiplier'];

// world = { leaves, pDays, att: {date: {checkIn, checkOut}} }
//
// 2026-12-03: both builders take the source text as a second argument (defaulting to the real
// file) so a test can run the SAME world against a deliberately sabotaged copy of the source and
// prove its own assertions have teeth. Without that, a test asserting "this day pays 0" stays
// green when the rule it checks is deleted, because 0 is also what a broken engine answers for a
// day it never looked at (memory feedback_attendance_measurement_traps.md).
function makeClient(world, src = APP_SRC) {
  const ctx = {
    HHMM_RE, APP_SETTINGS: SETTINGS, DATA_LEAVES: world.leaves, DATA_COMPANY_TRIP_DATES: TRIPS,
    DATA_USERS: [world.user], currentUser: world.user, realUser: world.user, editingLeaveId: null, finalizeData: {},
    isCompanyTripDay: d => TRIPS.includes(d), isPublicHoliday: () => false,
    isAllowanceEligible: () => true, isApprovedAbroadDate: () => false, isAbroadTravelDay: () => false,
    payPeriodBlockedForDate: () => ({ blocked: false }), bangkokDateStr: () => '2026-12-31',
    attendanceTimesForDate: d => ({ checkIn: null, checkOut: null, lastScan: null, ...(world.att[d] || {}) }),
    generatePeriodDays: () => world.pDays, getFinalizeKey: () => 'k', calcAnnualTax: () => 0,
    L: en => en,
  };
  ctx.BUSINESS_DAY_START_MINS = BUSINESS_DAY_START_MINS;
  vm.createContext(ctx);
  vm.runInContext(constLine(src, 'EARLY_LATE_RATE_KEYS') + '\n' + CLIENT_FNS.map(n => extractFunction(src, n)).join('\n'), ctx);
  return ctx;
}
function makeServer(world, src = SERVER_SRC) {
  const ctx = {
    HHMM_RE, COMPANY_TRIP_NO_CLAIM_TYPES: null,
    readSettings: () => ({ companyTripDates: TRIPS }), getAppSettings: () => SETTINGS,
    isCompanyTripDay: d => TRIPS.includes(d), isPublicHoliday: () => false,
    isAllowanceEligible: () => true, bangkokDateStr: () => '2026-12-31',
    attendanceDayForUser: (u, d) => (world.att[d] ? { date: d, status: 'present', ...world.att[d] } : null),
    buildAttendanceLogForUser: () => ({}), readJSON: () => ({}), readLeaves: () => world.leaves,
    readCheckoutReviews: () => ({}), readMorningReviews: () => ({}), generatePeriodDays: () => world.pDays, getFinalizeKey: () => 'k',
    calcAnnualTax: () => 0,
  };
  ctx.BUSINESS_DAY_START_MINS = BUSINESS_DAY_START_MINS;
  vm.createContext(ctx);
  // The Set constant is not a function -- evaluate its real declaration line from server.js.
  const setLine = src.match(/^const COMPANY_TRIP_NO_CLAIM_TYPES = .*$/m)[0].replace(/^const /, '');
  vm.runInContext(setLine + '\n' + constLine(src, 'EARLY_LATE_RATE_KEYS') + '\n' + SERVER_FNS.map(n => extractFunction(src, n)).join('\n'), ctx);
  return ctx;
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}
const USER = { id: 1, role: 'user', salary: 24000 };
const world = over => ({ user: USER, leaves: [], pDays: [], att: {}, ...over });
const both = w => [['client', makeClient(w)], ['server', makeServer(w)]];

console.log('T4 rounding: 2 decimal places, half-up');
test('round2HalfUp both sides', () => {
  for (const [side, X] of both(world())) {
    assert.strictEqual(X.round2HalfUp(20 / 60), 0.33, side);
    assert.strictEqual(X.round2HalfUp(40 / 60), 0.67, side);
    assert.strictEqual(X.round2HalfUp(10 / 60), 0.17, side);
    assert.strictEqual(X.round2HalfUp(1.005), 1.01, side);
    assert.strictEqual(X.round2HalfUp(2.675), 2.68, side);
    assert.strictEqual(X.round2HalfUp(0.125), 0.13, side);
    assert.strictEqual(X.round2HalfUp(1.5), 1.5, side);
    assert.strictEqual(X.round2HalfUp('x'), 0, side);
  }
});
test('driver OT hours stored to 2dp: server POST/PUT and app.js submitDriverOT use round2HalfUp', () => {
  assert.ok(/otHours: round2HalfUp\(Number\(body\.otHours\) \|\| 0\)/.test(SERVER_SRC));
  assert.ok(/safeUpdates\.otHours = round2HalfUp\(/.test(SERVER_SRC));
  assert.ok(/const hm = \(hId, mId\) => round2HalfUp\(/.test(APP_SRC));
});

console.log('T2 office OT past midnight');
const THU = '2026-09-24', FRI = '2026-09-25';
test('duration: end before 05:30 is after midnight of the same work day', () => {
  for (const [side, X] of both(world())) {
    const d = (date, t) => X.deriveOfficeOtFromEndTime(date, t, SETTINGS).otHours;
    assert.strictEqual(d(THU, '20:30'), 3, side);
    assert.strictEqual(d(THU, '00:00'), 6.5, side);
    assert.strictEqual(d(THU, '01:00'), 7.5, side);
    assert.strictEqual(d(THU, '04:59'), 11.48, side);
    assert.strictEqual(d(THU, '05:00'), 11.5, side);    // 2026-10-02: still last night
    assert.strictEqual(d(THU, '05:29'), 11.98, side);
    assert.strictEqual(d(THU, '05:30'), 0, side);       // morning time -> not OT
    assert.strictEqual(d(THU, '17:30'), 0, side);
    assert.strictEqual(d(THU, '17:50'), 0.33, side);
    assert.strictEqual(d('2026-09-26', '20:00'), 0, side); // Saturday -> Holiday Work, not office OT
  }
});
test('rate: Friday OT running into Saturday keeps the start day rate (x1.5)', () => {
  for (const [side, X] of both(world())) {
    const r = X.deriveOfficeOtFromEndTime(FRI, '02:00', SETTINGS);
    assert.strictEqual(r.otMultiplier, 1.5, side);
    assert.strictEqual(r.otHours, 8.5, side);
    assert.strictEqual(r.otHours20 + r.otHours30, 0, side);
  }
});
test('scan window: OT end after midnight is checked against an after-midnight check-out', () => {
  const cases = [
    [{ checkIn: '08:00', checkOut: '02:00' }, '01:30', true],
    [{ checkIn: '08:00', checkOut: '02:00' }, '02:00', true],
    [{ checkIn: '08:00', checkOut: '02:00' }, '02:30', false],
    [{ checkIn: '08:00', checkOut: '23:00' }, '01:00', false],
    [{ checkIn: '08:00', checkOut: '23:00' }, '22:00', true],
    [{ checkIn: '08:00', checkOut: '01:00' }, '23:59', true],
  ];
  for (const [att, end, ok] of cases) {
    const w = world({ att: { [THU]: att } });
    const c = makeClient(w).scanWindowError(THU, null, end, 1);
    const s = makeServer(w).scanWindowError(USER, THU, null, end);
    assert.strictEqual(c === null, ok, `client ${att.checkOut} vs ${end}: ${c}`);
    assert.strictEqual(s === null, ok, `server ${att.checkOut} vs ${end}: ${s}`);
  }
});
console.log('T5 Holiday Work past midnight (2026-09-24)');
test('holidayWorkEndMins: end before 05:30 that is not after the start = after midnight', () => {
  for (const [side, X] of both(world())) {
    assert.strictEqual(X.holidayWorkEndMins('20:00', '01:00'), 25 * 60, side);
    assert.strictEqual(X.holidayWorkEndMins('08:30', '04:59'), 28 * 60 + 59, side);
    assert.strictEqual(X.holidayWorkEndMins('08:30', '17:30'), 17 * 60 + 30, side);
    assert.strictEqual(X.holidayWorkEndMins('03:00', '04:00'), 4 * 60, side);   // same early morning
    assert.strictEqual(X.holidayWorkEndMins('20:00', '05:00'), 29 * 60, side);  // 2026-10-02: still last night
    assert.ok(Number.isNaN(X.holidayWorkEndMins('20:00', '05:30')), side);      // 05:30 is morning, before start
    assert.ok(Number.isNaN(X.holidayWorkEndMins('10:00', '10:00')), side);
    assert.ok(Number.isNaN(X.holidayWorkEndMins('10:00', '09:00')), side);
  }
});
test('split: start-day rate, x3 after 17:30 through midnight, lunch only on the start day', () => {
  for (const [side, X] of both(world())) {
    const s = (a, b) => X.splitHolidayWorkOtMinutes(a, b, SETTINGS);
    assert.deepStrictEqual([s('20:00', '01:00').otHours20, s('20:00', '01:00').otHours30], [0, 5], side);
    assert.deepStrictEqual([s('08:30', '02:00').otHours20, s('08:30', '02:00').otHours30], [8, 8.5], side);
    assert.deepStrictEqual([s('10:00', '04:59').otHours20, s('10:00', '04:59').otHours30], [6.5, 11.48], side);
    assert.deepStrictEqual([s('08:30', '17:30').otHours20, s('08:30', '17:30').otHours30], [8, 0], side);
    assert.deepStrictEqual([s('20:00', '05:00').otHours20, s('20:00', '05:00').otHours30], [0, 9], side);
    assert.deepStrictEqual([s('20:00', '05:30').otHours20, s('20:00', '05:30').otHours30], [0, 0], side);
  }
});
// 2026-10-08 (owner): a shift that ENDS inside the lunch hour never took that lunch -- the person
// was working and then went home. Deducting it paid them nothing for the hour they worked through:
// ending at 12:00, 12:30 and 13:00 all came out at 3.5 hours, so the hour between 12:00 and 13:00
// was worked for free. The deduction now applies only when the shift runs past 13:00.
//
// The step at 13:00 is deliberate, not an oversight to be smoothed away later: someone who leaves
// at 13:00 worked 4.5 hours straight, while someone who stays to 13:30 and took the hour off
// worked 4.0. Longer at work is not more hours worked, and the pay follows the hours.
test('split: a shift that ends by 13:00 worked through lunch, so nothing is deducted', () => {
  for (const [side, X] of both(world())) {
    const h20 = (a, b) => X.splitHolidayWorkOtMinutes(a, b, SETTINGS).otHours20;
    // ends before lunch even starts -- nothing to deduct, unchanged
    assert.strictEqual(h20('08:30', '12:00'), 3.5, `${side} 08:30-12:00`);
    // ends INSIDE the lunch hour: was 3.5 (30 min taken away), now the full 4
    assert.strictEqual(h20('08:30', '12:30'), 4, `${side} 08:30-12:30`);
    // ends exactly at 13:00: was 3.5 (a whole hour taken away), now 4.5
    assert.strictEqual(h20('08:30', '13:00'), 4.5, `${side} 08:30-13:00`);
    // a short shift wholly inside the lunch hour still counts
    assert.strictEqual(h20('12:30', '13:00'), 0.5, `${side} 12:30-13:00`);
    assert.strictEqual(h20('11:00', '12:45'), 1.75, `${side} 11:00-12:45`);
    // past 13:00 the old behaviour stands -- the break is assumed taken
    assert.strictEqual(h20('08:30', '13:30'), 4, `${side} 08:30-13:30`);
    assert.strictEqual(h20('08:30', '17:30'), 8, `${side} 08:30-17:30`);
    assert.strictEqual(h20('08:30', '14:00'), 4.5, `${side} 08:30-14:00`);
  }
});
test('split: the drop after 13:00 is the rule working, not a bug to round away', () => {
  for (const [side, X] of both(world())) {
    const h20 = (a, b) => X.splitHolidayWorkOtMinutes(a, b, SETTINGS).otHours20;
    // 13:00 pays MORE than 13:30 on purpose: 4.5 hours worked straight through against 4.0 with
    // an hour off in the middle. If someone "fixes" this into a smooth curve, they are paying for
    // time spent on the premises rather than time worked.
    assert.ok(h20('08:30', '13:00') > h20('08:30', '13:30'), `${side} the step at 13:00 is gone`);
  }
});
test('scan window: an after-midnight Holiday Work end is checked against the real check-out', () => {
  const SAT = '2026-09-26';
  const cases = [[{ checkIn: '08:00', checkOut: '01:30' }, '01:00', true], [{ checkIn: '08:00', checkOut: '23:00' }, '01:00', false]];
  for (const [att, end, ok] of cases) {
    const w = world({ att: { [SAT]: att } });
    assert.strictEqual(makeClient(w).scanWindowError(SAT, '09:00', end, 1) === null, ok, `client ${att.checkOut}`);
    assert.strictEqual(makeServer(w).scanWindowError(USER, SAT, '09:00', end) === null, ok, `server ${att.checkOut}`);
  }
});
test('POST/PUT and the client form accept an after-midnight end (static)', () => {
  assert.strictEqual((SERVER_SRC.match(/!Number\.isFinite\(holidayWorkEndMins\(/g) || []).length, 2, 'server POST + PUT');
  assert.ok(/!Number\.isFinite\(holidayWorkEndMins\(workStartTime, workEndTime\)\)/.test(APP_SRC), 'client submitHolidayWork');
});

// 2026-09-24 (review fix 5): the after-midnight rule only for a start at/after 05:00; 20 h cap.
test('holidayWorkEndMins: start before 05:30 never wraps; 04:00-03:00 and 00:00-00:00 refused; 18:00-02:00 ok', () => {
  for (const [side, X] of both(world())) {
    assert.ok(Number.isNaN(X.holidayWorkEndMins('04:00', '03:00')), side);
    assert.ok(Number.isNaN(X.holidayWorkEndMins('00:00', '00:00')), side);
    assert.ok(Number.isNaN(X.holidayWorkEndMins('04:59', '04:00')), side);
    assert.strictEqual(X.holidayWorkEndMins('18:00', '02:00'), 26 * 60, side);
    assert.ok(Number.isNaN(X.holidayWorkEndMins('05:00', '04:00')), side);     // 2026-10-02: 05:00 starts before the day
    assert.strictEqual(X.holidayWorkEndMins('05:30', '04:00'), 28 * 60, side); // 22.5 h -> refused by the cap
    assert.strictEqual(X.holidayWorkTooLong('18:00', '02:00'), false, side);
    assert.strictEqual(X.holidayWorkTooLong('05:30', '04:00'), true, side);
    assert.strictEqual(X.holidayWorkTooLong('06:00', '02:00'), false, side); // exactly 20 h
    assert.strictEqual(X.holidayWorkTooLong('06:00', '02:01'), true, side);
    assert.strictEqual(X.holidayWorkTooLong('04:00', '03:00'), false, side); // already invalid, not "too long"
  }
  assert.strictEqual((SERVER_SRC.match(/if \(holidayWorkTooLong\(/g) || []).length, 2, 'server POST + PUT refuse');
  assert.ok(/if \(holidayWorkTooLong\(workStartTime, workEndTime\)\)/.test(APP_SRC), 'client submitHolidayWork refuses');
});

// 2026-09-24 (review fix 2): a Late Night check-out after midnight is the x2 tier, not x1.
test('lateNightPoints both sides: before 05:00 = after midnight', () => {
  for (const [side, X] of both(world())) {
    assert.strictEqual(X.lateNightPoints('19:30', 20), 1, side);
    assert.strictEqual(X.lateNightPoints('20:00', 20), 2, side);
    assert.strictEqual(X.lateNightPoints('23:59', 20), 2, side);
    assert.strictEqual(X.lateNightPoints('00:00', 20), 2, side);
    assert.strictEqual(X.lateNightPoints('01:30', 20), 2, side);
    assert.strictEqual(X.lateNightPoints('04:59', 20), 2, side);
    assert.strictEqual(X.lateNightPoints('01:30', 26), 1, side); // x2 from 02:00 (26 h)
  }
  assert.ok(!/parseInt\(\s*(d|row)\.lateOut/.test(APP_SRC), 'no parseInt(lateOut) tier decision left in app.js');
  assert.ok(!/parseInt\(\s*d\.lateOut/.test(SERVER_SRC), 'none left in server.js');
});
test('computePayroll: device check-out at 01:30 pays Late Night x2 on both engines', () => {
  const pDays = [{ date: '2026-11-26', status: 'present', checkIn: '08:20', checkOut: '01:30', checkInSource: 'device',
    checkOutSource: 'device', lateOut: '01:30', lateApproved: true }];
  const w = world({ pDays });
  const start = new Date('2026-11-21T12:00:00'), end = new Date('2026-12-20T12:00:00');
  const c = makeClient(w).computePayroll(w.user, start, end, 1);
  const s = makeServer(w).computePayroll(w.user, start, end, 1);
  for (const [side, r] of [['client', c], ['server', s]]) {
    assert.strictEqual(r.lateNightCount, 2, `${side} lateNightCount`);
    // 888 is SETTINGS.allowanceRoleRates.byRole.user.lateNight2, not the central 200: asserting it
    // on BOTH sides is what proves the two engines read the role rate the same way. An engine that
    // bypassed the reader -- under any holder name or any read syntax -- would answer 200 here.
    assert.strictEqual(r.allowance2, 888, `${side} Late Night x2 money at the role rate`);
  }
});

console.log('T1 Company Trip: no allowance of any kind');
test('companyTripDateInRange both sides', () => {
  for (const [side, X] of both(world())) {
    assert.strictEqual(X.companyTripDateInRange('2026-11-20', '2026-11-30'), '2026-11-27', side);
    assert.strictEqual(X.companyTripDateInRange('2026-11-28', '2026-11-28'), '2026-11-28', side);
    assert.strictEqual(X.companyTripDateInRange('2026-11-29', '2026-12-05'), null, side);
    assert.strictEqual(X.companyTripDateInRange('2026-11-28'), '2026-11-28', side);
  }
});
test('server refuses abroad ranges, holiday work and early morning on a trip day', () => {
  const S = makeServer(world());
  assert.strictEqual(S.isCompanyTripClaimBlocked('abroad', '2026-11-25', null, '2026-11-30'), true);
  assert.strictEqual(S.isCompanyTripClaimBlocked('abroad', '2026-11-29', null, '2026-12-02'), false);
  assert.strictEqual(S.isCompanyTripClaimBlocked('holiday-work', '2026-11-28'), true);
  assert.strictEqual(S.isCompanyTripClaimBlocked('early-morning', '2026-11-27'), true);
  assert.strictEqual(S.isCompanyTripClaimBlocked('annual', '2026-11-27'), false);
  assert.ok(/Abroad/.test(S.companyTripNoClaimMessage('abroad')));
});
test('client Holiday Work gate says company-trip on a trip Saturday', () => {
  const w = world({ att: { '2026-11-28': { checkIn: '09:00', checkOut: '17:00' } } });
  assert.strictEqual(makeClient(w).canSubmitHolidayWorkForDate('2026-11-28', 1).reason, 'company-trip');
});
test('annual-leave credit: holiday work on a later-declared trip day earns nothing', () => {
  const hwAL = (id, date) => ({ id, userId: 1, type: 'holiday-work', compensationMode: 'annual-leave', status: 'approved', dateFrom: date, days: 1 });
  const w = world({ leaves: [hwAL(1, '2026-11-28'), hwAL(2, '2026-11-29')] });
  assert.strictEqual(makeClient(w).getApprovedHolidayWorkDays(2026, 1), 1);
  assert.strictEqual(makeServer(w).getApprovedHolidayWorkAnnualLeaveDays(w.leaves, 1, 2026), 1);
});

// One pay period touching the trip days. Only the non-trip claims may pay.
function payrollWorld() {
  const day = (date, extra) => ({ date, status: 'present', checkIn: '08:20', checkOut: '17:40', checkInSource: 'web', checkOutSource: 'web', ...extra });
  const pDays = [
    day('2026-11-26'),
    day('2026-11-27', { status: 'company-trip', checkIn: '06:00', checkInSource: 'device' }),
    day('2026-11-28', { status: 'company-trip', isWeekend: true }),
    day('2026-11-29', { status: 'weekend', isWeekend: true }),
  ];
  const L = (id, o) => ({ id, userId: 1, status: 'approved', dateTo: o.dateFrom, ...o });
  const leaves = [
    L(1, { type: 'early-morning', dateFrom: '2026-11-26', earlyMorningTier: 1 }),
    L(2, { type: 'early-morning', dateFrom: '2026-11-27', earlyMorningTier: 2 }), // approved, then trip declared
    L(3, { type: 'ot', dateFrom: '2026-11-26', otHours: 2, otMultiplier: 1.5 }),
    // 2026-10-16 (owner): holiday transport needs an upcountry location, so the two paid Holiday
    // Work records below carry one -- otherwise their transport is 0 and this case would be
    // asserting the absence of money for the wrong reason.
    L(4, { type: 'ot', dateFrom: '2026-11-27', otHours: 3, otMultiplier: 1.5 }),
    L(5, { type: 'holiday-work', compensationMode: 'paid', dateFrom: '2026-11-28', otHours20: 8, otHours30: 0, locations: [{ name: 'ระยอง' }] }),
    L(6, { type: 'holiday-work', compensationMode: 'paid', dateFrom: '2026-11-29', otHours20: 2, otHours30: 1, locations: [{ name: 'ระยอง' }] }),
    L(7, { type: 'personal-car', dateFrom: '2026-11-27', personalCarRate: 1000 }),
  ];
  return world({ leaves, pDays, user: { ...USER, personalCarEligible: true } });
}
test('computePayroll: trip-day early morning / OT / HW / personal car pay nothing, both engines agree', () => {
  const w = payrollWorld();
  const start = new Date('2026-11-21T12:00:00'), end = new Date('2026-12-20T12:00:00');
  const c = makeClient(w).computePayroll(w.user, start, end, 1);
  const s = makeServer(w).computePayroll(w.user, start, end, 1);
  const hourly = 24000 / 30 / 8; // 100
  for (const [side, r] of [['client', c], ['server', s]]) {
    assert.strictEqual(r.earlyCount, 1, `${side} earlyCount`);
    // 555 is the role rate for USER.role, not the central 240 -- see the Late Night x2 test above.
    assert.strictEqual(r.allowance2, 555, `${side} early money at the role rate`);
    assert.strictEqual(r.otTotalHours, 2 + 3, `${side} OT hours (office 2 + HW 3)`);
    assert.strictEqual(r.otAmount, Math.round(hourly * 1.5 * 2) + Math.round(hourly * 2 * 2) + Math.round(hourly * 3 * 1), `${side} OT amount`);
    assert.strictEqual(r.holidayTransportTotal, 500, `${side} transport (one HW day)`);
    assert.strictEqual(r.personalCarTotal, 0, `${side} personal car`);
  }
  assert.strictEqual(c.grossIncome, s.grossIncome);
  assert.strictEqual(c.holidayWorkOtCount, 1, 'client HW OT count for the payslip OT tile');
});

// 2026-12-03: วัน abroad ไม่จ่ายอะไรเลย (เจ้าของ 2026-11-25) -- รันตัวคำนวณจริงทั้งสองเครื่องยนต์
//
// ก่อนหน้านี้กฎนี้ถูกตรึงด้วยการจับข้อความในซอร์สเท่านั้น (tests/abroad-no-claims.test.js หัวข้อ T2)
// เพราะโน้ตเดิมเชื่อว่า computePayroll ใหญ่เกินกว่าจะยกมารันในแซนด์บ็อกซ์ -- ซึ่งไม่จริง ไฟล์นี้
// รันมันอยู่แล้ว การจับข้อความพิสูจน์ได้แค่ว่า "มีบรรทัดนั้นอยู่" ไม่ได้พิสูจน์ว่าเงินออกเท่าไร
// (memory feedback_attendance_text_matching_is_not_coverage.md)
//
// ใบทั้งหมดในโลกนี้ status 'approved' = ใบที่ถูกอนุมัติไว้ "ก่อน" ทริปถูกอนุมัติ ด่านตอนยื่น
// ไม่ได้แตะมันเลย ⇒ ถ้าตัวคำนวณไม่กรอง เงินยังออกอยู่
// วันที่ต้องอยู่นอก TRIPS ข้างบน (วัน Company Trip ของ harness นี้) ไม่งั้นทุกอย่างถูกกันด้วยกฎ
// Company Trip แล้วทุก assert ข้างล่างเขียวโดยไม่ได้วัดกฎ abroad เลย -- เสียรอบกับกับดักนี้แล้ว
// 1 ครั้ง 2026-12-03 (memory feedback_attendance_measurement_traps.md) ⇒ มียามตรึงไว้ท้ายบล็อกนี้
const ABROAD_DAY = '2026-12-03';   // พฤหัส -- วันทำงานปกติ ไม่ใช่วันหยุด ไม่ใช่วัน Company Trip
const ABROAD_SAT = '2026-12-05';   // เสาร์ -- ใช้ทดสอบ Holiday Work บนวัน abroad
const CONTROL_DAY = '2026-12-02';  // พุธ -- เคสควบคุม ต้องมีเงินออก ไม่งั้นการวัดไม่มีความหมาย

test('โลกทดสอบ abroad ต้องไม่ทับวัน Company Trip ของ harness นี้', () => {
  for (const d of [ABROAD_DAY, ABROAD_SAT, CONTROL_DAY]) {
    assert.ok(!TRIPS.includes(d), `${d} เป็นวัน Company Trip ด้วย ⇒ เคส abroad ข้างล่างวัดกฎผิดตัว`);
  }
});
function abroadPayrollWorld() {
  const day = (date, extra) => ({ date, status: 'present', checkIn: '08:20', checkOut: '17:40', checkInSource: 'web', checkOutSource: 'web', ...extra });
  const pDays = [
    day(CONTROL_DAY),
    day(ABROAD_DAY, { status: 'abroad' }),
    day(ABROAD_SAT, { status: 'abroad', isWeekend: true }),
  ];
  const L = (id, o) => ({ id, userId: 1, status: 'approved', dateTo: o.dateFrom, ...o });
  const leaves = [
    L(1, { type: 'early-morning', dateFrom: CONTROL_DAY, earlyMorningTier: 1 }),
    L(2, { type: 'early-morning', dateFrom: ABROAD_DAY, earlyMorningTier: 2 }),
    L(3, { type: 'ot', dateFrom: CONTROL_DAY, otHours: 2, otMultiplier: 1.5 }),
    L(4, { type: 'ot', dateFrom: ABROAD_DAY, otHours: 3, otMultiplier: 1.5 }),
    // locations ใส่ไว้เพื่อให้ "ไม่ได้ค่าเดินทาง" เป็นเพราะวัน abroad จริงๆ ไม่ใช่เพราะไม่มี
    // upcountry (เจ้าของ 2026-10-16: ค่าเดินทาง Holiday Work ต้องมี upcountry)
    L(5, { type: 'holiday-work', compensationMode: 'paid', dateFrom: ABROAD_SAT, otHours20: 8, otHours30: 0, locations: [{ name: 'ระยอง' }] }),
  ];
  return world({ leaves, pDays });
}
const ABROAD_START = new Date('2026-11-21T12:00:00'), ABROAD_END = new Date('2026-12-20T12:00:00');

test('computePayroll: วัน abroad ไม่จ่าย OT / Holiday Work / Early Morning -- รันจริงทั้งสองเครื่องยนต์', () => {
  const w = abroadPayrollWorld();
  const c = makeClient(w).computePayroll(w.user, ABROAD_START, ABROAD_END, 1);
  const s = makeServer(w).computePayroll(w.user, ABROAD_START, ABROAD_END, 1);
  const hourly = 24000 / 30 / 8; // 100
  for (const [side, r] of [['client', c], ['server', s]]) {
    // เคสควบคุม: ใบของวันปกติในงวดเดียวกันต้องจ่าย ไม่งั้น 0 ข้างล่างไม่ได้พิสูจน์อะไร
    assert.strictEqual(r.earlyCount, 1, `${side}: Early Morning ของวันปกติต้องยังจ่าย (เคสควบคุม)`);
    assert.strictEqual(r.allowance2, 555, `${side}: เงิน Early Morning วันปกติที่อัตราของ role`);
    assert.strictEqual(r.otTotalHours, 2, `${side}: ชั่วโมง OT -- มีแต่ของวันปกติ 2 ชม. ไม่มี 3 ชม. ของวัน abroad และไม่มี 8 ชม. ของ Holiday Work`);
    assert.strictEqual(r.otAmount, Math.round(hourly * 1.5 * 2), `${side}: เงิน OT -- มีแต่ของวันปกติ`);
    assert.strictEqual(r.holidayTransportTotal, 0, `${side}: ค่าเดินทาง Holiday Work บนวัน abroad ต้องเป็น 0`);
    assert.strictEqual(r.upcountryCount, 0, `${side}: upcountry ของ Holiday Work บนวัน abroad ต้องไม่ถูกนับ`);
  }
  assert.strictEqual(c.grossIncome, s.grossIncome, 'สองเครื่องยนต์ต้องได้รายได้รวมเท่ากัน');
});

// ยามของยามข้างบน: ถอดตัวกรอง abroad ออกจากซอร์ส "ในหน่วยความจำ" แล้วรันโลกเดิมซ้ำ ต้องเห็นเงินโผล่
// ถ้าเทสต์นี้ไม่แดงตอนก่อกวน แปลว่าเทสต์ข้างบนไม่ได้วัดอะไร (ไฟล์จริงไม่ถูกแตะเลย)
function stripAbroadFilter(src, declName) {
  const i = src.indexOf('const ' + declName + ' = ');
  assert.ok(i > -1, `ไม่เจอ ${declName} -- เปลี่ยนรูปแล้ว ชี้เทสต์ใหม่`);
  const end = src.indexOf(') : [];', i);
  assert.ok(end > i, `${declName} เปลี่ยนรูป -- ชี้เทสต์ใหม่`);
  const block = src.slice(i, end);
  const cut = block.replace(/&&\s*\n\s*!abroadDates\.has\(l\.dateFrom\)/, '');
  assert.notStrictEqual(cut, block, `${declName}: ไม่เจอตัวกรอง abroad ที่จะถอด -- ตัวกรองหายไปแล้วหรือเปลี่ยนรูป`);
  return src.slice(0, i) + cut + src.slice(end);
}

test('ยามของยาม: ถอดตัวกรอง abroad ออกจาก approvedOTs แล้วชั่วโมง OT ของวัน abroad ต้องกลับมา', () => {
  const w = abroadPayrollWorld();
  const sides = [
    ['client', makeClient(w, stripAbroadFilter(APP_SRC, 'approvedOTs'))],
    ['server', makeServer(w, stripAbroadFilter(SERVER_SRC, 'approvedOTs'))],
  ];
  for (const [side, X] of sides) {
    const r = X.computePayroll(w.user, ABROAD_START, ABROAD_END, 1);
    assert.strictEqual(r.otTotalHours, 2 + 3,
      `${side}: ซอร์สที่ถอดตัวกรองแล้วต้องจ่าย OT ของวัน abroad ด้วย -- ถ้าไม่ แปลว่าเทสต์ข้างบนวัดผิดที่`);
  }
});

// 2026-12-03 (เจ้าของสั่ง "อุดช่องนั้น"): วัน abroad ไม่จ่าย long-distance / personal-car และ
// ไม่นับ upcountry ที่มาจากธงบน pDays ด้วย
//
// ที่มา: ด่านตอน "ยื่น" (ABROAD_NO_CLAIM_TYPES) บล็อกครบ 7 ชนิดมาตั้งแต่ 2026-09-21 แต่ตัวกรอง
// *ย้อนหลัง* ใน computePayroll มีแค่ 'ot', 'holiday-work', 'early-morning' และ upcountry ของ
// Holiday Work ⇒ ใบสามชนิดนี้ที่ถูกอนุมัติไว้ *ก่อน* ทริปถูกอนุมัติ ยังอยู่ในระบบและยัง approved
// ด่านตอนยื่นไม่ได้แตะมันเลย เงินจึงยังออก -- เหตุผลเดียวกับที่ทำให้ต้องเพิ่มตัวกรองสองตัวแรก
// เมื่อ 2026-11-25 เป๊ะ · พบตอนไปพิสูจน์งาน abroad เมื่อ 2026-12-03 ด้วยการรันของจริง
// ทั้งสองเครื่องยนต์ (ก่อนอุด: วัน abroad ได้ personal-car 1,000 · long-distance 300 ·
// upcountry 1 เท่ากับวันปกติเป๊ะ) แล้วเจ้าของสั่งให้อุด
//
// วัน abroad กับวันควบคุมเป็น "วันเดียวกัน" ต่างกันแค่ d.status ตัวเดียว -- เป็นวิธีเดียวที่แยกได้ว่า
// ตัวเลขที่เห็นมาจากกฎ abroad หรือมาจากอย่างอื่น (วันต่างกันมีกฎอื่นเข้ามาเกี่ยวทันที) · และเคส
// ควบคุมคือเขี้ยวของเทสต์นี้: ถ้าเครื่องยนต์เลิกจ่ายสามรายการนี้ทั้งหมด ฝั่ง 'present' จะแดงทันที
// ไม่ปล่อยให้ 0 ของฝั่ง abroad ผ่านไปเพราะเหตุผลผิด
test('วัน abroad ไม่จ่าย long-distance / personal-car / upcountry ของ pDays (เจ้าของสั่ง 2026-12-03)', () => {
  const L = (id, o) => ({ id, userId: 1, status: 'approved', dateTo: o.dateFrom, ...o });
  const gapWorld = status => world({
    user: { ...USER, personalCarEligible: true },
    pDays: [{ date: ABROAD_DAY, status, upcountry: true, checkIn: '08:20', checkOut: '17:40', checkInSource: 'web', checkOutSource: 'web' }],
    leaves: [
      L(1, { type: 'personal-car', dateFrom: ABROAD_DAY, personalCarRate: 1000 }),
      L(2, { type: 'long-distance', dateFrom: ABROAD_DAY, longDistanceAllowance: 300 }),
    ],
  });
  const money = (status, make) => {
    const w = gapWorld(status);
    const r = make(w).computePayroll(w.user, ABROAD_START, ABROAD_END, 1);
    return { pc: r.personalCarTotal, ld: r.longDistanceTotal, up: r.upcountryCount };
  };
  for (const [side, make] of [['client', makeClient], ['server', makeServer]]) {
    assert.deepStrictEqual(money('abroad', make), { pc: 0, ld: 0, up: 0 },
      `${side}: วัน abroad ต้องไม่จ่ายสามรายการนี้เลย`);
    // เคสควบคุม: วันเดียวกันที่ไม่ใช่ abroad ต้องยังจ่ายเต็ม ไม่งั้น 0 ข้างบนไม่ได้พิสูจน์อะไร
    assert.deepStrictEqual(money('present', make), { pc: 1000, ld: 300, up: 1 },
      `${side}: วันปกติต้องยังจ่ายเหมือนเดิม (เคสควบคุม)`);
  }
  const grossOf = make => {
    const w = gapWorld('abroad');
    return make(w).computePayroll(w.user, ABROAD_START, ABROAD_END, 1).grossIncome;
  };
  assert.strictEqual(grossOf(makeClient), grossOf(makeServer),
    'สองเครื่องยนต์ต้องได้รายได้รวมของวัน abroad เท่ากัน');
});

console.log('T3 Holiday Work OT record filter');
test('isHolidayWorkOtRecord both sides', () => {
  for (const [side, X] of both(world())) {
    const hw = o => ({ type: 'holiday-work', status: 'approved', compensationMode: 'paid', otHours20: 1, ...o });
    assert.strictEqual(X.isHolidayWorkOtRecord(hw()), true, side);
    assert.strictEqual(X.isHolidayWorkOtRecord(hw({ compensationMode: 'annual-leave', otHours20: 0 })), false, side);
    assert.strictEqual(X.isHolidayWorkOtRecord(hw({ status: 'pending-md' })), false, side);
    assert.strictEqual(X.isHolidayWorkOtRecord(hw({ otHours20: 0, otHours30: 0 })), false, side);
  }
});

console.log('T4b money rounding (owner 2026-09-24): OT/tax 2 dp half-up, PVD 1 dp half-up, SSO whole baht');
test('round1HalfUp both sides', () => {
  for (const [side, X] of both(world())) {
    assert.strictEqual(X.round1HalfUp(123.45), 123.5, side);
    assert.strictEqual(X.round1HalfUp(123.44), 123.4, side);
    assert.strictEqual(X.round1HalfUp(0.05), 0.1, side);
    assert.strictEqual(X.round1HalfUp(1234.55), 1234.6, side);
    assert.strictEqual(X.round1HalfUp(1200), 1200, side);
    assert.strictEqual(X.round2HalfUp(1.005), 1.01, side);
    assert.strictEqual(X.round2HalfUp(2.675), 2.68, side);
  }
});
// 2026-09-24 (owner, round 7): OT is paid from the TOTAL hours per multiplier, rounded once.
test('OT pay: hours summed per multiplier, each bucket rounded once (both sides)', () => {
  const hourly = 24123 / 30 / 8; // 100.5125
  for (const [side, X] of both(world())) {
    const b = {};
    // Three 0.33 h x1.5 records: per record 49.7536875 -> 49.75 each = 149.25 (old rule);
    // total 0.99 h -> 149.2610625 -> 149.26 (owner rule). The two rules differ by 0.01.
    X.accumulateApprovedOtHours({ otHours: 0.33, otMultiplier: 1.5 }, b);
    X.accumulateApprovedOtHours({ otHours: 0.33, otMultiplier: 1.5 }, b);
    X.accumulateApprovedOtHours({ otHours: 0.33, otMultiplier: 1.5 }, b);
    X.accumulateApprovedOtHours({ otHours20: 1, otHours30: 0.5 }, b); // 201.025 -> 201.03 ; 150.76875 -> 150.77
    assert.deepStrictEqual({ ...b }, { '1.5': 0.99, 2: 1, 3: 0.5 }, `${side} buckets`);
    const r = X.otPayFromHourBuckets(b, hourly);
    assert.strictEqual(r.ot15Amount, 149.26, `${side} x1.5 rounded once (per record would be 149.25)`);
    assert.strictEqual(r.ot15Hours, 0.99, `${side} x1.5 hours`);
    assert.strictEqual(r.ot20Amount, 201.03, `${side} x2`);
    assert.strictEqual(r.ot30Amount, 150.77, `${side} x3`);
    assert.strictEqual(r.otAmount, 501.06, `${side} total = sum of bucket amounts (per record: 501.05)`);
    assert.strictEqual(r.otTotalHours, 2.49, `${side} total hours`);
    const n = {};
    X.accumulateApprovedOtHours({ otHours: 0.1, otMultiplier: 1.5 }, n);
    X.accumulateApprovedOtHours({ otHours: 0.2, otMultiplier: 1.5 }, n);
    assert.strictEqual(n['1.5'], 0.3, `${side} 0.1 + 0.2 h has no float noise`);
    const z = {};
    X.accumulateApprovedOtHours({ otHours: 0, otMultiplier: 1.5 }, z);
    X.accumulateApprovedOtHours({ otHours: -2, otMultiplier: 1.5 }, z);
    assert.deepStrictEqual({ ...z }, {}, `${side} zero/negative hours create no bucket`);
  }
  const C = makeClient(world());
  assert.strictEqual(C.otPayAmountFromLeave({ otHours: 1, otMultiplier: 1.5 }, hourly), 150.77, 'on-screen estimate');
  assert.strictEqual(C.otPayAmountFromLeave({ otHours20: 1, otHours30: 0.5 }, hourly), 351.8, 'on-screen estimate HW');
});
test('computePayroll: PVD 1 dp, driver guaranteed-OT top-up 2 dp, gross parity', () => {
  const driver = { id: 1, role: 'driver', salary: 24691, pvdRate: 5, guaranteedOT: 10 };
  const w = world({ user: driver, leaves: [
    { id: 1, userId: 1, type: 'ot', isDriverOT: true, status: 'approved', dateFrom: '2026-11-24', dateTo: '2026-11-24', otHours: 1.33, otMultiplier: 1.5 },
  ], pDays: [{ date: '2026-11-24', status: 'present', checkIn: '08:00', checkOut: '19:00' }] });
  const start = new Date('2026-11-21T12:00:00'), end = new Date('2026-12-20T12:00:00');
  const hourly = 24691 / 30 / 8; // 102.879166...
  // 2026-09-24 (round 7): the guaranteed floor lifts the x1.5 bucket to 10 h, paid once.
  const expOt = hourly * 1.5 * 10;
  const out = [];
  for (const [side, X] of both(w)) {
    const r = X.computePayroll(driver, start, end, 1);
    assert.strictEqual(r.pvd, 1234.6, `${side} PVD 1234.55 -> 1234.6`);
    assert.strictEqual(r.ssf, 875, `${side} SSO unchanged (whole baht, capped)`);
    assert.strictEqual(r.ot15Amount, Math.round(expOt * 100) / 100, `${side} OT + top-up`);
    assert.strictEqual(r.grossIncome, Math.round(r.grossIncome * 100) / 100, `${side} gross has no float noise`);
    out.push(r);
  }
  assert.strictEqual(out[0].grossIncome, out[1].grossIncome);
  assert.strictEqual(out[0].autoPit, out[1].autoPit);
});
test('calcAnnualTax: 2 dp half-up both sides', () => {
  const brackets = [{ upTo: 150000, rate: 0 }, { upTo: 300000, rate: 5 }, { upTo: Infinity, rate: 10 }];
  const S = { ...SETTINGS, tax: { ...SETTINGS.tax, brackets } };
  const cCtx = { APP_SETTINGS: S }; vm.createContext(cCtx);
  vm.runInContext(extractFunction(APP_SRC, 'round2HalfUp') + '\n' + extractFunction(APP_SRC, 'calcAnnualTax'), cCtx);
  const sCtx = { getAppSettings: () => S }; vm.createContext(sCtx);
  vm.runInContext(extractFunction(SERVER_SRC, 'round2HalfUp') + '\n' + extractFunction(SERVER_SRC, 'calcAnnualTax'), sCtx);
  for (const [side, X] of [['client', cCtx], ['server', sCtx]]) {
    assert.strictEqual(X.calcAnnualTax(162345.67), 617.28, side);   // 12345.67 x 5% = 617.2835
    assert.strictEqual(X.calcAnnualTax(150100.1), 5.01, side);      // 100.1 x 5% = 5.005 -> 5.01
    assert.strictEqual(X.calcAnnualTax(310000.05), 8500.01, side);  // 7500 + 10000.05 x 10% = 8500.005
    assert.strictEqual(X.calcAnnualTax(100000), 0, side);
  }
  assert.ok(/const autoPit = round2HalfUp\(calcAnnualTax\(annualTaxable\) \/ 12\);/.test(APP_SRC));
  assert.ok(/const autoPit = round2HalfUp\(calcAnnualTax\(annualTaxable\) \/ 12\);/.test(SERVER_SRC));
});
test('50 Tawi: no whole-baht rounding left (xlsx cells, server totals, client page)', () => {
  const X = fs.readFileSync(path.join(ROOT, 'attendance-server/backend/tawi50Xlsx.js'), 'utf8');
  assert.ok(!/Math\.round\(amounts\./.test(X), 'tawi50Xlsx.js still rounds to whole baht');
  ['grossIncome', 'pit', 'pvd', 'sso'].forEach(k => assert.ok(X.includes(`money2(amounts.${k})`), k));
  assert.ok(/d\.totalGross = round2HalfUp\(d\.totalGross\)/.test(SERVER_SRC));
  assert.ok(/d\.totalGross = round2HalfUp\(d\.totalGross\)/.test(APP_SRC));
  assert.ok(!/TAWI50_OVERRIDES\[key\]\[field\] = parseInt/.test(APP_SRC), 'override input truncates satang');
  assert.ok(/round2HalfUp\(x\) === x/.test(SERVER_SRC), 'server accepts 2 dp overrides');
});


// ---------------------------------------------------------------------------
// 2026-12-11 (เจ้าของสั่ง): การันตี OT ของคนขับต้องนับชั่วโมง x2/x3 เข้าโควตาด้วย
//
// ของเดิม: โควตา (user.guaranteedOT) เป็นพื้นของ "ชั่วโมงใน bucket x1.5" เท่านั้น
// => ชั่วโมง x2/x3 ไม่ถูกนับเข้าโควตา และถูกจ่ายทับบนโควตาเต็มจำนวน
// ที่เจ้าของสั่ง 2026-12-11: "ต้องการให้ชั่วโมงของ x2 x3 มาหักด้วย และจะจ่ายแค่ส่วนต่างเท่านั้น
// ... และเมื่อเกิน 100 ชั่วโมงแล้ว x1.5 x2 x3 จะจ่ายตามชั่วโมงจริง"
// => กฎใหม่ยุบเป็นบรรทัดเดียว: ชั่วโมงที่ขาด = max(0, โควตา - (ชม.x1.5 + ชม.x2 + ชม.x3))
//    แล้วบวกชั่วโมงที่ขาดนั้นเข้า bucket x1.5
// ผลที่เจ้าของยืนยันเอง (ฐาน 100 บาท/ชม.): ชั่วโมง x2 ที่อยู่ในโควตาได้ส่วนต่าง 50 (200-150)
// และ x3 ได้ส่วนต่าง 150 (300-150) ส่วนตอนรวมเกินโควตาแล้วจ่ายตามจริงทุก bucket
// เงินเดือน 24000 => 24000/30/8 = 100 บาท/ชม. พอดี เลขในเคสจึงตรงกับตัวอย่างที่เจ้าของให้มา
const GDRIVER = { id: 1, role: 'driver', salary: 24000, guaranteedOT: 100 };
const GSTART = new Date('2026-11-21T12:00:00'), GEND = new Date('2026-12-20T12:00:00');
// x1.5 มาจากใบ OT คนขับ ส่วน x2/x3 มาจากใบทำงานวันหยุดโหมดรับเงิน -- ต้องคนละวัน เพราะวันที่มี
// ใบทำงานวันหยุดแบบรับเงินจะกลืน OT ออฟฟิศของวันนั้นไป (paidHolidayWorkDates)
const gWorld = (h15, h20, h30, user = GDRIVER) => world({
  user,
  leaves: [
    { id: 1, userId: 1, type: 'ot', isDriverOT: true, status: 'approved',
      dateFrom: '2026-11-24', dateTo: '2026-11-24', otHours: h15, otMultiplier: 1.5 },
    { id: 2, userId: 1, type: 'holiday-work', status: 'approved', compensationMode: 'paid',
      dateFrom: '2026-11-25', dateTo: '2026-11-25', otHours20: h20, otHours30: h30 },
  ],
  pDays: [{ date: '2026-11-24', status: 'present', checkIn: '08:00', checkOut: '19:00' },
          { date: '2026-11-25', status: 'holiday', checkIn: '08:00', checkOut: '19:00' }],
});
const gOt = (X, h15, h20, h30, user) => X.computePayroll(user || GDRIVER, GSTART, GEND, 1).otAmount;

test('การันตี OT คนขับ: ชั่วโมง x2/x3 นับเข้าโควตา จ่ายเฉพาะส่วนต่าง (เจ้าของสั่ง 2026-12-11)', () => {
  for (const [side, X] of both(gWorld(60, 20, 10))) {
    // รวม 90 ชม. ขาดโควตา 10 ชม. => x1.5 เป็น 70, x2 = 20, x3 = 10
    // 70*150 + 20*200 + 10*300 = 10500 + 4000 + 3000
    assert.strictEqual(gOt(X, 60, 20, 10), 17500,
      `${side} ขาดโควตา 10 ชม.: เติมที่อัตรา x1.5 ไม่ใช่ยก x1.5 เป็น 100 ชม.`);
  }
});

test('การันตี OT คนขับ: ส่วนต่างของ x2 = 50 และ x3 = 150 ต่อชั่วโมง', () => {
  for (const [side, X] of both(gWorld(60, 21, 10))) {
    assert.strictEqual(gOt(X, 60, 21, 10), 17550, `${side} x2 เพิ่ม 1 ชม. ในโควตา = +50`);
  }
  for (const [side, X] of both(gWorld(60, 20, 11))) {
    assert.strictEqual(gOt(X, 60, 20, 11), 17650, `${side} x3 เพิ่ม 1 ชม. ในโควตา = +150`);
  }
});

test('การันตี OT คนขับ: รวมเกินโควตาแล้วจ่ายตามชั่วโมงจริงทุก bucket', () => {
  for (const [side, X] of both(gWorld(80, 30, 10))) {
    // รวม 120 ชม. => ไม่มีการเติม: 80*150 + 30*200 + 10*300 = 12000 + 6000 + 3000
    assert.strictEqual(gOt(X, 80, 30, 10), 21000, `${side} เกินโควตา: ห้ามยก x1.5 ขึ้นไปถึง 100`);
  }
});

test('การันตี OT คนขับ: รวมพอดี 100 ชม. จ่ายตามจริง ไม่มีรอยต่อ', () => {
  for (const [side, X] of both(gWorld(50, 50, 0))) {
    // 50*150 + 50*200 = 7500 + 10000
    assert.strictEqual(gOt(X, 50, 50, 0), 17500, `${side} ที่ 100 ชม.พอดี เท่ากับจ่ายตามจริง`);
  }
});

test('การันตี OT คนขับ: ไม่มี x2/x3 เลย ผลเท่าเดิมทุกบาท (กันพฤติกรรมเดิมพัง)', () => {
  for (const [side, X] of both(gWorld(40, 0, 0))) {
    // ยกเป็น 100 ชม. เหมือนเดิม: 100*150
    assert.strictEqual(gOt(X, 40, 0, 0), 15000, `${side} โควตายังเป็นพื้นเมื่อมีแต่ x1.5`);
  }
});

test('การันตี OT: ไม่ใช่คนขับ ไม่มีพื้นโควตา แม้ช่องจะมีเลขค้างอยู่', () => {
  const nd = { id: 1, role: 'user', salary: 24000, guaranteedOT: 100 };
  for (const [side, X] of both(gWorld(10, 0, 0, nd))) {
    assert.strictEqual(gOt(X, 10, 0, 0, nd), 1500, `${side} 10 ชม. x1.5 = 1500 ไม่มีการเติม`);
  }
});

// ยามของยาม (แบบเดียวกับที่ทำไว้ 2026-12-03 ตาม memory feedback_attendance_measurement_traps.md):
// เอาซอร์สจริงมาทำให้กฎ "ถอยกลับ" ไปนับแต่ชั่วโมง x1.5 แล้วบังคับว่าต้องได้เลขเก่าที่จ่ายเกิน
// ถ้าวันหลังมีใครถอยกฎนี้ เคส 17500 ข้างบนจะแดง และเคสนี้พิสูจน์ว่ามันแดงเพราะกฎ ไม่ใช่เพราะอย่างอื่น
test('ยามการันตี OT มีเขี้ยว: กฎที่ถอยกลับไปนับแต่ x1.5 ต้องจ่าย 22000 ไม่ใช่ 17500', () => {
  const OLD = "const usedOtHours = Object.keys(otHourBuckets).reduce((s, k) => s + (Number(otHourBuckets[k]) || 0), 0);";
  const BACK = "const usedOtHours = Number(otHourBuckets['1.5']) || 0;";
  [['client', makeClient, APP_SRC], ['server', makeServer, SERVER_SRC]].forEach(([side, make, src]) => {
    assert.strictEqual(src.split(OLD).length - 1, 1,
      `${side}: หาบรรทัดที่จะทำให้ถอยกลับไม่เจอ ⇒ ยามข้อนี้พิสูจน์อะไรไม่ได้ ต้องแก้ยามไม่ใช่ข้ามไป`);
    const X = make(gWorld(60, 20, 10), src.replace(OLD, BACK));
    assert.strictEqual(X.computePayroll(GDRIVER, GSTART, GEND, 1).otAmount, 22000,
      `${side}: กฎเก่าจ่าย 22000 (เกิน 4500) ⇒ เคส 17500 ข้างบนแยกกฎใหม่ออกจากกฎเก่าได้จริง`);
  });
});

// ===== 2026-12-23 (เจ้าของสั่ง): ขาดงาน = หักเงินเดือน · ฐาน ÷ 30 ÷ 8 ต่อชั่วโมง · ปัดที่ยอดรวม =====
// ฐาน 24,000 => 800/วัน => 100/ชม. · ยอดหักอยู่ฝั่งเดียวกับ SSF/PVD/ภาษี ไม่ลดฐานของสามตัวนั้น
console.log('T5 absence deduction (2026-12-23)');
test('computePayroll: หักเงินเดือนตามชั่วโมงที่ขาด ฐาน÷30÷8 ทั้งสองเครื่องยนต์ และไม่ลดฐาน SSF/PVD', () => {
  const pDays = [
    { date: '2026-12-22', status: 'absent', absentMinutes: 360 },     // ขาด 6 ชม. = 600
    { date: '2026-12-23', status: 'present', checkIn: '08:25', checkOut: '17:40', absentMinutes: 120 }, // 2 ชม. = 200
    { date: '2026-12-24', status: 'present', checkIn: '08:25', checkOut: '17:40' },
  ];
  const w = world({ pDays });
  const start = new Date('2026-12-21T12:00:00'), end = new Date('2027-01-20T12:00:00');
  const base = world({ pDays: [] });
  const c0 = makeClient(base).computePayroll(base.user, start, end, 1);
  const s0 = makeServer(base).computePayroll(base.user, start, end, 1);
  for (const [side, r, r0] of [['client', makeClient(w).computePayroll(w.user, start, end, 1), c0],
                                ['server', makeServer(w).computePayroll(w.user, start, end, 1), s0]]) {
    assert.strictEqual(r.absentMinutes, 480, `${side} absentMinutes`);
    assert.strictEqual(r.absenceDeduction, 800, `${side} 8 ชม. x 100 = 800`);
    assert.strictEqual(r0.absenceDeduction, 0, `${side} ไม่มีชั่วโมงขาด = 0`);
    assert.strictEqual(r.grossIncome, r0.grossIncome, `${side} รายได้รวมไม่ถูกลด (ยอดหักอยู่ฝั่งรายการหัก)`);
    assert.strictEqual(r.ssf, r0.ssf, `${side} SSF คิดจากฐานเต็ม`);
    assert.strictEqual(r.pvd, r0.pvd, `${side} PVD คิดจากฐานเต็ม`);
    assert.strictEqual(r.autoPit, r0.autoPit, `${side} ภาษีคิดจากฐานเต็ม`);
  }
});
test('computePayroll: ปัดเศษครั้งเดียวที่ยอดรวม ไม่ปัดรายวัน (ฐาน 25,000 ขาด 10+10+10 นาที)', () => {
  // ชั่วโมงละ 104.1666… · 30 นาที = 52.0833… => 52.08 · ปัดรายวันได้ 17.36 x 3 = 52.08 เท่ากันโดยบังเอิญ
  // จึงใช้ 7+7+7 นาที: รวม 21 นาที = 36.4583… => 36.46 แต่ปัดรายวัน (12.15) x 3 = 36.45
  const pDays = ['2026-12-22', '2026-12-23', '2026-12-24'].map(date => ({ date, status: 'present', absentMinutes: 7 }));
  const w = world({ user: { ...USER, salary: 25000 }, pDays });
  const start = new Date('2026-12-21T12:00:00'), end = new Date('2027-01-20T12:00:00');
  for (const [side, r] of [['client', makeClient(w).computePayroll(w.user, start, end, 1)],
                            ['server', makeServer(w).computePayroll(w.user, start, end, 1)]]) {
    assert.strictEqual(r.absenceDeduction, 36.46, side);
  }
});
test('ทุกสูตรเงินสุทธิใน app.js / server.js ที่ลบ SSF-PVD-ภาษี ต้องลบยอดหักขาดงานด้วย', () => {
  // ตัวจับข้อความ (เจตนาให้เตือนเมื่อมีสูตรสุทธิใหม่โผล่มาโดยไม่ลบยอดหัก) · จับสามรูปที่โค้ดชุดนี้เขียน
  const NET = /(?:calc|c)\.ssf\s*-\s*(?:calc|c)\.pvd\s*-\s*pit|-\s*(?:calc|c)\.ssf\s*-\s*(?:calc|c)\.pvd\s*-\s*pit|totalDeduct\s*=\s*ssf\s*\+\s*pvd/;
  for (const [side, src] of [['app.js', APP_SRC], ['server.js', SERVER_SRC]]) {
    const missing = [];
    src.split('\n').forEach((line, i) => {
      if (/^\s*\/\//.test(line)) return;                       // บรรทัดคอมเมนต์
      // absDeduct = ตัวแปรท้องถิ่นใน exportPayrollSummaryCSV ที่ประกาศจาก c.absenceDeduction (ต้องใช้เป็นคอลัมน์ของตัวเองด้วย)
      if (NET.test(line) && !/absenceDeduction|absDeduct/.test(line)) missing.push(`${side}:${i + 1}: ${line.trim().slice(0, 110)}`);
    });
    assert.deepStrictEqual(missing, [], `สูตรเงินสุทธิที่ยังไม่ลบยอดหักขาดงาน:\n${missing.join('\n')}`);
  }
});
test('50 ทวิ (app.js render50Tawi + server.js) รวมรายได้เป็นยอดที่จ่ายจริง = หักยอดขาดงานแล้ว ส่วน SSO/PVD ไม่เปลี่ยน', () => {
  for (const [side, src] of [['app.js', APP_SRC], ['server.js', SERVER_SRC]]) {
    const m = /periodData\[u\.id\]\.totalGross \+= ([^;\n]+);|const gross = (calc\.grossIncome[^;\n]+);/.exec(src);
    assert.ok(m, `${side}: ไม่พบบรรทัดรวมรายได้ 50 ทวิ`);
    const line = m[1] || m[2];
    assert.ok(/absenceDeduction \|\| 0/.test(line) && /-\s*\(/.test(line), `${side}: ต้องลบ absenceDeduction: ${line}`);
  }
  assert.ok(!/totalSSO\s*(\+=|=)[^;\n]*absenceDeduction/.test(APP_SRC + SERVER_SRC), 'SSO ต้องไม่เกี่ยวกับยอดหักขาดงาน');
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`);
