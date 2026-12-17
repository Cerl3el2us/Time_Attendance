// หน้าสรุป Upcountry ของรอบเดือน (2026-12-13 เจ้าของสั่ง): ใครไปที่ไหน วันไหน กี่โมง
// จัดตามพนักงาน · MD, บัญชี, ผู้จัดการ เห็นทุกคน · (2026-12-17) ผู้ได้สิทธิ์ Upcountry เห็นเฉพาะของตัวเอง
// รันฟังก์ชันจริงจากซอร์สใน vm
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const APP = read('attendance/js/app.js');
const HTML = read('attendance/index.html');

function load(...names) {
  const ctx = {
    currentLang: 'th',
    L: (en, th) => th,
    fmtDate: d => d.toISOString().slice(0, 10),
    t: k => k,
  };
  vm.createContext(ctx);
  for (const name of ['escapeHtml', 'isVoidLeaveStatus', 'upcountryLocationsOf', ...names]) {
    const m = new RegExp(`^function ${name}\\([\\s\\S]*?^}`, 'm').exec(APP);
    assert.ok(m, `function ${name} not found`);
    vm.runInContext(m[0], ctx);
  }
  return ctx;
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { process.exitCode = 1; console.log('  FAIL', name, '\n      ', e.message); }
}

const USERS = [
  { id: 1, name: 'สมหญิง', employeeNo: '12', role: 'user' },
  { id: 2, name: 'สมชาย', employeeNo: '3', role: 'driver' },
];
const rec = (id, userId, dateFrom, status, locations, extra) =>
  ({ id, userId, type: 'upcountry', dateFrom, status, locations, ...extra });
const LEAVES = [
  rec(1, 2, '2026-11-20', 'approved', [{ time: '08:00', name: 'ก่อนรอบ' }]),
  rec(2, 2, '2026-11-21', 'approved', [{ time: '08:30', name: 'โคราช' }, { time: '13:00', name: 'อมตะ' }]),
  rec(3, 2, '2026-12-20', 'pending', [{ time: '09:00', name: 'ระยอง' }]),
  rec(4, 2, '2026-12-21', 'approved', [{ time: '08:00', name: 'หลังรอบ' }]),
  rec(5, 1, '2026-12-01', 'rejected', [{ time: '', name: 'ถูกปฏิเสธ' }]),
  rec(6, 1, '2026-12-02', 'cancelled', [{ time: '', name: 'ยกเลิก' }]),
  rec(7, 1, '2026-12-03', 'revoked', [{ time: '', name: 'เพิกถอน' }]),
  rec(8, 1, '2026-12-04', 'approved', undefined, { reason: 'แหลมฉบัง' }),
  { id: 9, userId: 1, type: 'annual', dateFrom: '2026-12-05', status: 'approved' },
];
const groups = q => load('upcountrySummaryGroups').upcountrySummaryGroups(LEAVES, USERS, '2026-11-21', '2026-12-20', q || '');
const plain = v => JSON.parse(JSON.stringify(v));

test('เอาเฉพาะใบ upcountry ในรอบ (รวมวันแรกและวันสุดท้าย) ที่ไม่ถูกยกเลิก เรียงตามรหัสพนักงาน', () => {
  const g = plain(groups());
  assert.deepStrictEqual(g.map(x => [x.user.name, x.days.map(d => d.date), x.stopCount]), [
    ['สมชาย', ['2026-11-21', '2026-12-20'], 3],
    ['สมหญิง', ['2026-12-04'], 1],
  ]);
});

test('ใบที่ยังไม่อนุมัติติดธง pending และใบเก่าที่มีแค่ข้อความเดียวไม่มีเวลา', () => {
  const g = plain(groups());
  assert.deepStrictEqual(g[0].days.map(d => d.pending), [false, true]);
  assert.deepStrictEqual(g[1].days[0].stops, [{ time: '', name: 'แหลมฉบัง' }]);
});

