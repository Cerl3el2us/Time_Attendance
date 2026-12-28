// generatePeriodDays() ต้องคืน absentMinutes และกฎมาสายของใบลาครึ่งเช้า -- ทั้ง app.js และ server.js
// (เจ้าของสั่ง 2026-12-23) · ยามของ absenceForDay() อยู่ที่ tests/absence-hours.test.js ส่วนไฟล์นี้ยามตัวต่อสาย:
// ใครไม่ถูกนับขาด (MD, ก่อนวันเริ่มงาน, abroad, วันนี้, วันหยุด, excused), ใบแก้เวลาถือเป็นสแกน,
// สถานะวันที่ไม่ใช่ late/absent ต้องไม่ถูก excused เปลี่ยน, และใบ 'am' ต้องมาไม่เกินเวลาที่ลาจบ
'use strict';
// ค่าในวงเล็บคือช่องว่างจริงเป็นนาที · MON อยู่หลัง 1 ม.ค. 2027 จึงหักปัดขึ้นเป็นชั่วโมงเต็ม
const hr = m => Math.ceil(m / 60) * 60;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'attendance/js/app.js'), 'utf8');
const SERVER_SRC = fs.readFileSync(path.join(ROOT, 'attendance-server/backend/server.js'), 'utf8');

function extractFunction(src, name) {
  const m = new RegExp(`^(async )?function ${name}\\(`, 'm').exec(src);
  if (!m) throw new Error(`function ${name} not found`);
  // ข้ามปีกกาของค่าเริ่มต้นพารามิเตอร์ (reviews = {}) -- เริ่มนับที่ ') {' ตัวแรกหลังชื่อฟังก์ชัน
  const i = src.indexOf(') {', m.index) + 2;
  let d = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (!d) return src.slice(m.index, j + 1); }
  }
  throw new Error(`unbalanced ${name}`);
}
function constLine(src, name) {
  const m = new RegExp(`^const ${name}\\s*= [^;]+;`, 'm').exec(src);
  if (!m) throw new Error(`const ${name} not found`);
  return m[0];
}
const CONSTS = ['LUNCH_START_MIN', 'LUNCH_END_MIN', 'STD_END_MIN', 'HALFDAY_TOL_MIN', 'PM_HALFDAY_LATEST_START_MIN', 'SCAN_STRICT_FROM', 'BUSINESS_DAY_START_MINS'];
const SHARED_FNS = ['hourlyChains', 'returnFromMin', 'returnedUntil', 'midLeaveReturnLate', 'leaveDayCoverage', 'mergeAdjacentHourlyLeaves', 'absenceForDay', 'absenceRulesOn', 'lateReferenceMin',
  'lateNightCheckoutMins', 'isFullDayPersonalLeaveStatus', 'lateAfterLeaveMin', 'returnLateMinutes', 'generatePeriodDays'];
const CLIENT_ONLY_FNS = ['lateArrivalTime', 'dayLateMinutes'];

const TODAY = '2027-01-12';                       // วันอังคาร ตอน 10:00 เวลาไทย
const POLICY_ON = { enabled: true, effectiveFromPeriod: '20261221' };
const SETTINGS = { workSchedule: { standardStartHour: 8, standardStartMinute: 30 }, absenceDeductPolicy: POLICY_ON };
const p2 = n => String(n).padStart(2, '0');
const ymdStr = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

// world = { user, leaves, att: { 'YYYY-MM-DD': { checkIn, checkOut, status } } }
function run(side, world, dateStr) {
  const att = world.att || {};
  const common = {
    isPublicHoliday: d => (world.holidays || []).includes(d), isCompanyTripDay: () => false,
    checkoutReviewDecisionFor: () => null, morningReviewTrigger: () => false, morningReviewDecisionFor: () => null,
  };
  const ctx = { ...common, HHMM_RE: /^([01]\d|2[0-3]):[0-5]\d$/ };
  if (side === 'client') {
    Object.assign(ctx, {
      APP_SETTINGS: { ...SETTINGS, ...(world.settings || {}) }, DATA_LEAVES: world.leaves, DATA_USERS: [world.user], currentUser: world.user,
      DATA_HOLIDAYS: [], DATA_CHECKOUT_REVIEWS: {}, DATA_MORNING_REVIEWS: {},
      attKey: (u, d) => `${u}|${d}`, localDateStr: ymdStr,
      attendanceLog: Object.fromEntries(Object.entries(att).map(([d, r]) => [`${world.user.id}|${d}`, r])),
      bangkokTodayDate: () => new Date(2027, 0, 12), businessDateStr: () => TODAY,
      hasHolidayWorkClaimOnDate: () => false,
    });
  } else {
    Object.assign(ctx, {
      ta_localDateStr: ymdStr, bangkokTodayDate: () => new Date(2027, 0, 12),
      bangkokYmd: () => ({ y: 2027, m: 0, day: 12, h: 10, min: 0, s: 0 }),
    });
  }
  vm.createContext(ctx);
  const src = side === 'client' ? APP_SRC : SERVER_SRC;
  const fns = side === 'server' ? [...SHARED_FNS, 'businessDateFromYmd'] : [...SHARED_FNS, ...CLIENT_ONLY_FNS];
  vm.runInContext([...CONSTS.map(n => constLine(src, n)), ...fns.map(n => extractFunction(src, n))].join('\n') +
    '\nthis.gpd = generatePeriodDays;' + (side === 'client' ? '\nthis.dayLate = dayLateMinutes;' : '') + '\nthis.lal = lateAfterLeaveMin;', ctx);
  ctx.__side = side;
  const d0 = new Date(dateStr + 'T00:00:00');
  const rows = side === 'client'
    ? ctx.gpd(d0, d0, true, world.user.id)
    : ctx.gpd(d0, d0, true, world.user, Object.fromEntries(Object.entries(att).map(([d, r]) => [d, r])),
        world.leaves, { ...SETTINGS, ...(world.settings || {}) }, {}, {});
  const row = rows[0];
  if (side === 'client') row.__lateMin = ctx.dayLate(row, 8 * 60 + 30);
  return row;
}

// lateAfterLeaveMin() ตัวจริงของแต่ละฝั่ง (รันเดี่ยวๆ ไม่ผ่าน generatePeriodDays)
function lalFn(side) {
  const src = side === 'client' ? APP_SRC : SERVER_SRC;
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext([...CONSTS.map(n => constLine(src, n)), extractFunction(src, 'lateAfterLeaveMin')].join('\n') + '\nthis.f = lateAfterLeaveMin;', ctx);
  return ctx.f;
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}

const MON = '2027-01-04';                 // วันจันทร์ ผ่านมาแล้ว
let nextId = 1;
const U = (over = {}) => ({ id: 7, role: 'user', ...over });
const lv = (type, from, to, over = {}) => ({ id: nextId++, userId: 7, type, status: 'approved', dateFrom: MON, dateTo: MON,
  days: 0, hourlyStart: from, hourlyEnd: to, ...over });
const fullDay = type => lv(type, undefined, undefined, { days: 1, hourlyStart: undefined, hourlyEnd: undefined });
const scanned = (checkIn, checkOut, status = 'present') => ({ [MON]: { checkIn, checkOut, status } });

