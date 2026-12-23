// กล่องสรุปบน Dashboard ต้องบอกยอดเงิน และยอดต้องตรงกับสลิป (2026-12-21 เจ้าของสั่ง
// "เพิ่มยอดเงิน" + "เพิ่มของรถส่วนตัวเข้าไปด้วย") · ยิง showDashPeriodDetail ตัวจริงเทียบกับ computePayroll ตัวจริง
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'attendance/js/app.js'), 'utf8');

// 2026-10-28 (รีวิวรอบ 5): ของเดิมหาเนื้อฟังก์ชันด้วย `src.indexOf('{', m.index)` ซึ่งกับฟังก์ชันที่
// รับพารามิเตอร์แบบ destructuring — `function f({ a, b })` — จะไปเจอปีกกาของ **พารามิเตอร์** ก่อน
// แล้วนับจบที่นั่น ⇒ คืนมาแค่บรรทัดลายเซ็น · `buildAttendancePrintView` เป็นแบบนั้นทั้งตัว
// ⇒ ยามใดที่ assert ว่า "ไม่มีสิ่งนี้ในหน้าพิมพ์" จึงเขียวฟรี เพราะมันไม่เคยเห็นหน้าพิมพ์
// ตอนนี้เดินจากวงเล็บ `(` ของพารามิเตอร์ไปหาตัวปิดของมันก่อน แล้วจึงเริ่มนับที่ปีกกาถัดไป
function extractFunction(src, name) {
  const re = new RegExp(`^(?:async )?function ${name}\\(`, 'm');
  const m = re.exec(src);
  assert.ok(m, `ไม่พบฟังก์ชัน ${name} ใน attendance/js/app.js`);
  const open = src.indexOf('(', m.index);
  let p = 0, afterParams = -1;
  for (let j = open; j < src.length; j++) {
    if (src[j] === '(') p++;
    else if (src[j] === ')') { p--; if (p === 0) { afterParams = j + 1; break; } }
  }
  assert.ok(afterParams > 0, `หาวงเล็บปิดของพารามิเตอร์ ${name} ไม่เจอ`);
  const i = src.indexOf('{', afterParams);
  assert.ok(i > 0, `หาเนื้อฟังก์ชัน ${name} ไม่เจอ`);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(m.index, j + 1); }
  }
  throw new Error(`วงเล็บไม่สมดุลใน ${name}`);
}
function constDecl(src, name) {
  // ต้องเช็กว่าบรรทัดเดียวจบจริง: `const X = {` ของอ็อบเจกต์หลายบรรทัดก็ตรงกับ regex นี้เหมือนกัน
  // แล้วจะได้ประโยคที่ขาดกลางคันกลับไป ซึ่งพังเป็น SyntaxError ที่ชี้ไปผิดที่
  const m = src.match(new RegExp(`^const ${name} = .*$`, 'm'));
  if (m && /;\s*$/.test(m[0])) return m[0].replace(/^const /, '');
  // ค่าคงที่แบบหลายบรรทัด (อ็อบเจกต์)
  const o = new RegExp(`^const ${name} = \\{`, 'm').exec(src);
  assert.ok(o, `ไม่พบ const ${name}`);
  const i = src.indexOf('{', o.index);
  let d = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (!d) return src.slice(o.index, j + 1).replace(/^const /, '') + ';'; }
  }
  throw new Error(`unbalanced const ${name}`);
}