test('ค้นด้วยสถานที่เหลือเฉพาะวันที่ตรง ค้นด้วยชื่อได้ทุกวันของคนนั้น', () => {
  assert.deepStrictEqual(plain(groups('ระยอง')).map(x => x.days.map(d => d.date)), [['2026-12-20']]);
  assert.deepStrictEqual(plain(groups('สมชาย')).map(x => x.days.length), [2]);
  assert.deepStrictEqual(plain(groups('ไม่มีที่นี่')), []);
});

test('ชื่อสถานที่ที่ผู้ใช้กรอกถูก escape · คนแรกกางไว้ คนอื่นพับ · ค้นหาแล้วกางหมด', () => {
  const ctx = load('upcountrySummaryGroups', 'upcountryStopHtml', 'upcountrySummaryHtml');
  const g = ctx.upcountrySummaryGroups([rec(1, 2, '2026-12-01', 'approved', [{ time: '', name: '<img src=x>' }]),
    rec(2, 1, '2026-12-01', 'approved', [{ time: '10:00', name: 'A' }])], USERS, '2026-11-21', '2026-12-20', '');
  const html = ctx.upcountrySummaryHtml(g, false);
  assert.ok(!html.includes('<img'), 'ไม่ได้ escape');
  assert.ok(html.includes('&lt;img'));
  assert.ok(html.includes('ไม่ระบุเวลา'));
  assert.strictEqual((html.match(/<details[^>]* open/g) || []).length, 1);
  assert.strictEqual((ctx.upcountrySummaryHtml(g, true).match(/<details[^>]* open/g) || []).length, 2);
});

test('หน้าและเมนูมีอยู่จริง · ไม่ได้ปิดตาย role พนักงานอีกต่อไป แต่มีด่านตามสิทธิ์ Upcountry (2026-12-17)', () => {
  assert.ok(HTML.includes('id="page-upcountry-summary"'));
  assert.ok(APP.includes('data-page="upcountry-summary"'));
  const guard = /isStaffRole && \[([^\]]*)\]\.includes\(page\)/.exec(APP);
  assert.ok(guard && !guard[1].includes("'upcountry-summary'"), 'ยังปิดตาย upcountry-summary กับ staff อยู่');
  assert.ok(APP.includes("page === 'upcountry-summary' && !canSeeUpcountrySummary(viewRole)"), 'ไม่มีด่านตามสิทธิ์');
  assert.ok(/setBtnVisible\('\.nav-item\[data-page="upcountry-summary"\]', canSeeUpcountrySummary\(role\)\)/.test(APP), 'เมนูไม่ซ่อนตามสิทธิ์');
  assert.ok(/!canSeeUpcountrySummary\(viewRole\)\) \{ box\.innerHTML = ''/.test(APP), 'หน้าเรนเดอร์ไม่เช็กสิทธิ์');
});

test('canSeeUpcountrySummary: ผู้บริหารเห็นเสมอ · ที่เหลือตามตารางสิทธิ์ Upcountry', () => {
  const ctx = load('canSeeUpcountrySummary', 'isAllowanceEligible');
  ctx.DEFAULT_ALLOWANCE_ELIGIBILITY = { upcountry: ['md', 'manager', 'user', 'driver'] };
  const all = ['md', 'accounting', 'manager', 'superadmin', 'user', 'driver', 'marketing'];
  ctx.APP_SETTINGS = { allowanceEligibility: { upcountry: ['manager', 'user'] } }; // ค่าจริงบนระบบ 2026-12-17
  assert.deepStrictEqual(all.map(ctx.canSeeUpcountrySummary), [true, true, true, true, true, false, false]);
  ctx.APP_SETTINGS = { allowanceEligibility: { upcountry: ['driver'] } };
  assert.deepStrictEqual(all.map(ctx.canSeeUpcountrySummary), [true, true, true, true, false, true, false]);
});

