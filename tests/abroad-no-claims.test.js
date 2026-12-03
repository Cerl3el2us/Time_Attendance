// 2026-11-25 (owner): วัน abroad เคลมอะไรไม่ได้เลย -- วันหยุดที่ทับจะเพิ่มวันลาให้อัตโนมัติแทน
// ของเดิมอนุญาตโดยเจตนา: 2026-09-21 ให้ OT เคลมได้ ("the user confirmed OT is the one claim that
// still applies while abroad") และ 2026-09-23 ให้ Holiday Work ยื่นได้โดยไม่ต้องสแกน
// เจ้าของกลับคำทั้งสองข้อเมื่อ 2026-11-25 ⇒ ยามชุดนี้ตรึงกฎใหม่ไว้
// ไม่มี framework: `node tests/abroad-no-claims.test.js`
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'attendance/js/app.js'), 'utf8');
const SERVER_SRC = fs.readFileSync(path.join(ROOT, 'attendance-server/backend/server.js'), 'utf8');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}

// อ่าน set ออกจากไฟล์จริง ไม่เขียนรายการซ้ำไว้ในเทสต์ ไม่งั้นเทสต์จะยืนยันแค่ตัวเอง
function noClaimTypes(src) {
  const m = /const ABROAD_NO_CLAIM_TYPES = new Set\(\[([^\]]*)\]\)/.exec(src);
  assert.ok(m, 'ไม่เจอ ABROAD_NO_CLAIM_TYPES');
  return new Set(m[1].split(',').map(s => s.trim().replace(/^'|'$/g, '')).filter(Boolean));
}

function functionBody(src, name) {
  const key = 'function ' + name + '(';
  const start = src.indexOf(key);
  assert.ok(start > -1, `ไม่เจอ ${name}`);
  let p = src.indexOf('(', start), depth = 0, i = -1;
  for (let j = p; j < src.length; j++) {
    if (src[j] === '(') depth++;
    else if (src[j] === ')') { depth--; if (depth === 0) { i = src.indexOf('{', j); break; } }
  }
  let d = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (d === 0) return src.slice(start, j + 1); }
  }
  throw new Error(`unbalanced ${name}`);
}

console.log('T1 วัน abroad เคลมอะไรไม่ได้เลย');

test('รายการห้ามเคลมครอบคลุมทุกชนิด รวม OT และ Holiday Work (ทั้งสองไฟล์)', () => {
  for (const [name, src] of [['app.js', APP_SRC], ['server.js', SERVER_SRC]]) {
    const s = noClaimTypes(src);
    for (const t of ['ot', 'holiday-work', 'early-morning', 'late-out',
      'upcountry', 'long-distance', 'personal-car']) {
      assert.ok(s.has(t), `${name}: ขาด '${t}' ในรายการห้ามเคลมของวัน abroad`);
    }
  }
});

test('รายการห้ามเคลมของสองไฟล์ต้องเหมือนกัน (dual-sync)', () => {
  assert.deepStrictEqual([...noClaimTypes(APP_SRC)].sort(), [...noClaimTypes(SERVER_SRC)].sort());
});

test('submitOT และ submitDriverOT ต้องเรียกด่าน abroad', () => {
  // Driver OT ไม่ใช่ประเภทใบแยก มันคือ type 'ot' + ธง isDriverOT ⇒ ฝั่ง server ครอบให้เองด้วย 'ot'
  // แต่ฝั่งเว็บสองฟอร์มนี้เรียกแค่ blockIfCompanyTrip() ไม่เคยเรียกด่าน abroad เลย
  for (const fn of ['submitOT', 'submitDriverOT']) {
    assert.ok(/blockIfAbroadDay\(\s*date\s*,\s*'ot'\s*\)/.test(functionBody(APP_SRC, fn)),
      `${fn}: ไม่ได้เรียก blockIfAbroadDay(date, 'ot')`);
  }
});