const TRIPS = ['2026-10-03'];                       // เสาร์ที่ถูกประกาศเป็น Company Trip
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const BUSINESS_DAY_START_MINS = Number(/const BUSINESS_DAY_START_MINS = (\d+);/.exec(APP_SRC)[1]);
const RATE_UPCOUNTRY = 240;
const SETTINGS = {
  allowances: {
    earlyMorning1: 240, earlyMorning2: 480, earlyThreshold1Min: 450, earlyThreshold2Min: 390,
    lateNight1: 100, lateNight2: 200, lateNightThreshold1Hour: 19, lateNightThreshold2Hour: 20,
    upcountry: RATE_UPCOUNTRY, holidayTransport: 500, abroad: 1100, personalCar: 1000, phone: 1000, diligence: 0,
  },
  sso: { rate: 5, maxAmount: 875, minSalary: 1650 },
  tax: { personalAllowanceAnnual: 60000 },
  workSchedule: { standardStartHour: 8, standardStartMinute: 30 },
  // ตั้งชัดเจน ไม่พึ่งค่าตั้งต้น เพราะเคสล่างทดสอบการปิดสิทธิ์ทีละตัว
  allowanceEligibility: { upcountry: ['user'], holidayWork: ['user'] },
  payroll: { periodStartDay: 21 },
};
const SHARED = ['earlyLateRateFor', 'isVoidLeaveStatus', 'round2HalfUp', 'round1HalfUp',
  'deriveOfficeOtFromEndTime', 'lateNightCheckoutMins', 'lateNightThresholdMins', 'lateNightThresholdHourOf',
  'parseHHMMToMins', 'isHolidayWorkDay', 'isNonWorkDayForComp', 'isHolidayWorkOtRecord', 'companyTripDateInRange',
  'isFullDayPersonalLeaveStatus', 'isRestAttendanceDay', 'isDeviceScanSource', 'isEarlyMorningDayStatus',
  'deviceScanQualifiesForEarlyMorning', 'earlyMorningAutoPayEnabled', 'earlyMorningCheckInOk',
  'deviceScanQualifiesForLateNight', 'lateNightCheckoutOk', 'addOtHours', 'accumulateApprovedOtHours',
  'otPayFromHourBuckets', 'effectiveOtMultiplier', 'computePayroll', 'splitHolidayWorkOtMinutes',
  'holidayWorkEndMins', 'hasUpcountryLocation', 'holidayTransportForRecord', 'lateNightPoints',
  'holidayWorkTooLong', 'scanWindowError', 'getApprovedHolidayWorkDays', 'abroadTravelCreditDays',
  'otEndCrossesMidnight', 'loggedInUser', 'isSuperAdmin', 'effectiveRole', 'gateRoleFor',
  'canSubmitHolidayWorkForDate', 'standardOtMultiplier', 'otPayAmountFromLeave',
  // ตัวจริงของสองตัวนี้ ไม่ใช่ stub — เคสล่างปิดสิทธิ์ทีละ role จึงต้องใช้ตัวตัดสินจริง
  'isAllowanceEligible',
  // ตัวที่ไฟล์นี้มีไว้ตรวจ
  'holidayWorkEarnsUpcountry',
  // 2026-10-28: ตัวนับ Upcountry ที่รายงานทุกหน้าใช้ และชุดวันที่มันอ้าง
  'holidayWorkUnlockDates', 'reportUpcountryDays'];
const MORE = ['showDashPeriodDetail', 'dashOwnPayroll', 'dashPaidSnapshot', 'earlyThresholdMinsOf', 'getMdApprovalKey', 'getSnapshotKey'];
const USER = { id: 1, role: 'user', salary: 24000, active: true, personalCarEligible: true };
const S = { ...SETTINGS, allowanceEligibility: { upcountry: ['user'], holidayWork: ['user'], earlyLate: ['user'], personalCar: ['user'] } };
const START = new Date(2026, 8, 21), END = new Date(2026, 9, 20);

function day(date, over) {
  const wd = new Date(date + 'T12:00:00').getDay();
  return { date, status: wd === 0 || wd === 6 ? 'weekend' : 'present', upcountry: false, ...over };
}
const scanIn = t => ({ checkIn: t, checkInSource: 'device' });
const scanOut = t => ({ lateOut: t, lateApproved: true, checkOutSource: 'device' });
const rec = (id, type, dateFrom, over) => ({ id, userId: 1, type, dateFrom, status: 'approved', ...over });

function makeCtx({ pDays, leaves = [], finalizeData = {}, settings = S }) {
  const els = { 'late-detail-title': {}, 'late-detail-body': {}, 'late-detail-modal': { classList: { add() {} } } };
  const ctx = {
    HHMM_RE, BUSINESS_DAY_START_MINS, APP_SETTINGS: settings, DATA_LEAVES: leaves, DATA_COMPANY_TRIP_DATES: TRIPS,
    DATA_USERS: [USER], currentUser: USER, realUser: USER, editingLeaveId: null, finalizeData,
    selectedPeriodIndex: 1, currentLang: 'en',
    isCompanyTripDay: d => TRIPS.includes(d), isPublicHoliday: () => false,
    isApprovedAbroadDate: () => false, isAbroadTravelDay: () => false,
    attendanceTimesForDate: () => ({ checkIn: null, checkOut: null, lastScan: null }),
    generatePeriodDays: () => pDays, getFinalizeKey: () => 'k', calcAnnualTax: () => 0,
    getPeriodBounds: () => ({ start: START, end: END }), getPeriodLabel: () => 'P',
    fmtDate: d => d.toDateString(), t: k => k, escapeHtml: v => (v == null ? '' : String(v)),
    localDateStr: d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
    L: en => en, console, document: { getElementById: id => els[id] || null },
  };
  vm.createContext(ctx);
  vm.runInContext(constDecl(APP_SRC, 'EARLY_LATE_RATE_KEYS') + '\n' +
    constDecl(APP_SRC, 'DEFAULT_ALLOWANCE_ELIGIBILITY') + '\n' +
    [...SHARED, ...MORE].map(n => extractFunction(APP_SRC, n)).join('\n'), ctx);
  return { ctx, els };
}
function popup(kind, world) {
  const { ctx, els } = makeCtx(world);
  ctx.showDashPeriodDetail(kind);
  const calc = ctx.computePayroll(USER, START, END, 1);
  return { html: els['late-detail-body'].innerHTML, calc };
}
const rows = html => (html.match(/<tbody>[\s\S]*<\/tbody>/)[0].match(/<tr/g) || []).length;
const total = html => (/<tfoot>[\s\S]*?(฿[\d,.]+)[\s\S]*<\/tfoot>/.exec(html) || [])[1];
const baht = n => '฿' + n.toLocaleString();

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { process.exitCode = 1; console.log(`  FAIL  ${name}\n        ${e.message}`); }
}