test('onlyUserId: ได้เฉพาะของคนนั้น แม้ค้นด้วยชื่อสถานที่ของอีกคน', () => {
  const f = load('upcountrySummaryGroups').upcountrySummaryGroups;
  assert.deepStrictEqual(plain(f(LEAVES, USERS, '2026-11-21', '2026-12-20', 'โคราช', 1)), []);
  assert.deepStrictEqual(plain(f(LEAVES, USERS, '2026-11-21', '2026-12-20', '', 2)).map(g => g.user.id), [2]);
  assert.deepStrictEqual(plain(f(LEAVES, USERS, '2026-11-21', '2026-12-20', '', 1)).map(g => g.user.id), [1]);
  assert.strictEqual(f(LEAVES, USERS, '2026-11-21', '2026-12-20', '', null).length, 2); // null = ทุกคน (เดิม)
});

// 2026-12-17 (ผู้ตรวจอิสระ): ยามกันข้อมูลรั่วต้องจับที่ "ตัวเรนเดอร์" ไม่ใช่แค่ฟังก์ชันกรอง ·
// ถ้าใครลบ onlyOwn ออกจาก renderUpcountrySummary พนักงานทุกคนจะเห็นของทุกคนและเทสต์อื่นยังเขียว
function renderAs(role, userId, extra) {
  const ctx = load('renderUpcountrySummary', 'canSeeUpcountrySummary', 'summaryNeedsPersonPicked', 'summaryPickPersonHtml', 'isAllowanceEligible',
    'upcountrySummaryGroups', 'hasUpcountryLocation', 'upcountryStopHtml', 'upcountrySummaryHtml');
  const els = {
    'ucs-list': { innerHTML: '' }, 'ucs-period': { value: '0', innerHTML: '' }, 'ucs-search': { value: '' },
    'ucs-view-person': { setAttribute() {} }, 'ucs-view-date': { setAttribute() {} },
  };
  Object.assign(ctx, {
    document: { getElementById: id => els[id] || null },
    effectiveRole: () => role, currentUser: { id: userId },
    APP_SETTINGS: { allowanceEligibility: { upcountry: ['manager', 'user'] } },
    DEFAULT_ALLOWANCE_ELIGIBILITY: { upcountry: ['md', 'manager', 'user', 'driver'] },
    getPeriodOptions: () => [{ index: 0, label: 'รอบ' }],
    getPeriodBounds: () => ({ start: '2026-11-21', end: '2026-12-20' }), localDateStr: d => d,
    DATA_LEAVES: [rec(31, 1, '2026-12-03', 'approved', [{ time: '', name: 'ของสมหญิง' }]),
      rec(32, 2, '2026-12-04', 'approved', [{ time: '', name: 'ของสมชาย' }])],
    DATA_USERS: USERS, upcountrySummaryView: 'person',
    isSuperAdmin: () => false, isImpersonatingPerson: () => false,
    ...(extra || {}),
  });
  ctx.renderUpcountrySummary();
  return els['ucs-list'].innerHTML;
}
test('renderUpcountrySummary: พนักงานที่ได้สิทธิ์เห็นเฉพาะของตัวเอง · ผู้จัดการเห็นทุกคน · role ไม่มีสิทธิ์ได้หน้าว่าง', () => {
  const own = renderAs('user', 1);
  assert.ok(own.includes('ของสมหญิง') && !own.includes('ของสมชาย'), 'พนักงานเห็นของคนอื่น');
  const mgr = renderAs('manager', 99);
  assert.ok(mgr.includes('ของสมหญิง') && mgr.includes('ของสมชาย'), 'ผู้จัดการไม่เห็นทุกคน');
  assert.strictEqual(renderAs('driver', 2), '', 'คนขับ (ไม่มีสิทธิ์) ต้องไม่เห็นอะไร');
});

