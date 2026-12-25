// งานที่เขียนใบลาจริง: runSickExtensions -> applyReturnShorten / applySickExtensions (เจ้าของสั่ง 2026-12-25)
// ตัววางแผนมียามอยู่แล้ว (sick-auto-extend, return-shorten) ไฟล์นี้ยามขั้น "เขียนข้อมูล": ต่อ -> ย่อ -> ถอน ครบรอบ
// รันซ้ำไม่เปลี่ยน และงวดที่ปิดแล้วไม่ถูกแตะ · ยอดโควตาคงเหลือเป็นตัวแทน (stub) ที่คิดจากชั่วโมงบนใบ
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'attendance-server/backend/server.js'), 'utf8');
function extractFunction(name) {
  const m = new RegExp(`^function ${name}\\(`, 'm').exec(SRC);
  if (!m) throw new Error(`function ${name} not found`);
  const i = SRC.indexOf(') {', m.index) + 2;
  for (let j = i, d = 0; j < SRC.length; j++) {
    if (SRC[j] === '{') d++;
    else if (SRC[j] === '}' && !--d) return SRC.slice(m.index, j + 1);
  }
  throw new Error(`unbalanced ${name}`);
}
function constStmt(name) {
  const m = new RegExp(`^const ${name}\\s*= [^;]+;`, 'm').exec(SRC);
  if (!m) throw new Error(`const ${name} not found`);
  return m[0];
}
const runStart = SRC.indexOf('const runSickExtensions = ');
const RUN_SRC = SRC.slice(runStart, SRC.indexOf('function applySickExtensions()', runStart));
const CODE = [
  ...['LUNCH_START_MIN', 'LUNCH_END_MIN', 'BUSINESS_DAY_START_MINS', 'SICK_EXTEND_FROM', 'OWNER_USER_ID'].map(constStmt),
  ...['hourlyLeaveChargedMinutes', 'returnFromMin', 'lateNightCheckoutMins', 'addDaysToDateStr', 'quotaExtendEnd',
    'planSickExtensions', 'planReturnShorten', 'applyReturnShorten', 'applySickExtensions'].map(extractFunction),
  RUN_SRC,
  'this.run = runSickExtensions; this.charged = hourlyLeaveChargedMinutes;',
].join('\n');

const D = '2027-01-04';                 // วันจันทร์
let nextId = 1;
const lv = (type, a, b, over = {}) => ({ id: nextId++, userId: 17, type, status: 'approved', dateFrom: D, dateTo: D, days: 0, hourlyStart: a, hourlyEnd: b, ...over });
const ret = t => ({ id: nextId++, userId: 17, type: 'time-correction', status: 'approved', dateFrom: D, dateTo: D, correctionField: 'returnTime', correctedTime: t });