test('Early Morning: ยอดต่อวันและยอดรวมตรงสลิป รวมวันที่ได้จากคำขอ', () => {
  const r = popup('early', {
    pDays: [day('2026-09-22', scanIn('06:00')), day('2026-09-23', scanIn('07:00')), day('2026-09-24')],
    leaves: [rec(1, 'early-morning', '2026-09-24', { earlyMorningTier: 1 })],
  });
  assert.strictEqual(r.calc.early1Amount + r.calc.early2Amount, 960);
  assert.strictEqual(rows(r.html), 3, 'วันจากคำขอต้องขึ้นด้วย');
  assert.ok(r.html.includes('฿480') && r.html.includes('฿240'), 'ไม่มียอดต่อวัน');
  assert.strictEqual(total(r.html), baht(960));
});

test('Late Night: ยอดตามขั้น และยอดรวมตรงสลิป', () => {
  const r = popup('latenight', { pDays: [day('2026-09-22', scanOut('19:30')), day('2026-09-23', scanOut('20:30'))] });
  assert.ok(r.html.includes('฿100') && r.html.includes('฿200'), 'ไม่มียอดต่อวัน');
  assert.strictEqual(total(r.html), baht(r.calc.lateNight1Amount + r.calc.lateNight2Amount));
});

test('Upcountry: ยอดต่อวันและยอดรวมตรง allowance1 ของสลิป · ธงค้างบนวันต่างประเทศไม่นับ', () => {
  const r = popup('upcountry', {
    pDays: [day('2026-09-22', { upcountry: true }), day('2026-09-23', { upcountry: true }),
      day('2026-09-24', { upcountry: true, status: 'abroad' }), day('2026-09-27')],
    leaves: [rec(2, 'holiday-work', '2026-09-27', { compensationMode: 'paid', locations: [{ name: 'X' }] })],
  });
  assert.strictEqual(r.calc.allowance1, 720);
  assert.strictEqual(rows(r.html), 3);
  assert.strictEqual(total(r.html), baht(720));
});

test('รถส่วนตัว: แสดงเฉพาะใบที่สลิปจ่ายจริง ยอดรวมตรงสลิป', () => {
  const r = popup('personalcar', {
    pDays: [day('2026-09-22'), day('2026-09-23'), day('2026-09-24', { status: 'leave-annual' })],
    leaves: [rec(3, 'personal-car', '2026-09-22', { personalCarRate: 1500 }),
      rec(4, 'personal-car', '2026-09-23'), rec(5, 'personal-car', '2026-09-24')],
  });
  assert.strictEqual(r.calc.personalCarTotal, 2500);
  assert.strictEqual(rows(r.html), 2, 'วันลาเต็มวันสลิปไม่จ่าย ต้องไม่ขึ้น');
  assert.strictEqual(total(r.html), baht(2500));
});

test('งวดที่ MD อนุมัติแล้วและยอดที่ตรึงไว้ต่างจากที่คำนวณใหม่ ต้องบอกยอดบนสลิป', () => {
  const finalizeData = { md_20260921_1: { approved: true }, snap_20260921_1: { calc: { allowance1: 200, allowance2: 0, personalCarTotal: 0 }, fin: {} } };
  const pDays = [day('2026-09-22', { upcountry: true })];
  assert.ok(popup('upcountry', { pDays, finalizeData }).html.includes('฿200'), 'ไม่บอกยอดที่จ่ายจริง');
  assert.ok(!popup('upcountry', { pDays }).html.includes('dash-paid-note'), 'งวดยังไม่ปิดต้องไม่มีหมายเหตุ');
});