test('ข้อความบอกเหตุผลต้องไม่บอกว่ายังเคลม OT ได้ และต้องครบ 3 ภาษา', () => {
  assert.ok(!/only OT and Holiday Work can be claimed/.test(SERVER_SRC),
    'server.js: ยังมีข้อความเดิมที่บอกว่าเคลม OT ได้');
  const body = functionBody(APP_SRC, 'blockIfAbroadDay');
  assert.ok(/'ja'/.test(body) && /L\(/.test(body), 'blockIfAbroadDay: ข้อความไม่ครบ 3 ภาษา');
  assert.ok(!/เคลมได้เฉพาะ OT/.test(body), 'app.js: ยังมีข้อความไทยเดิม');
});


console.log('T2 ตัวคำนวณเงินไม่จ่ายของวัน abroad');

// ใบที่ถูกอนุมัติไว้ "ก่อน" ทริปถูกอนุมัติ ยังอยู่ในระบบและยัง status === 'approved'
// ด่านตอนยื่น (T1) ไม่ได้แตะมันเลย ถ้าไม่กรองที่ตัวคำนวณ เงินยังออกอยู่
//
// สองเทสต์ข้างล่างเช็กระดับข้อความในซอร์ส: มันตรึง "รูป" ของตัวกรองไว้ (และข้อ TDZ ที่ lint จับไม่ได้)
// 2026-12-03: โน้ตเดิมที่นี่เขียนว่า "computePayroll ใหญ่เกินกว่าจะดึงมารันในแซนด์บ็อกซ์" -- ไม่จริง
// tests/payroll-rules.test.js รันมันอยู่แล้วทั้งสองเครื่องยนต์ ⇒ ตัว "เงินออกเท่าไรจริง" ถูกพิสูจน์
// ด้วยการรันสดที่นั่นแล้ว (เทสต์ "วัน abroad ไม่จ่าย OT / Holiday Work / Early Morning" พร้อมเทสต์
// ก่อกวนที่ถอดตัวกรองออกแล้วต้องเห็นเงินโผล่) · การจับข้อความพิสูจน์ได้แค่ว่ามีบรรทัดนั้นอยู่
// (memory feedback_attendance_text_matching_is_not_coverage.md)
test('computePayroll กรองวัน abroad ออกจาก approvedOTs และ approvedHolidayWork (ทั้งสองไฟล์)', () => {
  for (const [name, src] of [['app.js', APP_SRC], ['server.js', SERVER_SRC]]) {
    for (const which of ['approvedOTs', 'approvedHolidayWork']) {
      const i = src.indexOf('const ' + which + ' = ');
      assert.ok(i > -1, `${name}: ไม่เจอ ${which}`);
      const end = src.indexOf(') : [];', i);
      assert.ok(end > i, `${name}: ${which} เปลี่ยนรูป -- ชี้เทสต์ใหม่`);
      const block = src.slice(i, end);
      assert.ok(block.includes('!abroadDates.has(l.dateFrom)'),
        `${name}: ${which} ไม่ได้กรองวัน abroad ออก เงินยังจ่ายอยู่`);
    }
  }
});

test('abroadDates ถูกประกาศก่อนที่ใครจะใช้ (TDZ ที่ lint จับไม่ได้)', () => {
  for (const [name, src] of [['app.js', APP_SRC], ['server.js', SERVER_SRC]]) {
    const decl = src.indexOf('const abroadDates = new Set(pDays');
    const firstUse = src.indexOf('const approvedHolidayWork = ');
    assert.ok(decl > -1 && firstUse > -1, `${name}: เปลี่ยนรูป -- ชี้เทสต์ใหม่`);
    assert.ok(decl < firstUse,
      `${name}: abroadDates ประกาศหลัง approvedHolidayWork ⇒ ReferenceError ตอนรันจริง`);
  }
});


console.log('T3 ด่านตอนยื่นทริป ดูทั้งช่วง และนับ OT ด้วย');

// กฎใหม่ห้ามทั้ง OT และ Holiday Work ทุกวันในทริป ไม่ใช่แค่วันเดินทาง ⇒ ด่านตอนยื่นต้องตามไปด้วย
// ไม่งั้นยื่นทริปทับใบที่มีอยู่ได้ แล้วใบนั้นกลายเป็นไม่จ่ายเงียบๆ โดยพนักงานไม่รู้ตัว
test('ด่านยื่นทริปดูใบ ot ด้วย ไม่ใช่แค่ holiday-work', () => {
  const body = functionBody(SERVER_SRC, 'abroadTravelDayHolidayWorkConflict');
  assert.ok(body.includes("'ot'"), "ยังไม่ดูใบ type 'ot'");
  assert.ok(body.includes("'holiday-work'"), "ต้องยังดูใบ holiday-work อยู่");
});

test('ด่านยื่นทริปดูทุกวันในช่วง ไม่ใช่แค่วันเริ่มกับวันจบ', () => {
  const body = functionBody(SERVER_SRC, 'abroadTravelDayHolidayWorkConflict');
  assert.ok(!body.includes('travel.has('), 'ยังเทียบเฉพาะวันเดินทางอยู่');
  assert.ok(body.includes('>= dateFrom') && body.includes('<= to'),
    'ต้องเทียบเป็นช่วง (dateFrom..dateTo)');
});

test('ฝั่งเว็บใน submitAbroad ตรรกะตรงกับฝั่ง server', () => {
  const sub = functionBody(APP_SRC, 'submitAbroad');
  assert.ok(sub.includes("l.type === 'ot'"), "ฝั่งเว็บยังไม่ดูใบ ot");
  assert.ok(sub.includes('l.dateFrom >= dateFrom') && sub.includes('l.dateFrom <= dateTo'),
    'ฝั่งเว็บยังเทียบเฉพาะวันเริ่ม/วันจบ');
});

test('ข้อความของด่านนี้ไม่พูดว่า "วันเริ่มหรือวันสิ้นสุด" อีกแล้ว และญี่ปุ่นยังผูกกับข้อความอังกฤษใหม่', () => {
  assert.ok(!SERVER_SRC.includes("exists on this trip's start or end date"),
    'server.js: ยังมีข้อความเดิมที่พูดถึงเฉพาะวันเริ่ม/วันจบ');
  const JA = fs.readFileSync(path.join(ROOT, 'attendance/lang/ja.js'), 'utf8');
  assert.ok(!JA.includes("exists on this trip's start or end date"),
    'ja.js: คีย์ญี่ปุ่นยังผูกกับข้อความอังกฤษเดิม ⇒ ภาษาญี่ปุ่นจะตกกลับไปเป็นอังกฤษเงียบๆ');
});

console.log('T4 ด่านฝั่งเซิร์ฟเวอร์ -- รันฟังก์ชันตัวจริง');

// 2026-12-03: ก่อนหน้านี้ด่านนี้ "ยังไม่เคยถูกยิงจริง" (แผน 2026-11-25 หัวข้อสิ่งที่ยังไม่ได้พิสูจน์
// ข้อ 1) เพราะการยิง POST/PUT จริงคือการเขียนข้อมูลจริง ⇒ ยกฟังก์ชันด่านตัวจริงออกมารันในแซนด์บ็อกซ์
// แทน พิสูจน์พฤติกรรมของมันได้โดยไม่แตะข้อมูล · สิ่งที่วิธีนี้ "ไม่" พิสูจน์คือชั้น HTTP (ตัวกลาง
// ก่อนถึงด่าน เช่นด่านสิทธิ์) -- ส่วนนั้นตรึงด้วยตำแหน่งจุดเรียกในเทสต์ตัวสุดท้ายของหัวข้อนี้
function serverGate(statusByDate, srcOverride) {
  const src = srcOverride || SERVER_SRC;
  const ctx = {
    attendanceDayForUser: (u, d) => (statusByDate[d] ? { date: d, status: statusByDate[d] } : null),
  };
  vm.createContext(ctx);
  const setLine = src.match(/^const ABROAD_NO_CLAIM_TYPES = .*$/m)[0].replace(/^const /, '');
  vm.runInContext(setLine + '\n' + functionBody(src, 'isAbroadClaimBlocked'), ctx, { filename: 'server.js' });
  return vm.runInContext('isAbroadClaimBlocked', ctx);
}

const GATE_USER = { id: 1, role: 'user' };
const ABROAD_D = '2026-12-03';
const NORMAL_D = '2026-12-02';
const WORLD = { [ABROAD_D]: 'abroad', [NORMAL_D]: 'present' };

test('ทุกชนิดในรายการถูกบล็อกจริงบนวัน abroad (รันฟังก์ชันด่าน)', () => {
  const blocked = serverGate(WORLD);
  for (const t of noClaimTypes(SERVER_SRC)) {
    assert.strictEqual(blocked(t, GATE_USER, ABROAD_D), true, `ชนิด '${t}' ไม่ถูกบล็อกบนวัน abroad`);
  }
});

test('เคสควบคุม: วันปกติไม่ถูกบล็อกเลย -- ถ้าบล็อกหมดทุกวัน เทสต์ข้างบนก็ไม่ได้วัดอะไร', () => {
  const blocked = serverGate(WORLD);
  for (const t of noClaimTypes(SERVER_SRC)) {
    assert.strictEqual(blocked(t, GATE_USER, NORMAL_D), false, `ชนิด '${t}' ถูกบล็อกบนวันปกติด้วย`);
  }
});

test('ชนิดนอกรายการไม่ถูกบล็อก และ user/วันที่ที่หายไปตอบ false ไม่ใช่โยน error', () => {
  const blocked = serverGate(WORLD);
  // ใบลาพักร้อนและใบขออนุมัติทริปเอง ต้องยื่นบนวัน abroad ได้ ไม่งั้นแก้ใบทริปไม่ได้เลย
  for (const t of ['leave-annual', 'leave-sick', 'abroad', 'comp']) {
    assert.ok(!noClaimTypes(SERVER_SRC).has(t), `เทสต์นี้สมมุติว่า '${t}' อยู่นอกรายการ แต่มันอยู่ในรายการแล้ว`);
    assert.strictEqual(blocked(t, GATE_USER, ABROAD_D), false, `ชนิด '${t}' ถูกบล็อกทั้งที่อยู่นอกรายการ`);
  }
  assert.strictEqual(blocked('ot', null, ABROAD_D), false, 'ไม่มี user ต้องตอบ false');
  assert.strictEqual(blocked('ot', GATE_USER, null), false, 'ไม่มีวันที่ต้องตอบ false');
  assert.strictEqual(blocked('ot', GATE_USER, '2026-12-09'), false, 'วันที่ไม่มีข้อมูลการมาทำงานต้องตอบ false');
});

test('ยามของยาม: ถอด ot ออกจากรายการในหน่วยความจำ แล้ว ot ต้องหลุดด่าน', () => {
  // ถ้าเทสต์ข้างบนเขียวได้แม้รายการจริงเปลี่ยน แปลว่ามันไม่ได้อ่านรายการจริง
  const sabotaged = SERVER_SRC.replace(/^const ABROAD_NO_CLAIM_TYPES = new Set\(\[(.*)\]\);$/m,
    (m, inner) => `const ABROAD_NO_CLAIM_TYPES = new Set([${inner.replace(/'ot',\s*/, '')}]);`);
  assert.notStrictEqual(sabotaged, SERVER_SRC, "ก่อกวนไม่สำเร็จ -- รูปของรายการเปลี่ยน ชี้เทสต์ใหม่");
  const blocked = serverGate(WORLD, sabotaged);
  assert.strictEqual(blocked('ot', GATE_USER, ABROAD_D), false,
    'ถอด ot ออกแล้วยังบล็อก ⇒ ด่านไม่ได้อ่านรายการจริง เทสต์ข้างบนไม่มีความหมาย');
  assert.strictEqual(blocked('holiday-work', GATE_USER, ABROAD_D), true,
    'ชนิดอื่นต้องยังบล็อกอยู่ ⇒ การก่อกวนตรงจุด ไม่ได้พังทั้งรายการ');
});

test('ด่านถูกต่อสายไว้ทั้งใน POST /api/leaves และ PUT /api/leaves/:id และตอบ 400', () => {
  const routeAt = re => {
    const m = re.exec(SERVER_SRC);
    assert.ok(m, `ไม่เจอ route ${re}`);
    return m.index;
  };
  const post = routeAt(/^app\.post\('\/api\/leaves',/m);
  const put = routeAt(/^app\.put\('\/api\/leaves\/:id',/m);
  const revoke = routeAt(/^app\.post\('\/api\/leaves\/:id\/revoke'/m);
  assert.ok(post < put && put < revoke, 'ลำดับ route เปลี่ยน -- ชี้เทสต์ใหม่');

  const calls = [...SERVER_SRC.matchAll(/if \(isAbroadClaimBlocked\([^)]*\)\) \{\s*\n\s*return res\.status\(400\)\.json\(\{[^}]*abroadNoClaimMessage\(\)[^}]*\}\);/g)]
    .map(m => m.index);
  assert.strictEqual(calls.length, 2, `คาดว่ามีจุดเรียกด่านที่ตอบ 400 สองจุด แต่เจอ ${calls.length}`);
  assert.ok(calls.some(i => i > post && i < put), 'POST /api/leaves ไม่มีด่าน abroad ที่ตอบ 400');
  assert.ok(calls.some(i => i > put && i < revoke), 'PUT /api/leaves/:id ไม่มีด่าน abroad ที่ตอบ 400');
});

console.log(`\nabroad-no-claims: ${passed} passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`);
