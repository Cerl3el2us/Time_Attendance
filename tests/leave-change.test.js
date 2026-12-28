// เปลี่ยนใบลาเต็มวันเป็นรายชั่วโมงเมื่อมาทำงานจริง (เจ้าของสั่ง 2026-12-28)
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

function loader(file) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  return name => {
    const m = new RegExp(`^function ${name}\\(`, 'm').exec(src);
    if (!m) throw new Error(`function ${name} not found in ${file}`);
    const i = src.indexOf(') {', m.index) + 2;
    for (let j = i, d = 0; j < src.length; j++) {
      if (src[j] === '{') d++;
      else if (src[j] === '}' && !--d) return src.slice(m.index, j + 1);
    }
    throw new Error(`unbalanced ${name}`);
  };
}
const server = loader('attendance-server/backend/server.js');

// วันทำงาน = จันทร์-ศุกร์ (ไม่มีวันหยุดนักขัตฤกษ์ในชุดทดสอบ)
const PRELUDE = `
const HHMM_RE = /^\\d{1,2}:\\d{2}$/;
const LEAVE_CHANGE_FROM = '2026-12-28';
const isPublicHoliday = () => false;
const ta_localDateStr = d => d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
const isVoidLeaveStatus = s => ['rejected','cancelled','revoked'].includes(s);
const getAppSettings = () => ({ leave: {} });
const nextId = a => a.reduce((m, x) => Math.max(m, x.id), 0) + 1;
`;
const ctx = {};
vm.createContext(ctx);
vm.runInContext(PRELUDE + ['deriveLeaveDaysCount', 'addDaysToDateStr', 'hourlyLeaveChargedMinutes', 'leaveMinutesOf',
  'leaveChangeError', 'applyLeaveChange'].map(server).join('\n') +
  '\nObject.assign(this, { leaveMinutesOf, leaveChangeError, applyLeaveChange });', ctx);

// 2027-01-04 = จันทร์
const full = (over = {}) => ({ id: 1, userId: 7, type: 'annual', status: 'approved', dateFrom: '2027-01-04', dateTo: '2027-01-04', days: 1, approver: 'MD', ...over });
const change = (date, over = {}) => ({ id: 2, userId: 7, type: 'annual', status: 'pending-md', dateFrom: date, dateTo: date, days: 0, hourlyStart: '08:30', hourlyEnd: '13:30', replacesLeaveId: 1, ...over });
let n = 0;
function test(name, fn) { try { fn(); n++; } catch (e) { console.log(`  FAIL ${name}: ${e.message}`); process.exitCode = 1; } }
const apply = leaves => ctx.applyLeaveChange(leaves, 2, 'MD', '2027-01-05T00:00:00.000Z');
const spans = (leaves, status) => leaves.filter(l => l.status === status && !l.hourlyStart).map(l => `${l.dateFrom}..${l.dateTo}=${l.days}`).sort();