for (const side of ['client', 'server']) {
  console.log(`${side}: generatePeriodDays absentMinutes`);
  const abs = (world, date = MON) => run(side, { user: U(), leaves: [], att: {}, ...world }, date);

  test('ไม่มีสแกนไม่มีใบลา => ขาด 480 นาที สถานะ absent', () => {
    const r = abs({});
    assert.strictEqual(r.status, 'absent'); assert.strictEqual(r.absentMinutes, 480);
  });
  test('มาทำงานปกติ => ขาด 0', () => {
    assert.strictEqual(abs({ att: scanned('08:25', '17:40') }).absentMinutes, 0);
  });
  test('MD ไม่สแกน => ไม่ถูกนับชั่วโมงขาด (R1)', () => {
    assert.strictEqual(abs({ user: U({ role: 'md' }) }).absentMinutes, 0);
  });
  test('วันก่อนวันเริ่มงาน => ไม่ถูกนับ แต่วันเริ่มงานเป็นต้นไปนับ (R1)', () => {
    assert.strictEqual(abs({ user: U({ startDate: '2027-01-05' }) }).absentMinutes, 0);
    assert.strictEqual(abs({ user: U({ startDate: '2027-01-04' }) }).absentMinutes, 480);
  });
  test('วันนี้ยังไม่นับ (ตัดสินหลังสิ้นวัน) แต่เมื่อวานนับ', () => {
    assert.strictEqual(abs({}, TODAY).absentMinutes, 0);
    assert.strictEqual(abs({}, '2027-01-11').absentMinutes, 480);
  });
  test('วันหยุดนักขัตฤกษ์ => ไม่ถูกนับ', () => {
    assert.strictEqual(abs({ holidays: [MON] }).absentMinutes, 0);
  });
  test('วัน abroad ที่ไม่มีสแกน => ไม่ถูกนับ (R3)', () => {
    const r = abs({ leaves: [lv('abroad', undefined, undefined, { dateTo: '2027-01-06', days: 3, hourlyStart: undefined, hourlyEnd: undefined })] });
    assert.strictEqual(r.status, 'abroad'); assert.strictEqual(r.absentMinutes, 0);
  });
  test('ลืมสแกนแต่มีใบแก้เวลาอนุมัติแล้ว => ไม่ถูกนับว่าขาด (R2)', () => {
    const fix = lv('time-correction', undefined, undefined, { correctionField: 'checkIn', correctedTime: '08:30', hourlyStart: undefined, hourlyEnd: undefined });
    assert.strictEqual(abs({ leaves: [fix] }).absentMinutes, 0);
  });
  test('ใบลาเต็มวัน => ไม่ขาด', () => {
    const r = abs({ leaves: [fullDay('annual')] });
    assert.strictEqual(r.status, 'leave-annual'); assert.strictEqual(r.absentMinutes, 0);
  });
  test('พักร้อนครึ่งเช้า 08:30-13:30 ไม่สแกน => ขาด 240 สถานะยังเป็น absent ไม่ใช่ลาเต็มวัน', () => {
    const r = abs({ leaves: [lv('annual', '08:30', '13:30')] });
    assert.strictEqual(r.absentMinutes, 240); assert.strictEqual(r.status, 'absent');
  });
  test('ลาป่วยครึ่งเช้า 08:30-13:30 ไม่สแกน => นับเป็นลาป่วยเต็มวัน ไม่ขาด', () => {
    const r = abs({ leaves: [lv('sick', '08:30', '13:30')] });
    assert.strictEqual(r.status, 'leave-sick'); assert.strictEqual(r.absentMinutes, 0);
  });
  test('ลาป่วย 08:30-10:30 ไม่สแกน => ลาป่วยเต็มวัน (ตามที่เจ้าของตอบ)', () => {
    const r = abs({ leaves: [lv('sick', '08:30', '10:30')] });
    assert.strictEqual(r.status, 'leave-sick'); assert.strictEqual(r.absentMinutes, 0);
  });
  test('ลาป่วยบ่าย 13:30-15:30 มีสแกนเช้า ไม่กลับ => ไม่ขาด สถานะไม่ใช่ลาเต็มวัน ยังนับวันทำงาน', () => {
    const r = abs({ leaves: [lv('sick', '13:30', '15:30')], att: scanned('08:25', null) });
    assert.strictEqual(r.absentMinutes, 0); assert.notStrictEqual(r.status, 'leave-sick');
  });
  test('พักร้อนบ่าย 13:30-15:30 มีสแกนเช้า ไม่กลับ => ขาด 120 แต่สถานะวันยังไม่เป็น excused/absent', () => {
    const r = abs({ leaves: [lv('annual', '13:30', '15:30')], att: scanned('08:25', null) });
    assert.strictEqual(r.absentMinutes, 120); assert.ok(['present', 'not-clocked-in'].includes(r.status), r.status);
  });
  test('excused ล้างชั่วโมงขาดเป็น 0 แต่ไม่เปลี่ยนสถานะวันที่มาทำงานครึ่งวัน (R7)', () => {
    const ex = lv('excused', undefined, undefined, { days: 1, hourlyStart: undefined, hourlyEnd: undefined });
    const r = abs({ leaves: [lv('annual', '13:30', '15:30'), ex], att: scanned('08:25', null) });
    assert.strictEqual(r.absentMinutes, 0); assert.strictEqual(r.excused, true);
    assert.ok(['present', 'not-clocked-in'].includes(r.status), `status ถูกเปลี่ยนเป็น ${r.status}`);
  });
  test('excused ทั้งวันที่ขาด => สถานะ excused และชั่วโมงขาด 0', () => {
    const ex = lv('excused', undefined, undefined, { days: 1, hourlyStart: undefined, hourlyEnd: undefined });
    const r = abs({ leaves: [ex] });
    assert.strictEqual(r.status, 'excused'); assert.strictEqual(r.absentMinutes, 0);
  });
  test('เช็กเอาต์ข้ามเที่ยงคืนไม่ถูกมองว่าไม่กลับมา (R4)', () => {
    const r = abs({ leaves: [lv('annual', '13:30', '15:30')], att: scanned('08:25', '01:00') });
    assert.strictEqual(r.absentMinutes, 0);
  });

  console.log(`${side}: ก่อนวันที่มีผล / ปิดค่าตั้ง ต้องเหมือนเดิมทุกอย่าง`);
  const OLD_DAY = '2026-12-14';          // วันจันทร์ก่อน 2026-12-21
  const lvOld = (type, from, to) => ({ id: nextId++, userId: 7, type, status: 'approved', dateFrom: OLD_DAY, dateTo: OLD_DAY, days: 0, hourlyStart: from, hourlyEnd: to });
  test('ก่อนวันที่มีผล: ไม่มีชั่วโมงขาด แม้ไม่สแกนเลย', () => {
    assert.strictEqual(abs({}, OLD_DAY).absentMinutes, 0);
  });
  test('ก่อนวันที่มีผล: พักร้อนครึ่งเช้าไม่สแกน = ลาเต็มวันตามกฎเดิม (ไม่ใช่ขาด)', () => {
    const r = abs({ leaves: [lvOld('annual', '08:30', '13:30')] }, OLD_DAY);
    assert.strictEqual(r.status, 'leave-annual'); assert.strictEqual(r.absentMinutes, 0);
  });
  test('ก่อนวันที่มีผล: กฎสายของใบ am ใช้ย้อนหลังด้วย (เจ้าของสั่ง 2026-12-23) -- มาหลังเวลาที่ลาจบ = สาย', () => {
    const r = abs({ leaves: [lvOld('annual', '08:30', '13:30')], att: { [OLD_DAY]: { checkIn: '15:00', checkOut: '17:40', status: 'late' } } }, OLD_DAY);
    assert.strictEqual(r.status, 'late');
  });
  test('ปิดค่าตั้ง (enabled=false): พฤติกรรมเดิมแม้เป็นวันหลังวันที่มีผล', () => {
    const r = abs({ settings: { absenceDeductPolicy: { enabled: false, effectiveFromPeriod: '20261221' } }, leaves: [lv('annual', '08:30', '13:30')] });
    assert.strictEqual(r.status, 'leave-annual'); assert.strictEqual(r.absentMinutes, 0);
  });
  test('ไม่มีค่าตั้งเลย: พฤติกรรมเดิม (ไม่เปลี่ยนผลของระบบที่ยังไม่ได้ตั้งค่า)', () => {
    const r = abs({ settings: { absenceDeductPolicy: undefined }, leaves: [lv('annual', '08:30', '13:30')] });
    assert.strictEqual(r.status, 'leave-annual'); assert.strictEqual(r.absentMinutes, 0);
  });
  test('วันที่มีผลวันแรก (2026-12-21) เริ่มนับ', () => {
    assert.strictEqual(abs({}, '2026-12-21').absentMinutes, 480);
  });

  console.log(`${side}: ลาครึ่งเช้า มาสาย`);
  test('ลา 08:30-10:30 มา 11:00 => สาย (ไม่ขาด)', () => {
    const r = abs({ leaves: [lv('annual', '08:30', '10:30')], att: scanned('11:00', '17:40', 'late') });
    assert.strictEqual(r.status, 'late'); assert.strictEqual(r.absentMinutes, 0);
  });
  test('ลา 08:30-10:30 มา 10:20 => ไม่สาย', () => {
    const r = abs({ leaves: [lv('annual', '08:30', '10:30')], att: scanned('10:20', '17:40', 'late') });
    assert.strictEqual(r.status, 'present');
  });
  test('ลาครึ่งเช้า 08:30-13:30 มา 13:45 => สาย', () => {
    const r = abs({ leaves: [lv('annual', '08:30', '13:30')], att: scanned('13:45', '17:40', 'late') });
    assert.strictEqual(r.status, 'late');
  });
  test('ลาครึ่งเช้า 08:30-13:30 มา 13:30 พอดี => ไม่สาย', () => {
    const r = abs({ leaves: [lv('annual', '08:30', '13:30')], att: scanned('13:30', '17:40', 'late') });
    assert.strictEqual(r.status, 'present');
  });
  console.log(`${side}: ลาครึ่งเช้าแล้วกลับหลังพักเที่ยง (สแกนแรกหลังตัด 13:00) -- ย้อนหลังทั้งปี 2026`);
  // บันทึกจริงของคนที่ลาเช้าแล้วกลับมาบ่าย: ไม่มี checkIn (สแกนหลัง 13:00 ไม่ใช่เวลาเข้า) มี firstScanAfterCutoff
  const back = (first, out = '17:33') => ({ checkIn: null, checkOut: out, firstScanAfterCutoff: first, status: 'not-clocked-in' });
  const DAYS = [['หลังวันที่มีผล', MON], ['ก่อนวันที่มีผล (ย้อนหลัง)', OLD_DAY]];
  for (const [label, day] of DAYS) {
    const mk = (type, a, b) => ({ id: nextId++, userId: 7, type, status: 'approved', dateFrom: day, dateTo: day, days: 0, hourlyStart: a, hourlyEnd: b });
    const ret = (leave, first, out) => abs({ leaves: [leave], att: { [day]: back(first, out) } }, day);
    test(`${label}: ลาป่วย 08:30-12:00 กลับ 13:18 => สาย`, () => {
      assert.strictEqual(ret(mk('sick', '08:30', '12:00'), '13:18').status, 'late');
    });
    test(`${label}: ลาป่วย 08:30-12:00 กลับ 14:36 => สาย`, () => {
      assert.strictEqual(ret(mk('sick', '08:30', '12:00'), '14:36').status, 'late');
    });
    test(`${label}: ลา 08:30-12:00 กลับ 13:00 พอดี => ไม่สาย (พักเที่ยงไม่นับ)`, () => {
      assert.strictEqual(ret(mk('sick', '08:30', '12:00'), '13:00').status, 'present');
    });
    test(`${label}: ลาครึ่งเช้า 08:30-13:30 กลับ 13:20 => ไม่สาย / กลับ 13:45 => สาย`, () => {
      assert.strictEqual(ret(mk('annual', '08:30', '13:30'), '13:20').status, 'present');
      assert.strictEqual(ret(mk('annual', '08:30', '13:30'), '13:45').status, 'late');
    });
    test(`${label}: สแกนครั้งเดียวหลัง 13:00 => นับเป็นเข้างาน สาย`, () => { // 2026-12-28 เจ้าของเปลี่ยนกติกา: สแกนครั้งแรกคือเข้างาน · ลาเช้าต้องมีสแกนตั้งแต่ 30 นาทีก่อนลาจบ ไม่งั้นขาด
     
      assert.strictEqual(ret(mk('sick', '08:30', '12:00'), '17:33', '17:33').status, day >= '2026-12-29' ? 'late' : 'present');
    });
    test(`${label}: ลา 08:30-12:00 มีเวลาเข้า 11:50 (ก่อนลาจบ) => ไม่สาย`, () => {
      const r = abs({ leaves: [mk('sick', '08:30', '12:00')], att: { [day]: { checkIn: '11:50', checkOut: '17:40', status: 'late' } } }, day);
      assert.strictEqual(r.status, 'present');
    });
    test(`${label}: ใบ am เริ่ม 08:40 (เลยเวลาเข้างานนิดเดียว) มาก่อนลาจบ 11:00 => ไม่สาย`, () => {
      const r = abs({ leaves: [mk('annual', '08:40', '13:30')], att: { [day]: { checkIn: '11:00', checkOut: '17:40', status: 'late' } } }, day);
      assert.strictEqual(r.status, 'present');
    });
  }
  if (side === 'client') {
    const lateOf = (first, end = '12:00', out = '17:33') => {
      const mk = { id: nextId++, userId: 7, type: 'sick', status: 'approved', dateFrom: MON, dateTo: MON, days: 0, hourlyStart: '08:30', hourlyEnd: end };
      return abs({ leaves: [mk], att: { [MON]: back(first, out) } }).__lateMin;
    };
    test('นาทีสาย: ลาถึง 12:00 กลับ 13:18 = 18 นาที (ไม่นับพักเที่ยง)', () => assert.strictEqual(lateOf('13:18'), 18));
    test('นาทีสาย: ลาถึง 12:00 กลับ 14:36 = 96 นาที', () => assert.strictEqual(lateOf('14:36'), 96));
    test('นาทีสาย: ลาถึง 13:30 กลับ 13:45 = 15 นาที', () => assert.strictEqual(lateOf('13:45', '13:30'), 15));
    test('นาทีสาย: ไม่สายคือ 0', () => assert.strictEqual(lateOf('13:00'), 0));
  }
  test('lateAfterLeaveMin: ตารางค่า (พักเที่ยง 12:00-13:00 ไม่นับ)', () => {
    const f = lalFn(side);
    assert.strictEqual(f(720, 798), 18);      // 12:00 -> 13:18
    assert.strictEqual(f(720, 876), 96);      // 12:00 -> 14:36
    assert.strictEqual(f(810, 825), 15);      // 13:30 -> 13:45
    assert.strictEqual(f(630, 760), 90);      // 10:30 -> 12:40 (หัก 40 นาทีพักเที่ยง)
    assert.strictEqual(f(720, 750), 0);       // กลับกลางพักเที่ยง
    assert.strictEqual(f(720, 700), 0);       // มาก่อนลาจบ
  });
}