// 2026-12-17 (ผู้ตรวจอิสระ): ตอนเปิดแอป applyRolePermissions() รันก่อนค่าตั้งจริงโหลดเสร็จ จึงใช้ค่าเริ่มต้นที่ให้
// คนขับมีสิทธิ์ Upcountry ⇒ คนขับที่ค้างหน้านี้ไว้จะไม่ถูกเด้งออกหลังค่าจริงมา (เหมือนบั๊กปุ่ม 2026-08-13)
test('leaveSummaryPageIfNotAllowed: หลังโหลดค่าตั้ง เด้งออกจากหน้าสรุปที่ role นี้ไม่มีสิทธิ์', () => {
  const run = (page, role, upcountryList) => {
    const ctx = load('leaveSummaryPageIfNotAllowed', 'canSeeUpcountrySummary', 'canSeeMileageSummary', 'isAllowanceEligible');
    const calls = [];
    Object.assign(ctx, { currentPage: page, effectiveRole: () => role, navigateTo: p => calls.push(p),
      APP_SETTINGS: { allowanceEligibility: { upcountry: upcountryList, longDistance: ['driver'] } },
      DEFAULT_ALLOWANCE_ELIGIBILITY: { upcountry: [], longDistance: [] } });
    ctx.leaveSummaryPageIfNotAllowed();
    return calls;
  };
  assert.deepStrictEqual(run('upcountry-summary', 'driver', ['manager', 'user']), ['checkin']);
  assert.deepStrictEqual(run('upcountry-summary', 'user', ['manager', 'user']), []);
  assert.deepStrictEqual(run('upcountry-summary', 'accounting', []), []);
  assert.deepStrictEqual(run('mileage-summary', 'user', ['user']), ['checkin']);
  assert.deepStrictEqual(run('mileage-summary', 'driver', []), []);
  assert.deepStrictEqual(run('checkin', 'driver', []), []);
  assert.ok(/loadSettingsFromBackend\(\)\.then\(\(\) => \{[\s\S]{0,1800}?leaveSummaryPageIfNotAllowed\(\);/.test(APP),
    'ไม่ได้เรียกหลังโหลดค่าตั้ง');
});

// 2026-12-17 (ผู้ตรวจอิสระข้อ 2 · เจ้าของสั่งแก้): superadmin สลับดู role พนักงาน/คนขับ/การตลาดโดยไม่เลือกคน ⇒ ตัวกรอง "ของตัวเอง"
// ใช้ไอดีของ superadmin ซึ่งไม่มีรายการ ⇒ หน้าว่างโดยไม่บอกเหตุผล · ต้องขึ้นข้อความให้ไปเลือกคนในช่อง "ดูเป็น"
test('superadmin ดูแทน role พนักงานโดยไม่เลือกคน ได้ข้อความให้เลือกคน ไม่ใช่หน้าว่างเฉยๆ', () => {
  const sa = { isSuperAdmin: () => true, isImpersonatingPerson: () => false };
  assert.ok(renderAs('user', 99, sa).includes('ucs-pick-person'), 'ไม่มีข้อความให้เลือกคน');
  assert.ok(!renderAs('manager', 99, sa).includes('ucs-pick-person'), 'role ที่เห็นทุกคนไม่ควรถูกขอให้เลือกคน');
  const picked = renderAs('user', 1, { isSuperAdmin: () => true, isImpersonatingPerson: () => true });
  assert.ok(picked.includes('ของสมหญิง') && !picked.includes('ucs-pick-person'), 'เลือกคนแล้วต้องเห็นของคนนั้น');
  assert.ok(!renderAs('user', 1).includes('ucs-pick-person'), 'พนักงานจริงต้องไม่เห็นข้อความนี้');
});

// ข้อ 1: สลับ role/คนตอนอยู่หน้าสรุป ⇒ navigateTo ของ role ใหม่ปฏิเสธแล้ว return ทิ้งหน้าเก่าค้าง ⇒ ต้องเด้งออกก่อน navigateTo
test('สลับ role หรือคนที่ดูแทน แล้วเด้งออกจากหน้าสรุปที่ role ใหม่ไม่มีสิทธิ์ (ทั้งสองทางสลับ)', () => {
  for (const fn of ['onRolePreviewChange', 'onPreviewUserChange']) {
    const body = new RegExp(`^function ${fn}\\([\\s\\S]*?^}`, 'm').exec(APP);
    assert.ok(body, fn + ' not found');
    const i = body[0].indexOf('leaveSummaryPageIfNotAllowed()');
    const j = body[0].indexOf('navigateTo(currentPage)');
    assert.ok(i > 0 && j > i, `${fn} ต้องเรียก leaveSummaryPageIfNotAllowed() ก่อน navigateTo(currentPage)`);
  }
});

test('onlyUserId: ใบทำงานวันหยุดที่กรอกสถานที่ของตัวเองขึ้น ของคนอื่นไม่ขึ้น', () => {
  const ctx = load('upcountrySummaryGroups', 'hasUpcountryLocation');
  const hw = (id, userId, name) => ({ id, userId, type: 'holiday-work', dateFrom: '2026-12-06', status: 'approved',
    locations: [{ time: '', name }], workStartTime: '08:00', workEndTime: '17:00' });
  const L2 = [hw(20, 1, 'ของฉัน'), hw(21, 2, 'ของเพื่อน')];
  const g = plain(ctx.upcountrySummaryGroups(L2, USERS, '2026-11-21', '2026-12-20', '', 1));
  assert.deepStrictEqual(g.map(x => x.days[0].stops.map(s => s.name)), [['ของฉัน']]);
});

test('ตามวันที่: เรียงวันเก่าไปใหม่ สองคนวันเดียวกันอยู่วันเดียวเรียงตามรหัส ป้ายรอติดเฉพาะคนที่รอ', () => {
  const ctx = load('upcountrySummaryGroups', 'upcountrySummaryByDate', 'upcountryStopHtml', 'upcountrySummaryDateHtml');
  const g = ctx.upcountrySummaryGroups([
    rec(1, 1, '2026-12-02', 'pending', [{ time: '10:00', name: '<i>ชล' }]),
    rec(2, 2, '2026-12-02', 'approved', [{ time: '08:00', name: 'A' }, { time: '', name: 'B' }]),
    rec(3, 2, '2026-12-01', 'approved', [{ time: '09:00', name: 'C' }]),
  ], USERS, '2026-11-21', '2026-12-20', '');
  const dates = ctx.upcountrySummaryByDate(g);
  assert.deepStrictEqual(plain(dates).map(d => [d.date, d.people.map(x => [x.user.id, x.pending]), d.stopCount]), [
    ['2026-12-01', [[2, false]], 1],
    ['2026-12-02', [[2, false], [1, true]], 3],
  ]);
  const html = ctx.upcountrySummaryDateHtml(dates);
  assert.ok(!html.includes('<i>') && html.includes('&lt;i&gt;ชล'));
  assert.strictEqual((html.match(/รออนุมัติ/g) || []).length, 1);
  assert.ok(!html.includes('<details'), 'มุมมองตามวันที่กางทุกวันเสมอ');
});

test('มีปุ่มสลับสองมุมมอง', () => {
  assert.ok(HTML.includes("setUpcountrySummaryView('person')") && HTML.includes("setUpcountrySummaryView('date')"));
});

test('ข้างชื่อแสดงตำแหน่งงาน (เจ้าของสั่ง) ถ้าไม่ได้กรอกไว้จึงใช้ชื่อบทบาท', () => {
  const ctx = load('upcountrySummaryGroups', 'upcountrySummaryByDate', 'upcountryStopHtml', 'upcountrySummaryHtml', 'upcountrySummaryDateHtml');
  const users = [{ ...USERS[0], position: 'Sales <Engineer>' }, USERS[1]];
  const g = ctx.upcountrySummaryGroups([rec(1, 1, '2026-12-01', 'approved', [{ time: '', name: 'A' }]),
    rec(2, 2, '2026-12-01', 'approved', [{ time: '', name: 'B' }])], users, '2026-11-21', '2026-12-20', '');
  for (const html of [ctx.upcountrySummaryHtml(g, true), ctx.upcountrySummaryDateHtml(ctx.upcountrySummaryByDate(g))]) {
    assert.ok(html.includes('Sales &lt;Engineer&gt;'));
    assert.ok(!html.includes('role_user') && html.includes('role_driver'));
  }
});

// 2026-12-13 (เจ้าของสั่ง "ถ้าใช่รวมด้วย"): ทริปทำงานวันหยุดอยู่ในหน้าสรุปด้วย
const hw = (id, userId, dateFrom, status, locations, extra) =>
  ({ id, userId, type: 'holiday-work', dateFrom, status, locations, workStartTime: '09:00', workEndTime: '16:20', ...extra });
const hwGroups = list => load('hasUpcountryLocation', 'upcountrySummaryGroups')
  .upcountrySummaryGroups(list, USERS, '2026-11-21', '2026-12-20', '');

test('ใบทำงานวันหยุดที่กรอกสถานที่แสดงด้วย เวลาเป็นเวลาเริ่ม-เลิกงาน · ออฟฟิศ (ไม่กรอก) และใบยกเลิกไม่แสดง', () => {
  const g = plain(hwGroups([
    hw(1, 2, '2026-11-29', 'approved', [{ name: 'ระยอง' }]),
    hw(2, 2, '2026-11-28', 'approved', [], { reason: 'เคลียร์งานที่ออฟฟิศ' }),
    hw(3, 2, '2026-12-06', 'cancelled', [{ name: 'ยกเลิก' }]),
    hw(4, 2, '2026-12-13', 'pending', [{ name: 'ชลบุรี' }]),
  ]));
  assert.deepStrictEqual(g[0].days, [
    { date: '2026-11-29', stops: [{ time: '09:00–16:20', name: 'ระยอง', holidayWork: true }], pending: false },
    { date: '2026-12-13', stops: [{ time: '09:00–16:20', name: 'ชลบุรี', holidayWork: true }], pending: true },
  ]);
});

test('ป้ายทำงานวันหยุดขึ้นเฉพาะสถานที่จากใบทำงานวันหยุด ทั้งสองมุมมอง', () => {
  const ctx = load('hasUpcountryLocation', 'upcountrySummaryGroups', 'upcountrySummaryByDate', 'upcountryStopHtml', 'upcountrySummaryHtml', 'upcountrySummaryDateHtml');
  const g = ctx.upcountrySummaryGroups([
    rec(1, 2, '2026-11-29', 'approved', [{ time: '08:00', name: 'A' }]),
    hw(2, 2, '2026-11-29', 'approved', [{ name: 'B' }]),
  ], USERS, '2026-11-21', '2026-12-20', '');
  assert.strictEqual(g[0].days.length, 1);
  for (const html of [ctx.upcountrySummaryHtml(g, true), ctx.upcountrySummaryDateHtml(ctx.upcountrySummaryByDate(g))]) {
    assert.strictEqual((html.match(/ทำงานวันหยุด/g) || []).length, 1);
  }
});

test('วันเดียวกันมีทั้งใบอนุมัติแล้วและใบรอ: ติดป้ายเฉพาะสถานที่ที่รอ ไม่ติดทั้งวัน', () => {
  const ctx = load('hasUpcountryLocation', 'upcountrySummaryGroups', 'upcountrySummaryByDate', 'upcountryStopHtml', 'upcountrySummaryHtml', 'upcountrySummaryDateHtml');
  const g = ctx.upcountrySummaryGroups([
    rec(1, 2, '2026-11-29', 'approved', [{ time: '08:00', name: 'อนุมัติแล้ว' }]),
    hw(2, 2, '2026-11-29', 'pending', [{ name: 'ยังรอ' }]),
  ], USERS, '2026-11-21', '2026-12-20', '');
  assert.deepStrictEqual(plain([g[0].days[0].pending, g[0].days[0].stops.map(s => !!s.pending)]), [false, [false, true]]);
  for (const html of [ctx.upcountrySummaryHtml(g, true), ctx.upcountrySummaryDateHtml(ctx.upcountrySummaryByDate(g))]) {
    assert.strictEqual((html.match(/รออนุมัติ/g) || []).length, 1);
    assert.ok(html.indexOf('รออนุมัติ') > html.indexOf('ยังรอ'), 'ป้ายต้องอยู่ที่สถานที่ที่รอ');
  }
});

console.log(`\nupcountry-summary: ${passed} passed`);