test('คำขอที่ยังไม่อนุมัติไม่กินโควตา', () => {
  assert.strictEqual(ctx.leaveMinutesOf(change('2027-01-04')), 0);
});
test('ใบวันเดียว: ใบเดิมเป็น cancelled ชี้ไปใบใหม่ · ใบใหม่คิด 4 ชม.', () => {
  const leaves = [full(), change('2027-01-04')];
  assert.strictEqual(apply(leaves), true);
  assert.strictEqual(leaves[0].status, 'cancelled');
  assert.strictEqual(leaves[0].cancelledWith, 2);
  assert.strictEqual(leaves[1].replacesLeaveId, undefined);
  assert.strictEqual(leaves[1].changedFromLeaveId, 1);
  assert.strictEqual(ctx.leaveMinutesOf(leaves[1]), 240);
  assert.strictEqual(leaves.length, 2);
});
test('หลายวันเปลี่ยนวันกลาง: เหลือก่อน/หลัง และประวัติวันที่ถูกแทน', () => {
  const leaves = [full({ dateTo: '2027-01-08', days: 5 }), change('2027-01-06')];
  assert.strictEqual(apply(leaves), true);
  assert.deepStrictEqual(spans(leaves, 'approved'), ['2027-01-04..2027-01-05=2', '2027-01-07..2027-01-08=2']);
  assert.deepStrictEqual(spans(leaves, 'cancelled'), ['2027-01-06..2027-01-06=1']);
  assert.strictEqual(leaves[0].id, 1);
  assert.strictEqual(new Set(leaves.map(l => l.id)).size, leaves.length);
});
test('เปลี่ยนวันแรก / วันสุดท้าย', () => {
  const a = [full({ dateTo: '2027-01-06', days: 3 }), change('2027-01-04')];
  apply(a);
  assert.deepStrictEqual(spans(a, 'approved'), ['2027-01-05..2027-01-06=2']);
  const b = [full({ dateTo: '2027-01-06', days: 3 }), change('2027-01-06')];
  apply(b);
  assert.deepStrictEqual(spans(b, 'approved'), ['2027-01-04..2027-01-05=2']);
});
test('ส่วนที่เหลือมีแต่เสาร์อาทิตย์ ไม่กลายเป็นใบ days:0', () => {
  const leaves = [full({ dateFrom: '2027-01-08', dateTo: '2027-01-11', days: 2 }), change('2027-01-11')];
  apply(leaves);
  assert.deepStrictEqual(spans(leaves, 'approved'), ['2027-01-08..2027-01-10=1']);
});
test('สองคำขอในใบหลายวันเดียวกัน: อนุมัติวันแรกแล้ว วันหลังยังอนุมัติได้', () => {
  const leaves = [full({ dateTo: '2027-01-08', days: 5 }), change('2027-01-05'), change('2027-01-07', { id: 3 })];
  assert.strictEqual(apply(leaves), true);
  assert.strictEqual(ctx.applyLeaveChange(leaves, 3, 'MD', '2027-01-09T00:00:00.000Z'), true);
  assert.deepStrictEqual(spans(leaves, 'approved'), ['2027-01-04..2027-01-04=1', '2027-01-06..2027-01-06=1', '2027-01-08..2027-01-08=1']);
});
test('ใบเดิมไม่ approved แล้ว => ไม่ทำอะไร', () => {
  const leaves = [full({ status: 'revoked' }), change('2027-01-04')];
  const before = JSON.stringify(leaves);
  assert.strictEqual(apply(leaves), false);
  assert.strictEqual(JSON.stringify(leaves), before);
});
test('ด่านตรวจคำขอ', () => {
  const err = (leaves, req, today = '2027-01-04') => ctx.leaveChangeError(leaves, req, today);
  const req = change('2027-01-04', { id: undefined });
  assert.strictEqual(err([full()], req), null);
  assert.strictEqual(err([full({ userId: 8 })], req), 'bad-original');
  assert.strictEqual(err([full({ type: 'sick' })], req), 'bad-original');
  assert.strictEqual(err([full({ status: 'pending-md' })], req), 'bad-original');
  assert.strictEqual(err([full({ days: 0, hourlyStart: '08:30', hourlyEnd: '12:00' })], req), 'not-full-day');
  assert.strictEqual(err([full()], req, '2027-01-03'), 'bad-date');
  assert.strictEqual(err([full()], change('2027-01-05'), '2027-01-09'), 'bad-date');
  assert.strictEqual(err([full({ dateFrom: '2027-01-08', dateTo: '2027-01-11', days: 2 })], change('2027-01-09'), '2027-01-11'), 'bad-date');
  assert.strictEqual(err([full()], change('2027-01-04', { hourlyStart: '', hourlyEnd: '' })), 'not-hourly');
  assert.strictEqual(err([full(), change('2027-01-04')], req), 'duplicate');
  assert.strictEqual(err([full(), change('2027-01-04', { status: 'rejected' })], req), null);
});