// ===== เจ้าของตัดสิน 2026-12-25 (ข้อ ข ค ง) =====
for (const side of ['server', 'client']) {
  const label = `${side} 2026-12-25`;
  const mk = (type, from, to) => ({ id: nextId++, userId: 7, type, status: 'approved', dateFrom: MON, dateTo: MON, days: 0, hourlyStart: from, hourlyEnd: to });
  const day = (leaves, rec, user) => run(side, { user: user || U(), leaves, att: rec ? { [MON]: rec } : {} }, MON);
  const after = first => ({ firstScanAfterCutoff: first, checkOut: '17:33', doorScans: [first, '17:33'], status: 'not-clocked-in' });
  test(`${label}: ลา 08:30-11:30 กลับ 13:18 => สาย (48 นาที)`, () => {
    const r = day([mk('annual', '08:30', '11:30')], after('13:18'));
    assert.strictEqual(r.status, 'late');
    if (side === 'client') assert.strictEqual(r.__lateMin, 48);
  });
  test(`${label}: ลา 08:30-11:30 สแกนครั้งเดียว 17:33 => สาย (สแกนแรกคือเข้างาน)`, () => {
    assert.strictEqual(day([mk('annual', '08:30', '11:30')], after('17:33')).status, 'late');
  });
  test(`${label}: ป่วย 08:30-10:00 + พักร้อน 10:00-12:00 ไม่สแกน => ขาดหลังเวลาลา 270`, () => {
    const r = day([mk('sick', '08:30', '10:00'), mk('annual', '10:00', '12:00')]);
    assert.strictEqual(r.absentMinutes, hr(270)); assert.strictEqual(r.status, 'absent');
  });
  test(`${label}: พักร้อน 08:30-10:00 + ป่วย 10:00-12:00 ไม่สแกน => ไม่ขาด`, () => {
    assert.strictEqual(day([mk('annual', '08:30', '10:00'), mk('sick', '10:00', '12:00')]).absentMinutes, 0);
  });
  test(`${label}: พักร้อน 08:30-10:30 + ป่วย 14:00-15:00 ไม่สแกน => ขาดเฉพาะช่องว่าง 150`, () => {
    assert.strictEqual(day([mk('annual', '08:30', '10:30'), mk('sick', '14:00', '15:00')]).absentMinutes, hr(150));
  });
  test(`${label}: พักร้อน 10:00-11:00 เข้าครั้งแรก 10:40 ลืมสแกนออก => ไม่ขาด สาย 90`, () => {
    const r = day([mk('annual', '10:00', '11:00')], { checkIn: '10:40', doorScans: ['10:40'], status: 'late' });
    assert.strictEqual(r.absentMinutes, 0); assert.strictEqual(r.status, 'late');
    if (side === 'client') assert.strictEqual(r.__lateMin, 90);
  });
  test(`${label}: เข้า 08:20 กลับ 10:40 ก่อนลาจบ แล้วลืมสแกนออก => ไม่ขาด (เจ้าของตัดสิน 2026-12-25)`, () => {
    const r = day([mk('annual', '10:00', '11:00')], { checkIn: '08:20', lastScan: '10:40', doorScans: ['08:20', '10:40'], status: 'present' });
    assert.strictEqual(r.absentMinutes, 0);
  });
  const back1130 = { checkIn: '08:30', lastScan: '11:30', doorScans: ['08:30', '11:30'], status: 'present' };
  test(`${label}: ลา 10:00-11:00 สแกน 08:30 แล้ว 11:30 => สาย 30`, () => {
    const r = day([mk('annual', '10:00', '11:00')], back1130);
    assert.strictEqual(r.status, 'late'); assert.strictEqual(r.absentMinutes, 0);
    if (side === 'client') assert.strictEqual(r.__lateMin, 30);
  });
  test(`${label}: กลับตรงเวลาแล้วสแกนอีกทีตอนพักเที่ยง/เย็น => ไม่สาย`, () => {
    const l = [mk('annual', '10:00', '11:00')];
    assert.strictEqual(day(l, { checkIn: '08:30', checkOut: '12:20', doorScans: ['08:30', '10:55', '11:45', '12:20'], status: 'present' }).status, 'present');
  });
  test(`${label}: คนขับไม่ถูกนับสายจากการกลับช้า`, () => {
    assert.strictEqual(day([mk('annual', '10:00', '11:00')], back1130, U({ role: 'driver' })).status, 'present');
  });
  test(`${label}: ได้รับยกเว้นแล้ว => ไม่สาย ไม่มีนาทีสาย`, () => {
    const exc = { id: nextId++, userId: 7, type: 'excused', status: 'approved', dateFrom: MON, dateTo: MON };
    const r = day([mk('annual', '10:00', '11:00'), exc], back1130);
    assert.strictEqual(r.status, 'present');
    if (side === 'client') assert.strictEqual(r.__lateMin, 0);
  });
}