// รูปร่างจริงของ snapshot คือ { calc, attendance, fin, ... } (getPayrollView ใน server.js) · เคยอ่านชั้นบนสุด
// แล้วขึ้นเตือน "จ่าย ฿0" ทุกงวดที่อนุมัติแล้ว
test('งวดที่อนุมัติแล้วและยอดตรงกัน ต้องไม่มีหมายเหตุ ทั้งสามแบบ', () => {
  const finalizeData = { md_20260921_1: { approved: true },
    snap_20260921_1: { calc: { allowance1: 240, allowance2: 480, personalCarTotal: 1000 }, fin: {} } };
  const world = { finalizeData, pDays: [day('2026-09-22', { upcountry: true, ...scanIn('06:00') })],
    leaves: [rec(3, 'personal-car', '2026-09-22')] };
  for (const kind of ['upcountry', 'early', 'personalcar']) {
    assert.ok(!popup(kind, world).html.includes('dash-paid-note'), kind + ' ขึ้นเตือนทั้งที่ยอดตรง');
  }
});

// หน้า Reports (2026-12-21 เจ้าของสั่ง "แก้ Reports") ต้องนับตรงกับสลิปเหมือน Dashboard
const REPORTS = ['reportPayroll', 'computeReportPeriodStats', 'buildReportDetailTables', 'showReportDetail', 'lateReferenceMin', 'isPaidLongDistance', 'fmtHM'];
function reports(world) {
  const { ctx, els } = makeCtx(world);
  Object.assign(ctx, { reportOtVisible: () => false, reportOtRecords: () => [] });
  vm.runInContext(REPORTS.map(n => extractFunction(APP_SRC, n)).join('\n'), ctx);
  const stats = ctx.computeReportPeriodStats(USER, START, END, 1);
  ctx.showReportDetail(1);
  return { stats, html: els['late-detail-body'].innerHTML };
}
const reportWorld = {
  pDays: [day('2026-09-22', scanIn('06:00')), day('2026-09-23'), day('2026-09-24', { status: 'leave-annual' }),
    day('2026-09-25', scanOut('20:30'))],
  leaves: [rec(1, 'early-morning', '2026-09-23', { earlyMorningTier: 1 }),
    rec(3, 'personal-car', '2026-09-22', { personalCarRate: 1500 }), rec(5, 'personal-car', '2026-09-24')],
};

test('Reports: ตัวเลขนับตรงสลิป (Early จากคำขอนับ, รถส่วนตัวบนวันลาเต็มวันไม่นับ)', () => {
  const { stats } = reports(reportWorld);
  assert.strictEqual(stats.earlyCount, 3);
  assert.strictEqual(stats.lateNightCount, 2);
  assert.strictEqual(stats.pcCount, 1);
});

test('Reports: กล่องรายคน การ์ดและตารางรายวันตรงกับแถว', () => {
  const { html } = reports(reportWorld);
  assert.ok(/>3 times<\/div>\s*<div[^>]*>rpt_early/.test(html), 'การ์ด Early ไม่ใช่ 3');
  assert.ok(/>1 times<\/div>\s*<div[^>]*>Personal Car/.test(html), 'การ์ดรถส่วนตัวไม่ใช่ 1');
  assert.ok(html.includes('rpt_early — 3 times') && html.includes('Request'), 'ตาราง Early ไม่มีวันจากคำขอ');
  // 2026-12-23 (เจ้าของสั่ง): ตารางรถส่วนตัวในหน้ารายงานแสดงเป็นจำนวนครั้ง ไม่โชว์ยอด ฿ (เดิมเช็ก ฿1,500) ·
  // เจตนาเดิมยังอยู่: นับเฉพาะวันที่สลิปจ่ายจริง (1 ครั้ง) ไม่รวมวันลาเต็มวันที่ไม่จ่าย (ยอด 2,500 ต้องไม่โผล่)
  assert.ok(html.includes('Personal Car — 1 times'), 'ตารางรถส่วนตัวไม่ตรงสลิป (ต้อง 1 ครั้ง)');
  assert.ok(!html.includes('฿1,500') && !html.includes('฿2,500'), 'ตารางรถส่วนตัวห้ามโชว์ยอดเงิน');
});

test('Reports รายปีใช้รายการจ่ายของแต่ละรอบ', () => {
  const body = extractFunction(APP_SRC, 'showReportDetailYearly');
  assert.ok(/stats\.paid/.test(body), 'รายปีไม่ได้ส่งรายการจ่ายเข้าตาราง');
});

test('การ์ดบน Dashboard นับจากที่เดียวกับกล่องสรุป', () => {
  const body = extractFunction(APP_SRC, 'renderDashboard');
  assert.ok(body.includes('dashOwnPayroll('), 'การ์ดไม่ได้ใช้ตัวเดียวกับกล่องสรุป');
  assert.ok(!/earlyCount \+=|lateNightCount \+=/.test(body), 'การ์ดยังนับเอง');
});

console.log(`\ndashboard-allowance-money: ${passed} passed`);