test('ใบคาบปีใหม่: เปลี่ยนได้ ทุกท่อนหักโควตาตามวันเริ่มของใบเดิม', () => {
  const ny = full({ dateFrom: '2026-12-28', dateTo: '2027-01-08', days: 10 });
  assert.strictEqual(ctx.leaveChangeError([ny], change('2027-01-05'), '2027-01-09'), null);
  const leaves = [{ ...ny }, change('2027-01-05')];
  assert.strictEqual(apply(leaves), true);
  assert.deepStrictEqual([...new Set(leaves.map(l => l.quotaDate))], ['2026-12-28']);
  assert.strictEqual(leaves.length, 4);
});
test('เปลี่ยนวันแรก แล้วเปลี่ยนท่อนที่เหลืออีกครั้ง ยังหักตามใบแรกสุด', () => {
  const leaves = [full({ dateFrom: '2026-12-31', dateTo: '2027-01-05', days: 4 }), change('2026-12-31')];
  apply(leaves);
  assert.strictEqual(leaves[0].dateFrom, '2027-01-01');
  assert.strictEqual(leaves[0].quotaDate, '2026-12-31');
  leaves.push(change('2027-01-04', { id: 9 }));
  assert.strictEqual(ctx.applyLeaveChange(leaves, 9, 'MD', '2027-01-09T00:00:00.000Z'), true);
  assert.deepStrictEqual([...new Set(leaves.map(l => l.quotaDate))], ['2026-12-31']);
});
test('ทุกจุดคิดยอดลาอ่าน quotaDate ก่อน dateFrom (หลังบ้านและหน้าเว็บ)', () => {
  const sites = {
    'attendance-server/backend/server.js': ['earnedDayBlockingLeaves', 'carryForwardForfeitMinutes', 'leaveMinutesOnOrBefore', 'leaveBalanceRemainingMinutes', 'annualLeaveRemainingMinutes'],
    'attendance/js/app.js': ['earnedDayBlockingLeaves', 'carryForwardForfeitMinutes', 'leaveMinutesOnOrBefore'] };
  for (const [file, names] of Object.entries(sites)) for (const name of names) {
    assert.ok(loader(file)(name).includes('quotaDate'), `${file} ${name}`);
  }
});
test('ใบที่ถูกแทนจดว่าใบไหนมาแทน ประวัติจะไม่บอกว่าพนักงานยกเลิกเอง', () => {
  const one = [full(), change('2027-01-04')];
  apply(one);
  assert.strictEqual(one[0].replacedByLeaveId, 2);
  const many = [full({ dateTo: '2027-01-08', days: 5 }), change('2027-01-06')];
  apply(many);
  assert.strictEqual(many.find(l => l.status === 'cancelled').replacedByLeaveId, 2);
  assert.strictEqual(many[0].replacedByLeaveId, undefined);
});
test('ช่วงใหม่ต้องสั้นกว่าทั้งวัน', () => {
  assert.strictEqual(ctx.leaveChangeError([full()], change('2027-01-04', { hourlyStart: '00:00', hourlyEnd: '23:59' }), '2027-01-04'), 'not-hourly');
  assert.strictEqual(ctx.leaveChangeError([full()], change('2027-01-04', { hourlyStart: '08:30', hourlyEnd: '17:30' }), '2027-01-04'), 'not-hourly');
});

// ── หน้าเว็บ: วันไหนขึ้นการ์ด ──
const app = loader('attendance/js/app.js');
const web = {};
vm.createContext(web);
vm.runInContext(`const LEAVE_CHANGE_FROM = '2026-12-28';
const localDateStr = d => d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
const deriveLeaveDaysCount = s => [0, 6].includes(new Date(s + 'T12:00:00').getDay()) ? 0 : 1;
` + app('leaveChangeCandidates') + '\nthis.f = leaveChangeCandidates;', web);
const cand = (leaves, log, today = '2027-01-08') => web.f(leaves, log, 7, today).map(c => c.date).join(',');
const scan = (...d) => Object.fromEntries(d.map(x => [`7_${x}`, { doorScans: ['12:55'] }]));

test('การ์ด: เฉพาะใบเต็มวันของตัวเองที่มีสแกนและยังไม่ตอบ', () => {
  assert.strictEqual(cand([full()], scan('2027-01-04')), '2027-01-04');
  assert.strictEqual(cand([full()], {}), '');
  assert.strictEqual(cand([full({ userId: 8 })], scan('2027-01-04')), '');
  assert.strictEqual(cand([full({ days: 0, hourlyStart: '08:30', hourlyEnd: '12:00' })], scan('2027-01-04')), '');
  assert.strictEqual(cand([full({ noWorkDates: ['2027-01-04'] })], scan('2027-01-04')), '');
  assert.strictEqual(cand([full(), change('2027-01-04')], scan('2027-01-04')), '');
  assert.strictEqual(cand([full(), change('2027-01-04', { status: 'rejected' })], scan('2027-01-04')), '');
  assert.strictEqual(cand([full({ dateFrom: '2026-12-24', dateTo: '2026-12-24' })], scan('2026-12-24')), '');
  assert.strictEqual(cand([full()], scan('2027-01-04'), '2027-01-03'), '');
  assert.strictEqual(cand([full({ dateTo: '2027-01-08', days: 5 })], scan('2027-01-05', '2027-01-07')), '2027-01-05,2027-01-07');
});

console.log(`leave-change: ${n} passed`);