// ===== รีวิว Opus 2026-12-25 รอบกฎใหม่ =====
for (const side of ['server', 'client']) {
  const label = `${side} รีวิว`;
  const mk = (type, from, to) => ({ id: nextId++, userId: 7, type, status: 'approved', dateFrom: MON, dateTo: MON, days: 0, hourlyStart: from, hourlyEnd: to });
  const day = (leaves, rec) => run(side, { user: U(), leaves, att: rec ? { [MON]: rec } : {} }, MON);
  const one = t => ({ checkIn: t, doorScans: [t], status: t > '08:30' ? 'late' : 'present' });
  test(`${label}: ใบต่อกันแล้วมีสแกนเดียว ต้องไม่กลายเป็นขาด`, () => {
    // 2026-12-28 เจ้าของตัดสินรอบสุดท้าย: ลาพักร้อนเช้า มีสแกนกี่โมงก็ได้ = มาแล้ว
    assert.strictEqual(day([mk('annual', '08:30', '10:00'), mk('annual', '10:00', '12:00')], one('09:00')).absentMinutes, 0);
    assert.strictEqual(day([mk('sick', '08:30', '10:00'), mk('annual', '10:00', '12:00')], one('09:00')).absentMinutes, 0);
    assert.strictEqual(day([mk('annual', '10:00', '11:00'), mk('annual', '11:00', '12:00')], one('10:40')).absentMinutes, 0);
    // สแกนก่อนเวลาเริ่มลาก็นับว่ามาแล้ว (แทนคำตัดสิน 2026-12-25)
    assert.strictEqual(day([mk('annual', '08:30', '10:00'), mk('annual', '10:00', '12:00')], one('08:20')).absentMinutes, 0);
  });
  test(`${label}: แก้เวลาเข้าเป็น 08:30 ต้องไม่ทำให้กลายเป็นขาด`, () => {
    const fix = { id: nextId++, userId: 7, type: 'time-correction', status: 'approved', dateFrom: MON, dateTo: MON, correctionField: 'checkIn', correctedTime: '08:30' };
    assert.strictEqual(day([mk('annual', '10:00', '11:00'), fix], one('10:40')).absentMinutes, 0);
  });
  const pm = t => ({ firstScanAfterCutoff: t, checkOut: t, doorScans: [t], status: 'not-clocked-in' });
  test(`${label}: ลาบ่าย 14:00-15:00 มาครั้งแรก 14:30 => ขาดช่วงก่อนลา 270 หลังลาไม่นับ`, () => {
    assert.strictEqual(day([mk('annual', '14:00', '15:00')], pm('14:30')).absentMinutes, hr(270));
    assert.strictEqual(day([mk('annual', '14:00', '15:00')], pm('15:10')).absentMinutes, hr(270));   // ก่อนใบลาขาด หลังใบลานับเป็นสาย
  });
  test(`${label}: ลาบ่าย มาครั้งแรกบ่าย แต่ได้แก้เวลาเข้าเป็น 08:30 แล้ว => ไม่ขาดช่วงเช้า`, () => {
    const fix = { id: nextId++, userId: 7, type: 'time-correction', status: 'approved', dateFrom: MON, dateTo: MON, correctionField: 'checkIn', correctedTime: '08:30' };
    assert.strictEqual(day([mk('annual', '14:00', '15:00'), fix], pm('14:30')).absentMinutes, 0);   // กลับทันเวลา ลืมสแกนออกไม่ใช่ขาด · เหลือเฉพาะหลังลาตามกติกาเดิม ช่วงเช้าไม่นับ
  });
  test(`${label}: ใบช่วงสายต่อกัน กลับตรงเวลาไม่ใช่สาย`, () => {
    const rec = t => ({ checkIn: '08:30', lastScan: t, doorScans: ['08:30', t], status: 'present' });
    assert.strictEqual(day([mk('annual', '09:30', '10:30'), mk('annual', '10:30', '11:30')], rec('11:30')).status, 'present');
    assert.strictEqual(day([mk('annual', '10:00', '11:00'), mk('sick', '11:00', '12:00')], rec('11:50')).status, 'present');
  });
  test(`${label}: ป่วยเช้าต่อพักร้อน / พักร้อนเช้าใบเดียว มีแค่สแกนก่อน 08:30 => ขาดหลังลาจบ`, () => {
    assert.strictEqual(day([mk('sick', '08:30', '10:00'), mk('annual', '10:00', '12:00')], one('08:20')).absentMinutes, hr(270));
    assert.strictEqual(day([mk('annual', '08:30', '12:00')], one('08:20')).absentMinutes, 0);
    // 2026-12-28 เจ้าของตัดสินรอบสุดท้าย: ลาพักร้อนเช้า มีสแกนกี่โมงก็ได้ = มาแล้ว
    assert.strictEqual(day([mk('annual', '08:30', '12:00')], one('10:40')).absentMinutes, 0);
  });
  test(`${label}: โควตาไม่พอ (quotaShort) => ส่วนที่ใบป่วยไม่ครอบนับขาด`, () => {
    const l = () => [mk('annual', '08:30', '10:30'), { ...mk('sick', '10:30', '14:00'), quotaShort: true }];
    assert.strictEqual(day(l(), null).absentMinutes, hr(210));
    assert.strictEqual(day(l(), one('08:40')).absentMinutes, hr(210));
  });
  const scans = (...t) => ({ checkIn: t[0], checkOut: t[t.length - 1], doorScans: t, status: 'present' });
  test(`${label}: ลา 10:00-11:00 ออก 10:00 กลับ 13:10 => สาย 70`, () => {
    const r = day([mk('annual', '10:00', '11:00')], scans('08:30', '10:01', '13:10', '17:35'));
    assert.strictEqual(r.status, 'late');
    if (side === 'client') assert.strictEqual(r.__lateMin, 70);
  });
  test(`${label}: ลา 10:00-11:00 มีแค่ 08:30 กับ 17:30 => สาย 330 ไม่ขาด`, () => {
    const r = day([mk('annual', '10:00', '11:00')], scans('08:30', '17:30'));
    assert.strictEqual(r.status, 'late'); assert.strictEqual(r.absentMinutes, 0);
    if (side === 'client') assert.strictEqual(r.__lateMin, 330);
  });
  const short = (e) => ({ ...mk('sick', '10:30', e), quotaShort: true });
  test(`${label}: โควตาไม่พอแล้วยื่นลาเพิ่มครอบช่วงที่เกิน => ไม่ขาดช่วงนั้น`, () => {
    const l = [mk('annual', '08:30', '10:30'), { ...mk('sick', '14:00', '15:00'), quotaShort: true }, mk('annual', '15:00', '17:30')];
    assert.strictEqual(day(l, one('08:40')).absentMinutes, 0);
    assert.strictEqual(day([mk('annual', '08:30', '10:30'), short('14:00'), mk('annual', '15:00', '17:30')], one('08:20')).absentMinutes, 60);
  });
  test(`${label}: ลาเช้าจาก 08:30 สแกน 08:20 ไม่ทำให้การกลับช้าหายไป`, () => {
    const l = () => [mk('annual', '08:30', '12:00')];
    const r = day(l(), scans('08:20', '14:00', '17:35'));
    assert.strictEqual(r.status, 'late'); if (side === 'client') assert.strictEqual(r.__lateMin, 60);
    const r2 = day(l(), scans('08:20', '17:35'));
    assert.strictEqual(r2.status, 'present'); // 2026-12-28 เจ้าของ: 17:35 คือสแกนออก ไม่ใช่กลับจากลา
    assert.strictEqual(day(l(), scans('08:20', '12:55', '17:35')).status, 'present');
  });
  test(`${label}: นาทีสายไม่นับชั่วโมงที่มีใบลาอื่นครอบ และไม่นับซ้ำ`, () => {
    const two = [mk('annual', '09:30', '10:30'), mk('annual', '11:00', '12:00')];
    if (side !== 'client') return;
    assert.strictEqual(day(two, scans('08:20', '13:10', '17:35')).__lateMin, 40);
    assert.strictEqual(day([mk('annual', '10:00', '11:00'), mk('annual', '14:00', '17:30')], scans('08:20', '17:35')).__lateMin, 120);
    assert.strictEqual(day([mk('annual', '10:00', '11:00')], scans('08:20', '01:00')).__lateMin, 330);
  });
  test(`${label}: มาครั้งแรกบ่าย นับขาดเฉพาะช่วงที่ไม่มีใบครอบก่อนมาถึง`, () => {
    assert.strictEqual(day([mk('annual', '10:00', '11:00'), mk('annual', '14:00', '15:00')], pm('14:30')).absentMinutes, hr(210));
    assert.strictEqual(day([mk('sick', '10:00', '11:00'), mk('annual', '14:00', '15:00')], pm('14:30')).absentMinutes, hr(210));
    assert.strictEqual(day([mk('annual', '10:00', '11:00')], pm('13:10')).absentMinutes, hr(90));
  });
  const pm2 = (a, b) => ({ firstScanAfterCutoff: a, checkOut: b, doorScans: [a, b], status: 'not-clocked-in' });
  test(`${label}: มาบ่ายแล้วสแกนออกตามปกติ ต้องนับจากสแกนแรก ไม่ใช่สแกนสุดท้าย`, () => {
    const l = () => [mk('annual', '14:00', '15:00')];
    assert.strictEqual(day(l(), pm2('14:30', '17:35')).absentMinutes, hr(270));
    assert.strictEqual(day(l(), pm2('13:10', '17:35')).absentMinutes, hr(220));
    assert.strictEqual(day(l(), pm2('15:10', '17:35')).absentMinutes, hr(270));
    assert.strictEqual(day([mk('annual', '10:00', '11:00')], pm2('13:10', '17:35')).absentMinutes, hr(90));
  });
  test(`${label}: สแกนสองครั้งติดกันตอนเลิกงาน ถือเป็นสแกนเดียว`, () => {
    assert.strictEqual(day([mk('annual', '14:00', '15:00')], pm2('17:33', '17:35')).absentMinutes, hr(270));
    assert.strictEqual(day([mk('annual', '10:00', '11:00')], pm2('17:33', '17:35')).absentMinutes, hr(90));
    assert.strictEqual(day([mk('annual', '10:00', '11:00')], pm2('17:35', '20:00')).absentMinutes, hr(90));
  });
  test(`${label}: ป่วยต่อท้ายครอบช่วงหลังให้อยู่แล้ว ไม่นับซ้ำ`, () => {
    assert.strictEqual(day([mk('annual', '14:00', '15:00'), mk('sick', '15:00', '16:00')], pm2('13:10', '14:01')).absentMinutes, hr(220));
  });
  test(`${label}: มาบ่ายก่อนใบลาเริ่ม แล้วไม่มีสแกนหลังลาจบ => ขาดทั้งก่อนมาถึงและหลังลา`, () => {
    assert.strictEqual(day([mk('annual', '14:00', '15:00')], pm('13:10')).absentMinutes, hr(370));
  });
  test(`${label}: สแกนเดียวหลังใบลาจบ บอกไม่ได้ว่ามาหรือกลับ => นับเฉพาะช่วงก่อนใบลา`, () => {
    assert.strictEqual(day([mk('annual', '14:00', '15:00')], pm('17:35')).absentMinutes, hr(270));
    assert.strictEqual(day([mk('annual', '10:00', '11:00')], pm('17:35')).absentMinutes, hr(90));
  });
  test(`${label}: นับว่ากลับเมื่อไม่เกิน 30 นาทีก่อนลาจบ (10:29 ยังไม่กลับ · 10:30 กลับแล้ว)`, () => {
    const l = () => [mk('annual', '10:00', '11:00')];
    const out = day(l(), scans('08:30', '10:29', '13:10', '17:35'));
    assert.strictEqual(out.status, 'late'); if (side === 'client') assert.strictEqual(out.__lateMin, 70);
    assert.strictEqual(day(l(), scans('08:30', '10:30', '13:10', '17:35')).status, 'present');
  });
  const late = r => { assert.strictEqual(r.status, 'late'); return side === 'client' ? r.__lateMin : null; };
  const is = (r, n) => { const m = late(r); if (side === 'client') assert.strictEqual(m, n); };
  test(`${label}: ลาบ่ายต้องสแกนภายในเวลาลาจบ -- สแกนเดียว 17:35 = ขาด 270 + สาย 150`, () => {
    const r = day([mk('annual', '14:00', '15:00')], pm('17:35'));
    assert.strictEqual(r.absentMinutes, hr(270)); is(r, 150);
    is(day([mk('annual', '14:00', '15:00')], pm('15:10')), 10);
    const m = day([mk('annual', '10:00', '11:00')], pm2('13:10', '17:35'));
    assert.strictEqual(m.absentMinutes, hr(90)); is(m, 70);
    const inside = day([mk('annual', '10:00', '11:00'), mk('annual', '14:00', '15:00')], pm('14:30'));
    assert.strictEqual(inside.absentMinutes, hr(210)); assert.notStrictEqual(inside.status, 'late');
    assert.notStrictEqual(day([mk('annual', '14:00', '15:00')], pm('14:30')).status, 'late');
  });
  test(`${label}: เข้าเช้าแล้ว ลาบ่าย ไม่สแกนกลับจนเลิกงาน = สาย · กลับทันไม่สาย`, () => {
    is(day([mk('annual', '14:00', '15:00')], scans('08:30', '17:35')), 150);
    is(day([mk('annual', '14:00', '15:00')], scans('08:30', '14:01', '17:35')), 150);
    assert.strictEqual(day([mk('annual', '14:00', '15:00')], scans('08:30', '14:01', '14:55', '17:35')).status, 'present');
    assert.strictEqual(day([mk('annual', '14:00', '17:30')], scans('08:30', '17:35')).status, 'present');
  });
  test(`${label}: ลาป่วยบ่ายโดยเช้าไม่สแกน ก็นับขาดช่วงเช้า`, () => {
    assert.strictEqual(day([mk('sick', '14:00', '15:00')], pm('17:35')).absentMinutes, hr(270));
  });
  const ret = t => ({ id: nextId++, userId: 7, type: 'time-correction', status: 'approved', dateFrom: MON, dateTo: MON, correctionField: 'returnTime', correctedTime: t });
  test(`${label}: ได้แก้ "เวลากลับจากลา" แล้ว => ไม่สาย · ยังรออนุมัติ => ยังสาย`, () => {
    const rec = scans('08:30', '17:35');
    assert.strictEqual(day([mk('annual', '10:00', '11:00'), ret('10:55')], rec).status, 'present');
    is(day([mk('annual', '10:00', '11:00'), { ...ret('10:55'), status: 'pending-md' }], rec), 330);
    is(day([mk('annual', '10:00', '11:00'), ret('11:20')], rec), 20);
    const r = day([mk('annual', '10:00', '11:00'), ret('10:55')], rec);
    assert.strictEqual(r.checkIn, '08:30'); assert.strictEqual(r.checkOut, '17:35');
  });
  // รีวิว Opus รอบ 6
  const A = () => mk('annual', '10:00', '11:00'), B = () => mk('annual', '14:00', '15:00');
  test(`${label}: แก้เวลากลับ ต้องไม่ลบขาดช่วงเช้า`, () => {
    const r = day([A(), ret('10:55')], pm('17:35'));
    assert.strictEqual(r.absentMinutes, hr(90)); assert.notStrictEqual(r.status, 'late');
    // 2026-12-25 (เจ้าของตัดสิน): เวลากลับอนุมัติแล้ว = อยู่ทำงานตั้งแต่นั้น ขาดเฉพาะ 08:30-10:00 (เดิมนับ 420)
    assert.strictEqual(day([A(), ret('10:55')], null).absentMinutes, hr(90));
    assert.strictEqual(day([ret('10:55')], null).absentMinutes, 480);
  });
  test(`${label}: แก้เวลากลับก่อนใบจบ แล้วลืมสแกนออก ไม่เป็นขาด`, () => {
    assert.strictEqual(day([A(), ret('10:55')], { checkIn: '08:20', doorScans: ['08:20'], status: 'present' }).absentMinutes, 0);
    assert.strictEqual(day([B(), ret('14:55')], { checkIn: '08:20', lastScan: '14:02', doorScans: ['08:20', '14:02'], status: 'present' }).absentMinutes, 0);
  });
  test(`${label}: แก้เวลากลับที่อยู่ใน 15 นาทีแรกของใบ ก็นับ`, () => {
    assert.strictEqual(day([A(), ret('10:10')], scans('08:20', '17:35')).status, 'present');
    assert.strictEqual(day([B(), ret('14:15')], scans('08:20', '17:35')).status, 'present');
  });
  test(`${label}: ลาเช้า+ลาบ่าย ไม่นับนาทีสายซ้ำ`, () => {
    const l = () => [mk('annual', '08:30', '10:30'), B()];
    // สแกนเดียวตอนเลิกงาน: ช่วงก่อนใบบ่ายขาด 150 · หลังใบบ่ายสาย 150 (ไม่นับซ้อนกับกติกาสายตอนมาถึง)
    const one = day(l(), pm('17:35'));
    assert.strictEqual(one.absentMinutes, hr(150)); is(one, 150);
    is(day(l(), pm2('15:20', '17:35')), 170);
  });
  test(`${label}: สองใบกลางวัน ลำดับที่ยื่นแก้เวลาไม่เปลี่ยนผล`, () => {
    const l = () => [mk('annual', '10:00', '11:00'), mk('annual', '14:00', '15:00')];
    for (const t of [[ret('10:55'), ret('14:55')], [ret('14:55'), ret('10:55')]]) {
      assert.strictEqual(day([...l(), ...t], scans('08:20', '17:35')).status, 'present');
    }
  });
  // เจ้าของตัดสิน 2026-12-25: สแกนกลับทันเวลาแล้วลืมสแกนออก ไม่นับขาด
  test(`${label}: กลับตรงเวลาแล้วลืมสแกนออก => ไม่ขาด ไม่สาย`, () => {
    const rec = (...t) => ({ checkIn: t[0], lastScan: t[t.length - 1], doorScans: t, status: 'present' });
    const r = day([mk('annual', '14:00', '15:00')], rec('08:20', '14:01', '14:55'));
    assert.strictEqual(r.absentMinutes, 0); assert.strictEqual(r.status, 'present');
    assert.strictEqual(day([mk('annual', '10:00', '12:00')], rec('08:20', '10:01', '12:50')).absentMinutes, 0);
    assert.strictEqual(day([mk('annual', '14:00', '15:00')], rec('08:20', '14:05')).absentMinutes, hr(150));   // ขาออก ยังขาด
  });
  test(`${label}: ลาพักร้อนสองใบ สแกนเดียว 13:10 => หลังใบที่สองนับขาดด้วย`, () => {
    const rec = { firstScanAfterCutoff: '13:10', lastScan: '13:10', checkOut: '13:10', doorScans: ['13:10'], status: 'not-clocked-in' };
    assert.strictEqual(day([mk('annual', '10:00', '11:00'), mk('annual', '14:00', '15:00')], rec).absentMinutes, 240);
    assert.strictEqual(day([mk('annual', '10:00', '11:00'), mk('sick', '14:00', '15:00')], rec).absentMinutes, hr(90));
  });
  test(`${label}: ลาเช้า+ลาบ่าย มาครั้งแรกใน 15 นาทีแรกของใบบ่าย => หลังใบบ่ายไม่ขาด`, () => {
    const rec = { firstScanAfterCutoff: '14:10', lastScan: '14:10', checkOut: '14:10', doorScans: ['14:10'], status: 'not-clocked-in' };
    const r = day([mk('annual', '08:30', '10:30'), mk('annual', '14:00', '15:00')], rec);
    assert.strictEqual(r.absentMinutes, day([mk('annual', '08:30', '10:30'), mk('annual', '14:00', '15:00')], { ...rec, firstScanAfterCutoff: '14:30', lastScan: '14:30', checkOut: '14:30', doorScans: ['14:30'] }).absentMinutes);
  });
  test(`${label}: ลา 10:00-12:00 สแกนกลับ 13:00 ไม่สาย · 13:10 สาย 10`, () => {
    const l = () => [mk('annual', '10:00', '12:00')];
    assert.strictEqual(day(l(), scans('08:30', '13:00', '17:35')).status, 'present');
    const r = day(l(), scans('08:30', '13:10', '17:35'));
    assert.strictEqual(r.status, 'late');
    if (side === 'client') assert.strictEqual(r.__lateMin, 10);
  });
  if (side === 'client') test(`${label}: สองใบช่วงสายไม่ต่อกัน หักออกจากนาทีสายทั้งสองใบ`, () => {
    assert.strictEqual(day([mk('annual', '09:30', '10:30'), mk('annual', '11:00', '12:00')], one('11:30')).__lateMin, 90);
  });
}

