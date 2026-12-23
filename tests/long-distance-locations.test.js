// เจ้าของ 2026-12-23: ฟอร์ม "แจ้ง Long Distance" ให้กรอกสถานที่ได้หลายช่องเหมือน Upcountry (เวลา + ชื่อ)
// เริ่มที่ 5 แถว มีปุ่ม "+ เพิ่มแถว" ถ้าไม่พอ · และสถานที่ต้องไปโผล่ในหน้าสรุปเลขไมล์รถ
// (ต่างจาก Upcountry: ไม่บังคับกรอก — ใบเลขไมล์ล้วนๆ ยังบันทึกได้เหมือนเดิม)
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

function extractConst(src, name) {
  const m = new RegExp(`^(?:const|let) ${name}\\s*=[^\\n]*;(?:[ \\t]*\\/\\/[^\\n]*)?[ \\t]*$`, 'm').exec(src);
  assert.ok(m, `const ${name} not found`);
  return m[0];
}
function load(src, names, consts, extra) {
  const ctx = { currentLang: 'th', L: (en, th) => th, t: k => k, fmtDate: d => d.toISOString().slice(0, 10), ...(extra || {}) };
  vm.createContext(ctx);
  for (const c of consts || []) vm.runInContext(extractConst(src, c), ctx);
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

// ---------- ฝั่งเซิร์ฟเวอร์ ----------
console.log('เซิร์ฟเวอร์');
const val = (ctx, name) => vm.runInContext(name, ctx); // const ระดับบนสุดไม่ติดเป็นคุณสมบัติของ ctx
const serverCtx = () => load(SERVER, ['validateLongDistanceLocations', 'validateLocationEntries'],
  ['LOCATION_NAME_MAX', 'HHMM_RE', 'LONG_DISTANCE_LOCATIONS_MAX']);
const stops = n => Array.from({ length: n }, (_, i) => ({ time: '09:00', name: 'ลูกค้า ' + (i + 1) }));

test('ใบ long-distance รับ locations ได้ (อยู่ในฟิลด์ของชนิดนี้) และไม่บังคับกรอก', () => {
  assert.ok(/'long-distance':\s*\['mileageStart', 'mileageEnd', 'distanceKm', 'longDistanceAllowance', 'locations'\]/.test(SERVER));
  const v = serverCtx().validateLongDistanceLocations;
  assert.strictEqual(v(undefined), null);
  assert.strictEqual(v([]), null, 'ใบเลขไมล์ล้วนๆ ไม่มีสถานที่ ต้องผ่าน');
});
test('ตรวจรายการ: 5 แถวผ่าน · เกินเพดานไม่ผ่าน · ชื่อว่าง/ยาวเกิน/เวลาผิดรูปแบบไม่ผ่าน · ไม่ใช่อาร์เรย์ไม่ผ่าน', () => {
  const ctx = serverCtx(); const v = ctx.validateLongDistanceLocations;
  assert.strictEqual(v(stops(5)), null);
  assert.strictEqual(v(stops(val(ctx, 'LONG_DISTANCE_LOCATIONS_MAX'))), null);
  assert.ok(v(stops(val(ctx, 'LONG_DISTANCE_LOCATIONS_MAX') + 1)));
  assert.ok(v([{ time: '09:00', name: '   ' }]));
  assert.ok(v([{ time: '09:00', name: 'x'.repeat(val(ctx, 'LOCATION_NAME_MAX') + 1) }]));
  assert.ok(v([{ time: '9am', name: 'ลูกค้า' }]));
  assert.ok(v('ลูกค้า'));
  assert.ok(v({ name: 'ลูกค้า' }));
});
test('เพดานฝั่งเซิร์ฟเวอร์ตรงกับฝั่งหน้าเว็บ (ที่นั่งเกินจากปุ่มเพิ่มแถวต้องไม่โดนปฏิเสธทีหลัง)', () => {
  const s = Number(/const LONG_DISTANCE_LOCATIONS_MAX = (\d+);/.exec(SERVER)[1]);
  const c = Number(/const LONG_DISTANCE_LOC_MAX = (\d+);/.exec(APP)[1]);
  assert.strictEqual(s, c);
});
test('POST และ PUT ไม่เอาตัวตรวจของ upcountry (1-6 แห่ง บังคับมี) มาตรวจ long-distance แต่ใช้ตัวตรวจของมันเอง', () => {
  const noCmt = SERVER.replace(/^[ \t]*\/\/[^\n]*$/gm, '');
  const sites = [];
  const re = /validateUpcountryLocations\(/g; let m;
  while ((m = re.exec(noCmt)) !== null) {
    if (noCmt.slice(Math.max(0, m.index - 9), m.index).endsWith('function ')) continue;
    const st = Math.max(noCmt.lastIndexOf(';', m.index), noCmt.lastIndexOf('{', m.index), noCmt.lastIndexOf('}', m.index)) + 1;
    sites.push(noCmt.slice(st, noCmt.indexOf(';', m.index) + 1));
  }
  const exempt = sites.filter(s => /'holiday-work'/.test(s));
  assert.strictEqual(exempt.length, 2);
  exempt.forEach(s => assert.ok(/'long-distance'/.test(s), 'ยังไม่ยกเว้น long-distance: ' + s.replace(/\s+/g, ' ')));
  assert.ok((noCmt.match(/validateLongDistanceLocations\(/g) || []).length >= 3, 'ต้องถูกเรียกทั้ง POST และ PUT (+ นิยาม)');
});

// ---------- ฟอร์ม ----------
console.log('ฟอร์ม');
function fakeDom() {
  const container = { innerHTML: '', insertAdjacentHTML(_p, h) { this.innerHTML += h; }, querySelectorAll: () => [] /* no pickers in this stand-in */ };
  const inputs = {};
  const els = new Proxy({ 'longdistance-locations': container }, {
    get(t, id) {
      if (id in t) return t[id];
      if (/^longdistance-loc-(time|name)-\d+$/.test(id)) return (inputs[id] = inputs[id] || { value: '' });
      return undefined;
    },
  });
  return { container, inputs, document: { getElementById: id => els[id] } };
}
const FORM_FNS = ['resetLongDistanceLocations', 'addLongDistanceLocRow', 'readLongDistanceLocations', 'longDistanceLocRowHtml'];
const FORM_CONSTS = ['LONG_DISTANCE_LOC_DEFAULT_ROWS', 'LONG_DISTANCE_LOC_MAX', 'longDistanceLocRowCount'];
function formCtx() {
  const dom = fakeDom();
  const ctx = load(APP, FORM_FNS, FORM_CONSTS, { document: dom.document });
  // let ที่ระดับบนสุดไม่ติดไปกับ context ⇒ ดึงตัวนับแถวผ่านฟังก์ชันที่มีอยู่จริง
  return { ctx, dom };
}
test('เปิดฟอร์ม: มี 5 แถวว่าง (เวลา + ชื่อ) ใช้คลาสเดียวกับ Upcountry', () => {
  const { ctx, dom } = formCtx();
  ctx.resetLongDistanceLocations([]);
  assert.strictEqual((dom.container.innerHTML.match(/class="upc-loc-row"/g) || []).length, 5);
  for (let i = 1; i <= 5; i++) {
    assert.ok(dom.container.innerHTML.includes(`id="longdistance-loc-time-${i}"`) && dom.container.innerHTML.includes(`id="longdistance-loc-name-${i}"`), 'แถว ' + i);
  }
  assert.ok(!dom.container.innerHTML.includes('longdistance-loc-name-6'));
});
test('ปุ่มเพิ่มแถว: ต่อท้ายทีละแถว ไม่ล้างที่กรอกไว้ และหยุดที่เพดาน', () => {
  const { ctx, dom } = formCtx();
  ctx.resetLongDistanceLocations([]);
  dom.inputs['longdistance-loc-name-1'] = { value: 'โคราช' };
  ctx.addLongDistanceLocRow();
  assert.ok(dom.container.innerHTML.includes('longdistance-loc-name-6'));
  assert.strictEqual(dom.inputs['longdistance-loc-name-1'].value, 'โคราช');
  for (let i = 0; i < 40; i++) ctx.addLongDistanceLocRow();
  const max = val(ctx, 'LONG_DISTANCE_LOC_MAX');
  assert.ok(dom.container.innerHTML.includes(`longdistance-loc-name-${max}"`));
  assert.ok(!dom.container.innerHTML.includes(`longdistance-loc-name-${max + 1}"`));
});
test('อ่านค่า: ข้ามแถวที่ไม่มีชื่อ เก็บเวลาเมื่อมี ตัดช่องว่าง', () => {
  const { ctx, dom } = formCtx();
  ctx.resetLongDistanceLocations([]);
  dom.inputs['longdistance-loc-time-1'] = { value: '08:30' }; dom.inputs['longdistance-loc-name-1'] = { value: '  นิคมอมตะ ' };
  dom.inputs['longdistance-loc-time-2'] = { value: '10:00' }; dom.inputs['longdistance-loc-name-2'] = { value: '   ' }; // เวลาอย่างเดียวไม่นับ
  dom.inputs['longdistance-loc-name-4'] = { value: 'ลูกค้า ABC' };
  assert.deepStrictEqual(plain(ctx.readLongDistanceLocations()), [{ time: '08:30', name: 'นิคมอมตะ' }, { time: '', name: 'ลูกค้า ABC' }]);
});
test('แก้ไขใบเดิมที่มี 7 สถานที่: ฟอร์มขยายเป็น 7 แถวและเติมค่าครบ', () => {
  const { ctx, dom } = formCtx();
  // เติมค่าผ่าน input ที่ proxy สร้างให้ตอนถูกเรียก ⇒ ต้องสร้างแถวก่อนแล้วจึงเติม
  ctx.resetLongDistanceLocations(stops(7));
  assert.ok(dom.container.innerHTML.includes('longdistance-loc-name-7'));
  assert.strictEqual(dom.inputs['longdistance-loc-name-7'].value, 'ลูกค้า 7');
  assert.strictEqual(dom.inputs['longdistance-loc-time-3'].value, '09:00');
  assert.ok(!dom.container.innerHTML.includes('longdistance-loc-name-8'));
});
test('ฟอร์มมีกล่องใส่แถว + ปุ่มเพิ่มแถว และเรียกใช้ตอนเปิด/ยื่น/แก้ไข', () => {
  assert.ok(/id="longdistance-locations"/.test(HTML), 'ไม่มีกล่องใส่แถว');
  assert.ok(/onclick="addLongDistanceLocRow\(\)"/.test(HTML), 'ไม่มีปุ่มเพิ่มแถว');
  const open = /^function openLongDistanceModal\([\s\S]*?^}/m.exec(APP)[0];
  assert.ok(/resetLongDistanceLocations\(\[\]\)/.test(open), 'เปิดฟอร์มต้องรีเซ็ตแถว');
  const submit = /^async function submitLongDistance\([\s\S]*?^}/m.exec(APP)[0];
  assert.ok(/readLongDistanceLocations\(\)/.test(submit) && /locations/.test(submit.slice(submit.indexOf('const leaveData'))), 'ยื่นต้องส่ง locations');
  const editAt = APP.indexOf("else if (l.type === 'long-distance') {\n    openLongDistanceModal(l.dateFrom);");
  assert.ok(editAt > 0, 'ไม่พบสาขาแก้ไขใบ long-distance');
  const edit = APP.slice(editAt, APP.indexOf("else if (l.type === 'late-out') {", editAt));
  assert.ok(/resetLongDistanceLocations\(/.test(edit), 'แก้ไขต้องเติมสถานที่เดิมกลับ');
});
test('ยื่น: ไม่มีสถานที่ ⇒ ไม่ส่ง locations เลย (เส้นทางเลขไมล์ล้วนๆ เหมือนเดิม) · แก้ไขแล้วล้างหมด ⇒ ส่ง [] เพื่อล้างของเดิม', () => {
  const submit = /^async function submitLongDistance\([\s\S]*?^}/m.exec(APP)[0];
  assert.ok(/\.\.\.\(locations\.length \|\| editingLeaveId \? \{ locations \} : \{\}\)/.test(submit),
    'ต้องส่ง locations เมื่อมีสถานที่ หรือเมื่อกำลังแก้ไข (เพื่อให้ล้างของเดิมได้)');
});

// ---------- หน้าสรุปเลขไมล์ ----------
console.log('หน้าสรุปเลขไมล์');
const USERS = [{ id: 1, name: 'คนขับหนึ่ง', employeeNo: '7', role: 'driver' }];
const ld = (id, extra) => ({ id, userId: 1, type: 'long-distance', dateFrom: '2026-12-01', mileageStart: 0, mileageEnd: 100, distanceKm: 100,
  longDistanceAllowance: 0, status: 'approved', reason: 'ห้ามเอามาแสดงเป็นสถานที่', ...extra });
const SUM_DEPS = ['isVoidLeaveStatus', 'isWithdrawnLeaveStatus', 'mileageSummaryGroups'];
test('แถวสรุปมี stops (เวลา+ชื่อ) เมื่อใบมี locations · ไม่มี ⇒ ไม่มีคีย์ stops (รูปแถวเดิมไม่เปลี่ยน)', () => {
  const ctx = load(APP, SUM_DEPS);
  const g = plain(ctx.mileageSummaryGroups([
    ld(1, { locations: [{ time: '08:30', name: 'นิคมอมตะ' }, { name: '' }, { time: '', name: 'ลูกค้า ABC' }] }),
    ld(2, { dateFrom: '2026-12-02' }),
  ], USERS, '2026-11-21', '2026-12-20', null));
  assert.deepStrictEqual(g[0].rows[0].stops, [{ time: '08:30', name: 'นิคมอมตะ' }, { time: '', name: 'ลูกค้า ABC' }]);
  assert.ok(!('stops' in g[0].rows[1]), 'ใบไม่มีสถานที่ต้องไม่มีคีย์ stops');
  assert.ok(!JSON.stringify(g).includes('ห้ามเอามาแสดง'), 'ไม่ดึง reason มาเป็นสถานที่');
});
test('หน้าสรุปแสดงสถานที่ใต้วันที่ (escape แล้ว) และไม่ทำให้ไม่มีสถานที่พัง', () => {
  const ctx = load(APP, ['escapeHtml', ...SUM_DEPS, 'mileageSummaryHtml']);
  const g = ctx.mileageSummaryGroups([
    ld(1, { locations: [{ time: '08:30', name: '<b>นิคมอมตะ' }] }), ld(2, { dateFrom: '2026-12-02' })], USERS, '2026-11-21', '2026-12-20', null);
  const html = ctx.mileageSummaryHtml(g, true);
  assert.ok(html.includes('08:30') && html.includes('&lt;b&gt;นิคมอมตะ') && !html.includes('<b>นิคมอมตะ'));
  assert.strictEqual((html.match(/class="mls-stop"/g) || []).length, 1);
});

console.log(`\n${passed} passed`);