function world(leaves, { quota = 100000, md = false, locked = false, confirmed = false } = {}) {
  const w = { leaves, saves: 0, cf: 0, quota, review: [], owner: [] };
  const ctx = {
    console: { log() {}, error: (...a) => { throw new Error(a.join(' ')); } },
    withLeavesLock: fn => () => fn(),
    readLeaves: () => JSON.parse(JSON.stringify(w.leaves)),
    saveLeaves: next => { w.saves++; w.leaves = JSON.parse(JSON.stringify(next)); },
    readUsers: () => [{ id: 17, role: 'user', name: 'A' }, { id: 18, role: 'user', name: 'B' }],
    readJSON: () => ({}),
    // คนอื่นสแกนออกจากเครื่อง = เครื่องสแกนไม่ล่ม
    buildAttendanceLogForUser: u => (u.id === 17 ? { [D]: { checkIn: '08:20', doorScans: ['08:20'] } }
      : { [D]: { checkOut: '17:35', checkOutSource: 'device' } }),
    bangkokYmd: () => ({ h: 9 }), bangkokDateStr: () => '2027-01-05',
    getAppSettings: () => ({}), absenceRulesOn: () => true,
    isPublicHoliday: () => false, isCompanyTripDay: () => false,
    mdApprovedPeriodInRange: () => md, lockedPeriodInRange: () => locked, accountingConfirmedInRange: () => confirmed,
    leaveBalanceRemainingMinutes: (all, user, type) => w.quota - all
      .filter(l => l.userId === user.id && l.type === type && l.status === 'approved')
      .reduce((s, l) => s + ctx.charged(l.hourlyStart, l.hourlyEnd), 0),
    refreshSnapshottedCarryForward: () => { w.cf++; },
    broadcast() {}, broadcastLeaveUpdated() {}, sendPushToUser: (to, payload, inbox) => { if (inbox.kind === 'leave-auto-extended') w.owner.push(to); return Promise.resolve(); }, getTypeLabel: t => t,
    notifyMdAccounting: (payload, inbox, except) => w.review.push({ inbox, except }),
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  w.run = () => ctx.run();
  w.used = id => { const l = w.leaves.find(x => x.id === id); return ctx.charged(l.hourlyStart, l.hourlyEnd); };
  w.end = id => w.leaves.find(x => x.id === id).hourlyEnd;
  return w;
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}

test('ป่วย: ต่อ -> ยื่นเวลากลับ (ย่อ+คืน) -> ถอนใบเวลากลับ -> ต่อเท่าเดิม', () => {
  const sick = lv('sick', '13:00', '16:00');
  const w = world([sick]);
  w.run();
  assert.strictEqual(w.end(sick.id), '17:30');
  const extended = w.used(sick.id);
  w.leaves.push(ret('14:10'));
  w.run();
  assert.strictEqual(w.end(sick.id), '15:00');
  assert.strictEqual(w.used(sick.id), 120);
  w.leaves = w.leaves.filter(l => l.type !== 'time-correction');
  w.run();
  assert.strictEqual(w.end(sick.id), '17:30');
  assert.strictEqual(w.used(sick.id), extended);
});

test('รันซ้ำแล้วไม่เขียนอีก', () => {
  const w = world([lv('sick', '13:00', '16:00')]);
  w.run();
  const saves = w.saves, snapshot = JSON.stringify(w.leaves);
  w.run(); w.run();
  assert.strictEqual(w.saves, saves);
  assert.strictEqual(JSON.stringify(w.leaves), snapshot);
});

test('ต่อใบ => แจ้ง MD/บัญชีครั้งเดียว (ไม่ซ้ำเจ้าของใบ) · รันซ้ำไม่แจ้งอีก', () => {
  const sick = lv('sick', '13:00', '16:00');
  const w = world([sick]);
  w.run(); w.run();
  assert.strictEqual(w.review.length, 1);
  assert.strictEqual(w.review[0].inbox.kind, 'leave-auto-extended');
  assert.strictEqual(w.review[0].inbox.params.end, '17:30');
  assert.strictEqual(w.review[0].inbox.params.restored, false);
  assert.strictEqual(w.review[0].except, 17);
  assert.deepStrictEqual(w.owner, [7]);          // เจ้าของระบบได้ด้วย ครั้งเดียว
});

test('โควตาไม่พอ => ต่อเท่าที่เหลือและติด quotaShort · โควตากลับมา => ต่อจนครบ', () => {
  const sick = lv('sick', '13:00', '16:00');
  const w = world([sick], { quota: 240 });
  w.run();
  assert.strictEqual(w.end(sick.id), '17:00');
  assert.strictEqual(w.leaves[0].quotaShort, true);
  assert.ok(w.used(sick.id) <= 240);
  w.quota = 100000;
  w.run();
  assert.strictEqual(w.end(sick.id), '17:30');
  assert.strictEqual(w.leaves[0].quotaShort, false);
});

test('พักร้อน: ยื่นเวลากลับคืนชั่วโมงและคิดยอดยกไปใหม่ · ถอนแล้วกลับเป็นใบเดิม', () => {
  const a = lv('annual', '13:00', '17:00');
  const w = world([a, ret('13:50')]);
  w.run();
  assert.strictEqual(w.end(a.id), '14:00');
  assert.strictEqual(w.used(a.id), 60);
  assert.strictEqual(w.cf, 1);
  w.leaves = w.leaves.filter(l => l.type !== 'time-correction');
  w.run();
  assert.strictEqual(w.end(a.id), '17:00');
  assert.strictEqual(w.leaves[0].returnShortened, null);
});

for (const flag of ['md', 'locked', 'confirmed']) {
  test(`งวดปิด (${flag}) => ไม่ต่อ ไม่ย่อ ไม่เขียน`, () => {
    const leaves = [lv('sick', '13:00', '16:00'), lv('annual', '09:30', '12:00', { userId: 18 }), { ...ret('10:20'), userId: 18 }];
    const w = world(leaves, { [flag]: true });
    w.run();
    assert.strictEqual(w.saves, 0);
  });
}

test('MD อนุมัติแล้ว => ใบที่เคยต่อไว้ไม่ถูกคืน', () => {
  const sick = lv('sick', '13:00', '17:30', { autoExtended: { fromEnd: '16:00' } });
  const w = world([sick, ret('14:10')], { md: true });
  w.run();
  assert.strictEqual(w.saves, 0);
});

console.log(`hourly-leave-jobs: ${passed} passed`);