// ===== เจ้าของตัดสิน 2026-12-25: สแกนนับว่า "กลับจากลา" เมื่ออยู่ไม่เกิน 30 นาทีก่อนลาจบ (แทนข้อยกเว้นพักเที่ยง) =====
for (const side of ['server', 'client']) {
  const l = () => [{ id: nextId++, userId: 7, type: 'annual', status: 'approved', dateFrom: MON, dateTo: MON, days: 0, hourlyStart: '13:00', hourlyEnd: '14:00' }];
  const day = (...t) => run(side, { user: U(), leaves: l(), att: { [MON]: { checkIn: t[0], lastScan: t[t.length - 1], checkOut: t[t.length - 1], doorScans: t, status: 'present' } } }, MON);
  const late210 = r => { assert.strictEqual(r.status, 'late'); if (side === 'client') assert.strictEqual(r.__lateMin, 210); };
  test(`${side} 30 นาที: ลืมสแกนออกพัก ไปลาแล้วไม่กลับ => ขาด 210`, () => assert.strictEqual(day('08:20', '12:50', '13:05').absentMinutes, hr(210)));
  test(`${side} 30 นาที: สแกน 13:10 อาจแค่แวะเอาของ => สาย 210`, () => late210(day('08:20', '12:05', '13:10', '17:35')));
  test(`${side} 30 นาที: 12:58 ก่อนใบลา ไม่มีสแกนช่วงลาจบ => สาย 210`, () => late210(day('08:20', '12:05', '12:58', '17:35')));
  test(`${side} 30 นาที: 13:29 ยังไม่นับ · 13:30 นับ`, () => {
    late210(day('08:20', '13:29', '17:35'));
    assert.strictEqual(day('08:20', '13:30', '17:35').status, 'present');
  });
}

// ===== รีวิว Opus 2026-12-25: ใบเช้าที่ถูกย่อแล้ว เวลากลับที่อนุมัติคือหลักฐานว่ามาถึง =====
for (const side of ['server', 'client']) {
  const l = () => [
    { id: nextId++, userId: 7, type: 'annual', status: 'approved', dateFrom: MON, dateTo: MON, days: 0, hourlyStart: '08:30', hourlyEnd: '10:30' },
    { id: nextId++, userId: 7, type: 'time-correction', status: 'approved', dateFrom: MON, dateTo: MON, correctionField: 'returnTime', correctedTime: '10:15' }];
  const day = rec => run(side, { user: U(), leaves: l(), att: rec ? { [MON]: rec } : {} }, MON);
  const fine = r => { assert.notStrictEqual(r.status, 'late'); assert.strictEqual(r.absentMinutes, 0); };
  test(`${side} เวลากลับใบเช้า: ลืมสแกน มีสแกนแค่ 11:50, 17:35 => ไม่สาย ไม่ขาด`, () =>
    fine(day({ checkIn: '11:50', checkOut: '17:35', doorScans: ['11:50', '17:35'], status: 'late' })));
  test(`${side} เวลากลับใบเช้า: สแกนแรกหลังบ่าย => ไม่สาย ไม่ขาด`, () =>
    fine(day({ firstScanAfterCutoff: '13:05', checkOut: '17:35', doorScans: ['13:05', '17:35'], status: 'not-clocked-in' })));
  test(`${side} เวลากลับใบเช้า: ไม่มีสแกนเลย => ไม่ขาดเพิ่ม`, () => assert.strictEqual(day(null).absentMinutes, 0));
}

// ===== เจ้าของตัดสิน 2026-12-25: เวลากลับที่อนุมัติ = อยู่ทำงานตั้งแต่เวลานั้น แม้ทั้งวันไม่มีสแกน ช่วงก่อนใบลายังขาด =====
for (const side of ['server', 'client']) {
  const day = (start, end, back) => run(side, { user: U(), leaves: [
    { id: nextId++, userId: 7, type: 'annual', status: 'approved', dateFrom: MON, dateTo: MON, days: 0, hourlyStart: start, hourlyEnd: end },
    { id: nextId++, userId: 7, type: 'time-correction', status: 'approved', dateFrom: MON, dateTo: MON, correctionField: 'returnTime', correctedTime: back }], att: {} }, MON);
  test(`${side} ไม่มีสแกน ลา 13:00-14:00 กลับ 13:50 => ขาดเฉพาะ 08:30-12:00`, () =>
    assert.strictEqual(day('13:00', '14:00', '13:50').absentMinutes, hr(210)));
  test(`${side} ไม่มีสแกน ลา 10:00-11:00 กลับ 10:15 => ขาดเฉพาะ 08:30-10:00`, () =>
    assert.strictEqual(day('10:00', '11:00', '10:15').absentMinutes, hr(90)));
}

// ===== รีวิว Opus 2026-12-25: การยื่นเวลากลับต้องไม่ทำให้ขาดมากกว่าไม่ยื่น · ช่วงโควตาไม่พอบวกรวม ไม่ใช่เลือกมากสุด =====
for (const side of ['server', 'client']) {
  const lv = (type, a, b, over = {}) => ({ id: nextId++, userId: 7, type, status: 'approved', dateFrom: MON, dateTo: MON, days: 0, hourlyStart: a, hourlyEnd: b, ...over });
  const back = t => ({ id: nextId++, userId: 7, type: 'time-correction', status: 'approved', dateFrom: MON, dateTo: MON, correctionField: 'returnTime', correctedTime: t });
  const absent = leaves => run(side, { user: U(), leaves, att: {} }, MON).absentMinutes;
  test(`${side} ป่วยเช้าครอบทั้งวันอยู่แล้ว ยื่นเวลากลับ => ไม่ขาดเพิ่ม`, () =>
    assert.strictEqual(absent([lv('sick', '08:30', '10:30'), lv('sick', '15:00', '16:00'), back('15:10')]), 0));
  test(`${side} กลับจากใบเช้าบ่าย + ใบป่วยโควตาไม่พอ => บวกสองช่วง`, () =>
    assert.strictEqual(absent([lv('annual', '10:00', '11:00'), lv('sick', '14:00', '15:00', { quotaShort: true }), back('10:55')]), 240));
}

// ===== เจ้าของสั่ง 2026-12-25: ตั้งแต่ 1 ม.ค. 2027 ขาดหักเต็มชั่วโมง (ปัดขึ้น ต่อวัน) ก่อนหน้านั้นตามนาที =====
for (const side of ['server', 'client']) {
  for (const [date, want] of [['2026-12-31', 210], ['2027-01-04', 240]]) {
    test(`${side} กลับ 13:50 ไม่มีสแกน วันที่ ${date} => ${want}`, () => {
      const lv = over => ({ id: nextId++, userId: 7, status: 'approved', dateFrom: date, dateTo: date, days: 0, ...over });
      const leaves = [lv({ type: 'sick', hourlyStart: '13:00', hourlyEnd: '14:00' }), lv({ type: 'time-correction', correctionField: 'returnTime', correctedTime: '13:50' })];
      assert.strictEqual(run(side, { user: U(), leaves, att: {} }, date).absentMinutes, want);
    });
  }
}

// ===== เจ้าของตัดสิน 2026-12-28: มาสายแล้วลาเฉพาะบ่ายได้ เช้าบันทึกตามจริง =====
for (const side of ['server', 'client']) {
  const mk = (from, to) => ({ id: nextId++, userId: 7, type: 'annual', status: 'approved', dateFrom: MON, dateTo: MON, days: 0, hourlyStart: from, hourlyEnd: to });
  const day = (leaves, rec) => run(side, { user: U(), leaves, att: { [MON]: rec } }, MON);
  test(`${side} 2026-12-28: มา 11:40 ลา 13:30-17:30 => สาย ไม่ขาด`, () => {
    const r = day([mk('13:30', '17:30')], { checkIn: '11:40', doorScans: ['11:40'], status: 'late' });
    assert.strictEqual(r.status, 'late'); assert.strictEqual(r.absentMinutes, 0);
  });
  test(`${side} 2026-12-28: มา 14:00 ลา 13:30-17:30 => ช่วงเช้าขาด 4 ชม.`, () => {
    const r = day([mk('13:30', '17:30')], { firstScanAfterCutoff: '14:00', checkOut: '14:00', doorScans: ['14:00'], status: 'not-clocked-in' });
    assert.strictEqual(r.absentMinutes, 240);
  });
}

// ===== 2026-12-28 (เจ้าของสั่งแก้): มาก่อนลาเช้าแล้วสแกนออกตอนเย็น ต้องไม่กลายเป็นกลับจากลาสาย =====
for (const side of ['server', 'client']) {
  for (const [type, end] of [['annual', '10:30'], ['annual', '13:30'], ['sick', '10:30']]) {
    test(`${side} สแกนออกเย็น: ${type} 08:30-${end} มา 08:20 ออก 17:00/17:35 => ไม่สาย`, () => {
      for (const out of ['17:00', '17:35']) {
        const l = [{ id: nextId++, userId: 7, type, status: 'approved', dateFrom: MON, dateTo: MON, days: 0, hourlyStart: '08:30', hourlyEnd: end }];
        const r = run(side, { user: U(), leaves: l, att: { [MON]: { checkIn: '08:20', lastScan: out, checkOut: out, doorScans: ['08:20', out], status: 'present' } } }, MON);
        assert.strictEqual(r.status, 'present', out);
      }
    });
  }
}

// ===== เจ้าของตัดสิน 2026-12-28: ใบพักร้อนเช้าสองใบเว้นช่วง ใช้กฎเดียวกับใบเดียว =====
for (const side of ['server', 'client']) {
  const mk = (a, b) => ({ id: nextId++, userId: 7, type: 'annual', status: 'approved', dateFrom: MON, dateTo: MON, days: 0, hourlyStart: a, hourlyEnd: b });
  const day = (leaves, ...t) => run(side, { user: U(), leaves, att: t.length ? { [MON]: { checkIn: t[0], lastScan: t[t.length - 1], checkOut: t[t.length - 1], doorScans: t, status: 'present' } } : {} }, MON);
  const split = () => [mk('08:30', '10:30'), mk('11:00', '12:00')];
  test(`${side} ใบเช้าเว้นช่วง: สแกน 08:20 (ออกหรือไม่ออก) => ไม่ขาด ไม่สาย`, () => {
    for (const scans of [['08:20'], ['08:20', '17:35']]) {
      const r = day(split(), ...scans);
      assert.strictEqual(r.absentMinutes, 0, scans.join());
      assert.strictEqual(r.status, 'present', scans.join());
    }
  });
  test(`${side} ใบเช้าเว้นช่วง: ไม่มีสแกน => ยังขาด`, () => assert.ok(day(split()).absentMinutes > 0));
  test(`${side} ใบเช้า + ใบบ่ายเว้นช่วง: สแกนเช้าครั้งเดียว => ช่วงหลังใบบ่ายยังขาด`, () =>
    assert.strictEqual(day([mk('08:30', '10:30'), mk('14:00', '16:00')], '08:20').absentMinutes, 120));
}

console.log(`\n${passed} passed`);
