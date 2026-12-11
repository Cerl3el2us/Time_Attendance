// แนบไฟล์ย้อนหลังในใบที่อนุมัติแล้ว (2026-12-08)
// Spec: docs/superpowers/specs/2026-12-08-retro-attachment-design.md
//
// ยามของฟีเจอร์นี้ ตั้งใจให้ **รันตรรกะจริง** ไม่ใช่จับข้อความ: ดึงฟังก์ชันออกมาจากไฟล์ต้นฉบับ
// แล้วรันใน vm ตามแบบ tests/leave-partial-cancel.test.js ซึ่งเป็นยามของฟีเจอร์พี่น้องกัน
// (ยกเลิกวันลาบางวันของใบที่อนุมัติแล้ว) -- เหตุที่ต้องรันจริงเพราะด่านของงานนี้มี 6 ชั้น
// และ "ข้อความอยู่ในไฟล์" ไม่ได้พิสูจน์ว่าด่านทำงานถูก
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'attendance/js/app.js'), 'utf8');
const SERVER_SRC = fs.readFileSync(path.join(ROOT, 'attendance-server/backend/server.js'), 'utf8');

// สำเนาของตัวดึงฟังก์ชันที่ข้ามวงเล็บของรายการพารามิเตอร์ก่อน (ไม่ใช่หา `{` ตัวแรก ซึ่งจะได้
// signature ที่ถูกตัดและทำให้ทุก assertion ผ่าน/แดงด้วยเหตุผลผิด -- คำเตือนนี้ลอกมาจาก
// tests/write-gate.test.js ที่เจอกับดักนี้มาแล้ว)
function extractFunction(src, name) {
  const re = new RegExp(`^(async )?function ${name}\\(`, 'm');
  const m = re.exec(src);
  if (!m) throw new Error(`function ${name} not found`);
  let i = src.indexOf('(', m.index);
  let paren = 0;
  for (; i < src.length; i++) {
    if (src[i] === '(') paren++;
    else if (src[i] === ')') { paren--; if (paren === 0) { i++; break; } }
  }
  const bodyStart = src.indexOf('{', i);
  let depth = 0;
  for (let j = bodyStart; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(m.index, j + 1); }
  }
  throw new Error(`unbalanced ${name}`);
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { process.exitCode = 1; console.log(`  FAIL  ${name}\n        ${e.message}`); }
}

// ---------- ชุดที่ 1: predicate ต้องตอบเหมือนกันทั้งสองฝั่ง ----------
// ดึงบรรทัดประกาศ `const NAME = new Set([...]);` จริงจากซอร์ส เพื่อให้เทสต์รันชุดที่ไฟล์นั้นประกาศเอง
// (ไม่ใช่สำเนาที่เทสต์เตรียมให้ ซึ่งทำให้ถ้ามีใครเพิ่ม 'annual' หรือถอด 'driver-ot' ฝั่งเดียว เทสต์ก็ยังเขียวอยู่)
function extractConstLine(src, name, label) {
  const re = new RegExp(`^const ${name} = .+;$`, 'm');
  const m = re.exec(src);
  if (!m) throw new Error(`const ${name} declaration not found in ${label}`);
  return m[0];
}
function makePredicate(src) {
  const label = src === APP_SRC ? 'attendance/js/app.js'
    : src === SERVER_SRC ? 'attendance-server/backend/server.js' : 'unknown source';
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(extractConstLine(src, 'ATTACHABLE_LEAVE_TYPES', label), ctx);
  vm.runInContext(extractFunction(src, 'canAttachToApprovedLeave'), ctx);
  return ctx;
}
const bothSides = () => [['client', makePredicate(APP_SRC)], ['server', makePredicate(SERVER_SRC)]];
const SICK_APPROVED = {
  id: 7, userId: 1, type: 'sick', status: 'approved',
  dateFrom: '2026-11-20', dateTo: '2026-11-21', days: 2,
};

console.log('predicate: สองฝั่งต้องตอบเหมือนกัน');
test('ใบลาป่วยที่อนุมัติแล้ว แนบได้', () => {
  for (const [side, X] of bothSides()) {
    assert.strictEqual(X.canAttachToApprovedLeave(SICK_APPROVED), true, side);
  }
});
test('ครบทั้ง 4 ประเภทที่รับไฟล์แนบ', () => {
  for (const [side, X] of bothSides()) {
    for (const type of ['sick', 'ot', 'driver-ot', 'holiday-work']) {
      assert.strictEqual(X.canAttachToApprovedLeave({ ...SICK_APPROVED, type }), true, `${side} ${type}`);
    }
  }
});
test('ประเภทที่ไม่มีช่องแนบไฟล์ แนบไม่ได้', () => {
  for (const [side, X] of bothSides()) {
    for (const type of ['annual', 'business', 'offsite', 'long-distance',
                        'personal-car', 'upcountry', 'abroad', 'time-correction']) {
      assert.strictEqual(X.canAttachToApprovedLeave({ ...SICK_APPROVED, type }), false, `${side} ${type}`);
    }
  }
});
test('ใบที่ยังไม่อนุมัติ หรือถูกถอน/ปฏิเสธ/ยกเลิก แนบทางนี้ไม่ได้', () => {
  for (const [side, X] of bothSides()) {
    for (const status of ['pending', 'pending-accounting', 'pending-md',
                          'rejected', 'cancelled', 'revoked']) {
      assert.strictEqual(X.canAttachToApprovedLeave({ ...SICK_APPROVED, status }), false, `${side} ${status}`);
    }
    assert.strictEqual(X.canAttachToApprovedLeave(null), false, side + ' null');
    assert.strictEqual(X.canAttachToApprovedLeave({}), false, side + ' empty');
  }
});
test('สำเนาทั้งสองฝั่งมีคอมเมนต์ DUAL-SYNC กำกับ', () => {
  for (const [name, src] of [['app.js', APP_SRC], ['server.js', SERVER_SRC]]) {
    const fn = extractFunction(src, 'canAttachToApprovedLeave');
    // อ่านคอมเมนต์ทั้งบล็อกที่อยู่เหนือฟังก์ชัน ไม่ว่ายาวแค่ไหน -- การนับอักขระถอยหลังจะหยุดอ่าน
    // เงียบๆ เมื่อคอมเมนต์ของสำเนาใดโตขึ้น (กับดักเดียวกับที่ leave-partial-cancel เขียนไว้)
    const before = src.slice(0, src.indexOf(fn)).split('\n');
    // ตัวสุดท้ายคือ "" (ข้อความก่อนคำว่า function บนบรรทัดเดียวกัน) -- ต้องทิ้ง ไม่งั้นลูปด้านล่าง
    // หยุดทันทีเพราะบรรทัดว่างไม่ขึ้นต้นด้วย `//` แล้วไม่เคยอ่านคอมเมนต์เลย
    before.pop();
    let block = '';
    for (let i = before.length - 1; i >= 0 && before[i].trim().startsWith('//'); i--) {
      block = before[i] + '\n' + block;
    }
    assert.ok(/DUAL-SYNC/.test(block), `${name} ไม่มีคอมเมนต์ DUAL-SYNC เหนือ canAttachToApprovedLeave`);
  }
});

// ---------- ชุดที่ 2: ด่านตรวจ 6 ชั้น ----------
// ค่าคอนสแตนต์สองตัวนี้ **ต้องดึงบรรทัดจริงจาก server.js มารัน** ห้ามให้เทสต์ประกาศสำเนาเอง
// (รีวิว task 1 2026-12-08 จับได้ว่าถ้าเทสต์ป้อนค่าให้เอง ค่าจริงในไฟล์จะไม่เคยถูกรัน
//  ⇒ ถ้าวันหน้ามีใครเพิ่ม 'annual' หรือแก้ regex ให้หลวมลง เทสต์จะยังเขียวทั้งหมด
//  ซึ่งคือ drift ที่ยามตัวนี้ตั้งใจจะจับพอดี)
function makeGate() {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext([
    extractConstLine(SERVER_SRC, 'ATTACHABLE_LEAVE_TYPES', 'attendance-server/backend/server.js'),
    extractConstLine(SERVER_SRC, 'ATTACHMENT_FILENAME_RE', 'attendance-server/backend/server.js'),
    extractFunction(SERVER_SRC, 'canAttachToApprovedLeave'),
    extractFunction(SERVER_SRC, 'retroAttachmentError'),
  ].join('\n'), ctx);
  return ctx;
}
const GOOD_FILE = '1765200000000_cert.pdf';
const OWNER = { id: 1, name: 'Somchai', role: 'user' };
const ENV_OK = { fileExists: () => true, uploadOwnerOf: () => 1 };
const BODY_OK = { attachment: GOOD_FILE, attachmentName: 'ใบรับรองแพทย์.pdf' };

console.log('\nด่านตรวจของ route');
test('ผู้ยื่นแนบใบที่อนุมัติแล้วของตัวเอง ผ่านทุกด่าน', () => {
  const X = makeGate();
  assert.strictEqual(X.retroAttachmentError(SICK_APPROVED, OWNER, BODY_OK, ENV_OK), null);
});
test('คนอื่นแนบใบของผู้อื่นไม่ได้ -- รวม md และ accounting', () => {
  const X = makeGate();
  for (const role of ['user', 'manager', 'accounting', 'md']) {
    const other = { id: 2, name: 'Someone', role };
    const err = X.retroAttachmentError(SICK_APPROVED, other, BODY_OK, ENV_OK);
    assert.ok(err && err.status === 403, `${role} ต้องได้ 403 แต่ได้ ${JSON.stringify(err)}`);
    assert.strictEqual(err.code, 'attach-not-owner', role);
  }
});
test('ประเภทนอกรายการ และใบที่ยัง pending ถูกปฏิเสธด้วย 400', () => {
  const X = makeGate();
  const a = X.retroAttachmentError({ ...SICK_APPROVED, type: 'annual' }, OWNER, BODY_OK, ENV_OK);
  assert.ok(a && a.status === 400 && a.code === 'attach-not-eligible', JSON.stringify(a));
  const b = X.retroAttachmentError({ ...SICK_APPROVED, status: 'pending' }, OWNER, BODY_OK, ENV_OK);
  assert.ok(b && b.status === 400 && b.code === 'attach-not-eligible', JSON.stringify(b));
});
test('ชื่อไฟล์ผิดรูปแบบถูกปฏิเสธ (กัน path traversal และชื่อที่ไม่ได้มาจาก /api/upload)', () => {
  const X = makeGate();
  // 2026-12-11: เดิมเคสนี้เขียน 'x'.repeat(81) ซึ่งผูกกับเพดาน 80 ตายตัว พอเจ้าของสั่งขยายเพดาน
  // เป็น 96 ยามตัวนี้ก็แดงทั้งที่เจตนาเดิม ("ชื่อที่ยาวเกินเพดานต้องถูกปฏิเสธ") ไม่ได้เปลี่ยนเลย
  // ⇒ อ่านเพดานจาก regex จริงแล้วบวกหนึ่ง เจตนาคงอยู่และไม่ต้องตามแก้ยามทุกครั้งที่เพดานขยับ
  // (เรียก attachmentFilenameRe() ของชุดที่ 8 ตรงๆ ไม่ได้ เพราะ const SERVER_LABEL อยู่ท้ายไฟล์
  //  ⇒ ตอนเทสต์ตัวนี้รัน มันยังอยู่ใน TDZ แล้วจะโยน ReferenceError ซึ่ง lint จับไม่ได้)
  const capMatch = /\{1, *(\d+)\}/.exec(
    extractConstLine(SERVER_SRC, 'ATTACHMENT_FILENAME_RE', 'attendance-server/backend/server.js'));
  assert.ok(capMatch, 'อ่านเพดานความยาวจาก ATTACHMENT_FILENAME_RE ไม่ได้ ⇒ รูปแบบ regex เปลี่ยนไป');
  const overCap = 'x'.repeat(Number(capMatch[1]) + 1);
  for (const bad of ['', '../../etc/passwd', 'cert.pdf', '123_cert.pdf',
                     '1765200000000_' + overCap, '1765200000000_ก.pdf']) {
    const err = X.retroAttachmentError(SICK_APPROVED, OWNER, { attachment: bad }, ENV_OK);
    assert.ok(err && err.status === 400 && err.code === 'attach-bad-filename',
      `"${bad}" ต้องถูกปฏิเสธ แต่ได้ ${JSON.stringify(err)}`);
  }
});
test('ไฟล์ที่ไม่มีอยู่บนดิสก์ถูกปฏิเสธ -- กันใบชี้ไปไฟล์ผีที่จะ 404 ตอนกดเปิด', () => {
  const X = makeGate();
  const err = X.retroAttachmentError(SICK_APPROVED, OWNER, BODY_OK,
    { fileExists: () => false, uploadOwnerOf: () => 1 });
  assert.ok(err && err.status === 400 && err.code === 'attach-missing-file', JSON.stringify(err));
});
test('อ้างไฟล์ที่คนอื่นอัปโหลดไม่ได้ -- ช่องโหว่เดิมที่ GET /api/upload/:filename เขียนไว้เอง', () => {
  const X = makeGate();
  const err = X.retroAttachmentError(SICK_APPROVED, OWNER, BODY_OK,
    { fileExists: () => true, uploadOwnerOf: () => 2 });
  assert.ok(err && err.status === 403 && err.code === 'attach-not-uploader', JSON.stringify(err));
});
test('ไฟล์ที่ไม่มีเจ้าของในทะเบียนเลย ก็ไม่ผ่าน (ไม่มีข้อยกเว้นให้ไฟล์เก่า)', () => {
  const X = makeGate();
  const err = X.retroAttachmentError(SICK_APPROVED, OWNER, BODY_OK,
    { fileExists: () => true, uploadOwnerOf: () => undefined });
  assert.ok(err && err.status === 403 && err.code === 'attach-not-uploader', JSON.stringify(err));
});
// ลำดับของสองด่านสุดท้ายถูกพินไว้ เพราะ Task 7 ยิง route จริงแล้วเทียบ code ที่ได้ -- ถ้าวันหน้า
// มีใครสลับให้ตรวจเจ้าของไฟล์ก่อนตรวจว่าไฟล์มีอยู่ ผู้ใช้ที่อ้างไฟล์ผีจะได้ 403 "ไม่ใช่คนอัปโหลด"
// ซึ่งเป็นคำตอบที่ทั้งผิดและชี้ทางผิด (ปัญหาจริงคือไฟล์ไม่มีอยู่)
test('ไฟล์ผีที่เป็นของคนอื่นด้วย ต้องได้ attach-missing-file ไม่ใช่ attach-not-uploader', () => {
  const X = makeGate();
  const err = X.retroAttachmentError(SICK_APPROVED, OWNER, BODY_OK,
    { fileExists: () => false, uploadOwnerOf: () => 2 });
  assert.ok(err && err.status === 400 && err.code === 'attach-missing-file', JSON.stringify(err));
});
test('ไม่มีใบ หรือไม่รู้ว่าใครกำลังยิง ⇒ 403 ไม่ใช่ขึ้น exception', () => {
  const X = makeGate();
  for (const [leave, live] of [[null, OWNER], [SICK_APPROVED, null], [undefined, undefined]]) {
    const err = X.retroAttachmentError(leave, live, BODY_OK, ENV_OK);
    assert.ok(err && err.status === 403 && err.code === 'attach-forbidden', JSON.stringify(err));
  }
});
test('body ที่ไม่มีหรือไม่มีชื่อไฟล์ ⇒ attach-bad-filename ไม่ใช่ขึ้น exception', () => {
  const X = makeGate();
  for (const body of [null, undefined, {}, { attachment: null }, { attachment: 12345 }]) {
    const err = X.retroAttachmentError(SICK_APPROVED, OWNER, body, ENV_OK);
    assert.ok(err && err.status === 400 && err.code === 'attach-bad-filename',
      `body=${JSON.stringify(body)} ⇒ ${JSON.stringify(err)}`);
  }
});

// ---------- ชุดที่ 3: ใบฉบับใหม่ และข้อที่เป็นหัวใจของทั้งงาน ----------
function makePatch() {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(extractFunction(SERVER_SRC, 'retroAttachmentPatch'), ctx);
  return ctx;
}
const NOW = '2026-12-08T03:30:00.000Z';
// ใบที่อนุมัติแล้วแบบครบฟิลด์ -- ตั้งใจใส่ฟิลด์เงินและฟิลด์การอนุมัติให้ครบ เพราะข้อที่สำคัญสุด
// ของทั้งไฟล์นี้คือ "ฟิลด์พวกนี้ต้องไม่ขยับ"
const FULL = {
  id: 42, userId: 1, type: 'ot', status: 'approved',
  dateFrom: '2026-11-20', dateTo: '2026-11-20', days: 1,
  hourlyStart: '18:00', hourlyEnd: '21:00',
  reason: 'ปิดงบ', note: '',
  approvalRoute: ['manager', 'accounting'], approver: 'MD Somsak',
  approvedAt: '2026-11-21T04:00:00.000Z',
  otAmount: 1125, otHours: 3, submittedAt: '2026-11-20T11:00:00.000Z',
};

console.log('\nใบฉบับใหม่');
test('ใบที่ยังไม่มีไฟล์: ได้ไฟล์ใหม่ + ฟิลด์ร่องรอย และไม่มี attachmentHistory', () => {
  const X = makePatch();
  const out = X.retroAttachmentPatch(FULL, BODY_OK, OWNER, NOW);
  assert.strictEqual(out.attachment, GOOD_FILE);
  assert.strictEqual(out.attachmentName, 'ใบรับรองแพทย์.pdf');
  assert.strictEqual(out.attachmentUpdatedAt, NOW);
  assert.strictEqual(out.attachmentUpdatedBy, 'Somchai');
  assert.strictEqual('attachmentHistory' in out, false, 'ยังไม่เคยมีไฟล์ จึงยังไม่มีประวัติ');
});
test('ทับไฟล์เดิม: ประวัติยาวขึ้น 1 และเก็บชื่อไฟล์เดิมไว้ครบ', () => {
  const X = makePatch();
  const had = { ...FULL, attachment: '1765100000000_old.jpg', attachmentName: 'เก่า.jpg' };
  const out = X.retroAttachmentPatch(had, BODY_OK, OWNER, NOW);
  assert.strictEqual(out.attachment, GOOD_FILE);
  assert.strictEqual(out.attachmentHistory.length, 1);
  // JSON round-trip: ออบเจ็กต์ที่สร้างใน vm context มี prototype คนละตัวกับของเทสต์ deepStrictEqual จึงเทียบข้ามไม่ได้
  assert.deepStrictEqual(JSON.parse(JSON.stringify(out.attachmentHistory[0])), {
    attachment: '1765100000000_old.jpg',
    attachmentName: 'เก่า.jpg',
    replacedAt: NOW,
    replacedBy: 'Somchai',
  });
});
test('ทับรอบที่สอง: ประวัติต่อท้าย ไม่ทับของเดิม', () => {
  const X = makePatch();
  const had = {
    ...FULL, attachment: '1765150000000_second.jpg', attachmentName: 'สอง.jpg',
    attachmentHistory: [{ attachment: '1765100000000_old.jpg', attachmentName: 'เก่า.jpg',
                          replacedAt: '2026-12-01T00:00:00.000Z', replacedBy: 'Somchai' }],
  };
  const out = X.retroAttachmentPatch(had, BODY_OK, OWNER, NOW);
  assert.strictEqual(out.attachmentHistory.length, 2);
  assert.strictEqual(out.attachmentHistory[0].attachment, '1765100000000_old.jpg');
  assert.strictEqual(out.attachmentHistory[1].attachment, '1765150000000_second.jpg');
});
// ใช้ใบที่ **มีประวัติอยู่แล้ว** โดยเจตนา: ถ้าใช้ใบที่ยังไม่มี attachmentHistory ยามข้อนี้จะจับ
// `leave.attachmentHistory.push(...)` ไม่ได้เลย เพราะไม่มีอาเรย์ให้ push ตั้งแต่ต้น
test('ใบเดิมไม่ถูกแก้ในที่ (ไม่ mutate) รวมถึงอาเรย์ประวัติที่มีอยู่แล้ว', () => {
  const X = makePatch();
  const had = {
    ...FULL, attachment: '1765150000000_second.jpg', attachmentName: 'สอง.jpg',
    attachmentHistory: [{ attachment: '1765100000000_old.jpg', attachmentName: 'เก่า.jpg',
                          replacedAt: '2026-12-01T00:00:00.000Z', replacedBy: 'Somchai' }],
  };
  const snapshot = JSON.stringify(had);
  const out = X.retroAttachmentPatch(had, BODY_OK, OWNER, NOW);
  assert.strictEqual(JSON.stringify(had), snapshot, 'retroAttachmentPatch ต้องไม่แก้ใบที่ส่งเข้ามา');
  assert.strictEqual(had.attachmentHistory.length, 1, 'อาเรย์ประวัติของใบเดิมต้องไม่ยาวขึ้น');
  assert.notStrictEqual(out.attachmentHistory, had.attachmentHistory, 'ต้องเป็นอาเรย์ตัวใหม่ ไม่ใช่ตัวเดิม');
});
// ฟิลด์ร่องรอยสามตัวต้องมาจากเซิร์ฟเวอร์เท่านั้น -- ยามชุดที่ 4 กันไม่ให้มันอยู่ในรายการฟิลด์ที่
// client เขียนได้ ส่วนข้อนี้พินที่ตัวฟังก์ชันเอง: ส่งค่าปลอมมาใน body แล้วต้องไม่มีผลใดๆ
test('ค่าปลอมของฟิลด์ร่องรอยที่ส่งมาใน body ต้องถูกเมินทั้งหมด', () => {
  const X = makePatch();
  const had = { ...FULL, attachment: '1765100000000_old.jpg', attachmentName: 'เก่า.jpg' };
  const out = X.retroAttachmentPatch(had, {
    ...BODY_OK,
    attachmentUpdatedAt: '1999-01-01T00:00:00.000Z',
    attachmentUpdatedBy: 'MD Somsak',
    attachmentHistory: [{ attachment: 'ปลอม.pdf' }],
  }, OWNER, NOW);
  assert.strictEqual(out.attachmentUpdatedAt, NOW, 'เวลาต้องมาจากเซิร์ฟเวอร์');
  assert.strictEqual(out.attachmentUpdatedBy, 'Somchai', 'ชื่อต้องมาจาก live ไม่ใช่จาก body');
  assert.strictEqual(out.attachmentHistory.length, 1);
  assert.strictEqual(out.attachmentHistory[0].attachment, '1765100000000_old.jpg');
});
test('หัวใจของทั้งงาน: ไม่มีฟิลด์อื่นเปลี่ยนเลยแม้แต่ตัวเดียว', () => {
  const X = makePatch();
  const had = { ...FULL, attachment: '1765100000000_old.jpg', attachmentName: 'เก่า.jpg' };
  const out = X.retroAttachmentPatch(had, BODY_OK, OWNER, NOW);
  const ALLOWED = new Set(['attachment', 'attachmentName', 'attachmentUpdatedAt',
                           'attachmentUpdatedBy', 'attachmentHistory']);
  const keys = new Set([...Object.keys(had), ...Object.keys(out)]);
  for (const k of keys) {
    if (ALLOWED.has(k)) continue;
    assert.deepStrictEqual(out[k], had[k], `ฟิลด์ ${k} เปลี่ยนไป ซึ่งห้ามเด็ดขาด`);
  }
  // ระบุชัดอีกชั้นสำหรับฟิลด์ที่พังแล้วผู้ใช้เห็นทันที
  for (const k of ['status', 'approvalRoute', 'approver', 'approvedAt', 'days',
                   'dateFrom', 'dateTo', 'otAmount']) {
    assert.deepStrictEqual(out[k], FULL[k], k);
  }
});
test('ไม่ส่ง attachmentName มา: ใช้ชื่อไฟล์บนเซิร์ฟเวอร์แทน ไม่ปล่อยให้เป็น undefined', () => {
  const X = makePatch();
  const out = X.retroAttachmentPatch(FULL, { attachment: GOOD_FILE }, OWNER, NOW);
  assert.strictEqual(out.attachmentName, GOOD_FILE);
});
// เพดานความยาวต้องเป็นตัวเดียวกับที่ validateLeaveFreeFields() บังคับกับเส้นทางเขียนอื่น
// (ค้นข้อความ "attachmentName must be 150 characters or fewer" ใน server.js) -- ไม่งั้นชื่อยาว
// เข้าได้ทางนี้แต่เข้าไม่ได้ทางอื่น และยามข้อนี้จะจับทันทีถ้าใครขยับเลขใดเลขหนึ่งข้างเดียว
test('attachmentName ถูกตัดที่เพดานเดียวกับเส้นทางเขียนอื่น (150)', () => {
  // ผูกกับ "ด่านที่คืนข้อความนั้น" ไม่ใช่กับ `attachmentName.length > N` ตัวแรกที่เจอในไฟล์ --
  // ถ้าวันหน้ามีด่านความยาวตัวอื่นเพิ่มมาก่อนหน้านี้ ยามจะไปอ่านเลขของตัวที่ไม่เกี่ยวโดยไม่มีใครรู้
  const capBlock = /attachmentName\.length > (\d+)\)[\s\S]{0,200}?attachmentName must be \1 characters or fewer/
    .exec(SERVER_SRC);
  assert.ok(capBlock, 'ไม่พบด่านความยาว attachmentName ที่คู่กับข้อความแจ้งเตือนของมัน');
  const CAP = Number(capBlock[1]);
  assert.strictEqual(CAP, 150, 'เพดานใน validateLeaveFreeFields เปลี่ยนไป ให้ขยับทั้งสองที่พร้อมกัน');
  const X = makePatch();
  const out = X.retroAttachmentPatch(FULL, { attachment: GOOD_FILE, attachmentName: 'ก'.repeat(400) }, OWNER, NOW);
  assert.strictEqual(out.attachmentName.length, CAP, `ได้ ${out.attachmentName.length} ตัว`);
});

// ---------- ชุดที่ 4: route ต้องเดินผ่านสองฟังก์ชันนั้น และต้องไม่มีทางแตะสถานะ ----------
// ชุดนี้จับข้อความโดยเจตนา เพราะ route ของ express ดึงมารันใน vm ไม่ได้ -- แต่จับในสิ่งที่
// "ถ้าเขียนผิดจะพังจริง" ไม่ใช่จับว่ามีคำนั้นอยู่ในไฟล์
function routeSource() {
  const start = SERVER_SRC.indexOf("app.post('/api/leaves/:id/attachment'");
  assert.notStrictEqual(start, -1, "ไม่พบ route POST /api/leaves/:id/attachment");
  // ตัดถึง `}));` ที่ต้นบรรทัดตัวแรก ซึ่งคือจุดปิดของตัว route เอง -- ฉบับแรกตัดถึง `\napp.`
  // ตัวถัดไป ซึ่งกลืนคอมเมนต์และโค้ดของย่านถัดไปเข้ามาด้วย ⇒ ยามข้อ "ห้ามมี status:" จะแดงหรือ
  // เขียวด้วยเนื้อของ route อื่นโดยไม่มีใครรู้ · ด่านสองข้อล่างยืนยันว่าตัดมาได้ช่วงที่ถูกจริง
  const end = SERVER_SRC.indexOf('\n}));', start);
  assert.notStrictEqual(end, -1, 'ไม่พบจุดปิดของ route');
  const src = SERVER_SRC.slice(start, end);
  assert.ok(!/\napp\.(get|post|put|delete|use)\(/.test(src),
    'ช่วงที่ตัดมากลืน route อื่นเข้ามาด้วย -- ยามข้ออื่นจะตัดสินด้วยโค้ดที่ไม่เกี่ยว');
  assert.ok(src.includes('retroAttachmentPatch('), 'ช่วงที่ตัดมาสั้นเกินไป ไม่ถึงเนื้อของ route');
  return src;
}

console.log('\nroute');
// ยามชุดนี้เคยจับแค่ "มีคำนี้อยู่ในช่วงนั้น" ซึ่งเขียวได้ทั้งที่โค้ดพัง (รีวิว task 4 2026-12-08
// ไล่ให้ทีละข้อ) ⇒ ทุกข้อผูกกับรูปร่างของโค้ดที่ถ้าเขียนผิดจะไม่แมตช์
test('handler ถูกครอบด้วย withLeavesLock จริง ไม่ใช่แค่มีคำนั้นอยู่', () => {
  assert.ok(/app\.post\('\/api\/leaves\/:id\/attachment',\s*withLeavesLock\(/.test(routeSource()),
    'ต้องเป็น app.post(path, withLeavesLock(handler)) -- การมีคำว่า withLeavesLock เฉยๆ ไม่พอ');
});
test('fail-closed 503 ผูกกับการอ่านที่ล้มเหลวจริง ทั้ง leaves.json และ uploadOwners.json', () => {
  const src = routeSource();
  assert.ok(/leaves === null\)\s*return res\.status\(503\)/.test(src),
    'อ่าน leaves.json ไม่ได้ ต้อง 503 ไม่ใช่เดินต่อด้วยรายการว่าง');
  assert.ok(/owners === null\)\s*return res\.status\(503\)/.test(src),
    'อ่าน uploadOwners.json ไม่ได้ ต้อง 503 -- ไม่งั้นด่านเจ้าของไฟล์ตัดสินด้วยทะเบียนว่าง');
});
test('route เรียกด่านตรวจและตัวสร้างใบฉบับใหม่ ไม่ตัดสินใจเองซ้ำ', () => {
  const src = routeSource();
  assert.ok(/const err = retroAttachmentError\(/.test(src) && /if \(err\) return res\.status\(err\.status\)/.test(src),
    'ต้องเรียก retroAttachmentError แล้วตอบกลับตาม status/code ที่มันคืนมา');
  assert.ok(/leaves\[idx\] = retroAttachmentPatch\(/.test(src),
    'ใบฉบับใหม่ต้องมาจาก retroAttachmentPatch() เท่านั้น');
});
test('route ไม่มีทางเขียนทับสถานะหรือฟิลด์การอนุมัติเลย', () => {
  const src = routeSource();
  // 1) ห้ามเขียนชื่อฟิลด์ที่ห้ามแตะลงไปตรงๆ (เพิ่ม rejectReason ที่ฉบับแรกลืม)
  for (const forbidden of [/\bstatus\s*:/, /\bapprover\s*:/, /\bapprovedAt\s*:/,
                           /\bapprovalRoute\s*:/, /\brejectReason\s*:/,
                           /\.status\s*=/, /\['status'\]/, /\["status"\]/]) {
    assert.ok(!forbidden.test(src),
      `route ไม่ควรมี ${forbidden} -- การแนบไฟล์ต้องไม่เปลี่ยนสถานะใบ`);
  }
  // 2) และห้ามมีทางอ้อม: ไม่ว่าจะ Object.assign หรือกระจาย body ลงใบ
  for (const sneaky of [/Object\.assign\s*\(\s*leave/, /\{\s*\.\.\.leave\s*,\s*\.\.\.body/,
                        /\.\.\.body\b/]) {
    assert.ok(!sneaky.test(src),
      `route ไม่ควรมี ${sneaky} -- การกระจาย body ลงใบเปิดทางให้ client เขียนฟิลด์ใดก็ได้`);
  }
  // 3) การเขียนลง leaves[idx] ต้องมีที่เดียว และมาจาก retroAttachmentPatch() เท่านั้น
  const writes = src.match(/leaves\[idx\]\s*=/g) || [];
  assert.strictEqual(writes.length, 1, `พบการเขียนลง leaves[idx] ${writes.length} จุด ต้องมีจุดเดียว`);
});
test('route ไม่ส่งอีเมลและไม่ส่ง push ตามที่เจ้าของสั่ง', () => {
  const src = routeSource();
  assert.ok(!/sendMail|sendPush|notifyApprov/i.test(src), 'ต้องไม่แจ้งเตือนใคร');
});
// ข้อนี้ตรวจ **เฉพาะฝั่ง server** โดยเจตนา · handler ฝั่ง app.js เป็นงานของ Task 6 และยามที่
// พินว่าชื่อ type ตรงกันสองฝั่งอยู่ในชุดที่ 6 -- ถ้าเอามารวมไว้ที่นี่ เทสต์จะแดงค้างตั้งแต่
// จบ Task 4 ถึงจบ Task 6 ซึ่งทำให้ reviewer ของ Task 5 อ่านผลเทสต์ไม่ได้ว่าอะไรพังจริง
// ยามข้อนี้เป็น **บัญชีขาว** ล็อกรูปของข้อความทั้งก้อน ไม่ใช่บัญชีดำที่ไล่แบน `leave:` กับชื่อ
// ฟิลด์ทีละตัว · รีวิวรอบสอง (2026-12-08) ชี้ว่าบัญชีดำรอดได้ง่ายเกินไป: `...leaves[idx]`,
// `payload: leaves[idx]`, `data: leave` ผ่านหมด ทั้งที่รั่วเท่ากัน ⇒ อนุญาตรูปเดียวเท่านั้น
// ถ้าวันหน้าต้องส่งฟิลด์เพิ่ม ต้องมาแก้ยามข้อนี้ด้วยมือ ซึ่งเป็นจุดที่คนแก้จะได้อ่านว่าทำไม
// (`[^}]*` ด้านล่างไม่แมตช์ถ้ามีออบเจ็กต์ซ้อนอยู่ในข้อความ ⇒ แดงที่ข้อ "route ต้อง broadcast"
//  ซึ่งเป็นพฤติกรรมที่ตั้งใจ: รูปที่ยามนี้ไม่รู้จัก ต้องไม่ผ่านเงียบๆ ห้ามไป "แก้" ให้มันหลวมลง)
test('ข้อความ WebSocket ต้องเป็นรูปที่อนุญาตเท่านั้น -- broadcast() ไม่ย่อตามสิทธิ์ของใคร', () => {
  const src = routeSource();
  const m = /broadcast\(\{[^}]*\}\)/.exec(src);
  assert.ok(m, 'route ต้อง broadcast ด้วยออบเจ็กต์ชั้นเดียวที่ยามข้อนี้รู้จัก');
  const ALLOWED = /^broadcast\(\{\s*type:\s*'LEAVE_ATTACHMENT_UPDATED',\s*id,\s*userId:\s*leaves\[idx\]\.userId\s*\}\)$/;
  assert.ok(ALLOWED.test(m[0]),
    `ข้อความ broadcast ต้องมีแค่ type/id/userId · กฎของเจ้าของ 2026-08-13 ห้าม reason / note / ` +
    `ชื่อไฟล์แนบ ไปถึงเพื่อนร่วมงาน และ broadcast() ส่งก้อนเดียวกันให้ทุกคน ⇒ ได้: ${m[0]}`);
});
test('ฟิลด์ร่องรอยสามตัวต้องไม่อยู่ในรายการที่ client เขียนได้', () => {
  const from = SERVER_SRC.indexOf('const TYPE_SCOPED_LEAVE_FIELDS');
  const to = SERVER_SRC.indexOf('const VALID_LEAVE_TYPES');
  assert.ok(from !== -1 && to > from, 'ไม่พบรายการฟิลด์ตามลำดับที่คาด -- ยามข้อนี้จะกลายเป็นข้อว่าง');
  const lists = SERVER_SRC.slice(from, to);
  // ยืนยันว่าตัดมาได้ช่วงที่ถูกจริง ไม่ใช่สตริงว่างที่ทำให้ assertion ข้างล่างผ่านฟรี
  assert.ok(lists.includes("'attachment'") && lists.includes("'attachmentName'"),
    'ช่วงที่ตัดมาต้องมีฟิลด์ไฟล์แนบที่ client เขียนได้จริงอยู่ด้วย');
  for (const f of ['attachmentUpdatedAt', 'attachmentUpdatedBy', 'attachmentHistory']) {
    assert.ok(!lists.includes(`'${f}'`),
      `${f} ต้องไม่อยู่ในรายการฟิลด์ที่รับจาก client -- ไม่งั้นปลอมประวัติได้`);
  }
});

// ---------- ชุดที่ 5: ฝั่งหน้าเว็บ ----------
// **รันตัวช่วยปุ่มจริง** ไม่ใช่จับข้อความในฟังก์ชัน -- เพราะ `/canAttachToApprovedLeave\(/.test(fn)`
// เขียวได้ทั้งที่เงื่อนไขกลับหัว หรือผลลัพธ์ถูกทิ้ง · ส่วนที่รันไม่ได้จริงๆ คือจุดเสียบสามจุด
// (อยู่ในฟังก์ชันที่แตะ DOM) ซึ่งยังต้องจับข้อความ และเทสต์ถัดไปทำหน้าที่นั้น
function makeButton(viewerId) {
  const ctx = {
    currentLang: 'en',
    window: {},
    currentUser: viewerId == null ? null : { id: viewerId, name: 'Somchai', role: 'user' },
  };
  vm.createContext(ctx);
  vm.runInContext([
    extractConstLine(APP_SRC, 'ATTACHABLE_LEAVE_TYPES', 'attendance/js/app.js'),
    extractFunction(APP_SRC, 'L'),
    extractFunction(APP_SRC, 'canAttachToApprovedLeave'),
    extractFunction(APP_SRC, 'retroAttachButtonHtml'),
  ].join('\n'), ctx);
  return ctx.retroAttachButtonHtml;
}
const OWN_SICK = { id: 7, userId: 1, type: 'sick', status: 'approved' };
test('ใบลาป่วยที่อนุมัติแล้วของเจ้าตัว ได้ปุ่มที่เรียก attachToApprovedLeave พร้อม id', () => {
  const html = makeButton(1)(OWN_SICK);
  assert.ok(/<button/.test(html), 'ต้องได้ปุ่ม');
  assert.ok(html.includes('attachToApprovedLeave(7)'), 'onclick ต้องส่ง id ของใบนั้น');
  assert.ok(html.includes('Attach file'), 'ยังไม่มีไฟล์ ⇒ ข้อความต้องเป็น Attach ไม่ใช่ Change');
});
test('ใบที่มีไฟล์แล้ว ปุ่มต้องเปลี่ยนเป็น Change file (ผู้ใช้ต้องรู้ว่ากำลังทับ)', () => {
  const html = makeButton(1)({ ...OWN_SICK, attachment: '1765200000000_a.pdf' });
  assert.ok(html.includes('Change file'), `ได้: ${html}`);
});
test('ใบของคนอื่น ไม่มีปุ่มเลย -- บัญชี md/accounting ก็ไม่มี (เจ้าของสั่ง 2026-12-08)', () => {
  assert.strictEqual(makeButton(2)(OWN_SICK), '');
  assert.strictEqual(makeButton(null)(OWN_SICK), '');
});
test('ใบที่ยังไม่อนุมัติ หรือเป็นประเภทที่ไม่รับไฟล์แนบ ไม่มีปุ่ม', () => {
  const btn = makeButton(1);
  assert.strictEqual(btn({ ...OWN_SICK, status: 'pending' }), '');
  assert.strictEqual(btn({ ...OWN_SICK, status: 'revoked' }), '');
  assert.strictEqual(btn({ ...OWN_SICK, type: 'annual' }), '');
  assert.strictEqual(btn({ ...OWN_SICK, type: 'business' }), '');
});
test('ปุ่มถูกเสียบครบทั้งสามจุดที่เจ้าของใบเห็นใบของตัวเอง', () => {
  // ตารางประวัติการลา (ครอบ sick) -- การ์ด My Requests (ครอบ ot/driver-ot/holiday-work)
  // -- modal รายละเอียด · ถ้าเสียบไม่ครบ ผู้ใช้บางประเภทจะไม่มีทางแนบได้เลย ซึ่งเป็นรอยเดิม
  // ของโค้ดชุดนี้ (showApprovalDetail ถูกแก้แต่ buildApprovalCard ไม่ถูกแก้)
  const hist = extractFunction(APP_SRC, 'renderLeaveHistory');
  const mine = extractFunction(APP_SRC, 'renderMyRequests');
  const detail = extractFunction(APP_SRC, 'showLeaveDetail');
  for (const [name, src] of [['renderLeaveHistory', hist], ['renderMyRequests', mine],
                             ['showLeaveDetail', detail]]) {
    assert.ok(/retroAttachButtonHtml\(/.test(src), `${name} ยังไม่ได้เสียบปุ่ม`);
  }
});
test('modal รายละเอียดต้องโชว์แถวไฟล์แนบได้แม้ยังไม่มีไฟล์ (ไม่งั้นไม่มีที่ให้กดแนบ)', () => {
  const detail = extractFunction(APP_SRC, 'showLeaveDetail');
  const i = detail.indexOf('leave-detail-attachment-row');
  assert.notStrictEqual(i, -1);
  const block = detail.slice(i, i + 700);
  assert.ok(/canAttachToApprovedLeave\(|retroAttachButtonHtml\(/.test(block),
    'แถวไฟล์แนบต้องโชว์เมื่อแนบย้อนหลังได้ ไม่ใช่โชว์เฉพาะเมื่อ l.attachment มีค่า');
});
test('ตอนทับไฟล์เดิมต้องถามยืนยันก่อน และถามเฉพาะเมื่อมีไฟล์เดิม', () => {
  const fn = extractFunction(APP_SRC, 'attachToApprovedLeave');
  // ผูกกับรูป `if (l.attachment && !confirm(` -- คำว่า confirm ที่โผล่ในคอมเมนต์ก็ทำให้ /confirm/i
  // ผ่านได้ และการถามยืนยันกับใบที่ยังไม่มีไฟล์เลยคือการถามเรื่องที่ไม่ได้เกิด (รีวิว task 5)
  assert.ok(/if \(l\.attachment && !confirm\(/.test(fn),
    'ต้องถามยืนยันเมื่อ l.attachment มีค่าเท่านั้น -- ไม่ใช่ถามทุกครั้ง');
});
test('ลำดับขั้นตอนแนบไฟล์: ตรวจขนาด -> /api/upload -> route ใหม่', () => {
  // อัปโหลดอยู่ใน onRetroAttachFilePicked (ต่อจากการเลือกไฟล์) ไม่ใช่ใน attachToApprovedLeave
  const fn = extractFunction(APP_SRC, 'onRetroAttachFilePicked');
  const iSize = fn.indexOf('10 * 1024 * 1024');
  const iUpload = fn.indexOf("'/api/upload'");
  const iAttach = fn.indexOf('/attachment`');
  assert.ok(iSize !== -1, 'ต้องจำกัดขนาดเหมือน uploadOTAttachment');
  assert.ok(iUpload !== -1, 'ต้องอัปโหลดผ่าน /api/upload ตัวเดิม');
  assert.ok(iAttach !== -1, 'ต้องเรียก route ใหม่');
  // ลำดับสำคัญจริง: ถ้าอัปโหลดก่อนตรวจขนาด ไฟล์ 50MB จะถูกส่งขึ้นไปแล้วค่อยถูกปฏิเสธ และถ้า
  // เรียก route ก่อนอัปโหลดเสร็จ ชื่อไฟล์ที่ส่งไปจะยังไม่มีอยู่บนดิสก์ ⇒ ได้ attach-missing-file
  assert.ok(iSize < iUpload, 'ต้องตรวจขนาดก่อนอัปโหลด');
  assert.ok(iUpload < iAttach, 'ต้องอัปโหลดเสร็จก่อนเรียก route ใหม่');
  assert.ok(/apiFetch\(/.test(fn), 'ต้องยิงผ่าน apiFetch -- ด่านเขียนของระบบอยู่ในนั้น');
  // ข้อความล้มเหลวต้องใช้ type ที่ showToast รู้จัก (success/danger/warning/info)
  assert.ok(/showToast\([^)]*'danger'\)/.test(fn),
    "ข้อความล้มเหลวต้องเป็น 'danger' -- 'error' ให้ border-left: solid undefined");
});
// รายการนี้ต้องครบทุกข้อความใหม่ที่ส่งผ่าน L() ในงานนี้ · 'No file attached' ขาดไปในฉบับแรก
// ของแผน ซึ่งเป็นรอยเดิมของโปรเจกต์: ข้อความขึ้นไทย/อังกฤษแต่ญี่ปุ่นได้อังกฤษกลับมา
//
// **รันไฟล์จริงแล้วอ่านค่าจากออบเจ็กต์** ไม่ใช่จับข้อความ · รีวิว task 5 (2026-12-08) จับได้ว่า
// การเช็ก JA_SRC.includes('"คีย์"') ผ่านได้จาก **คอมเมนต์** ที่เอ่ยชื่อคีย์นั้น ⇒ สองคีย์ที่
// task นี้ไม่ได้เพิ่ม (มีอยู่ก่อนแล้ว) จะผ่านฟรีจากคอมเมนต์ และถ้าวันหน้าใครลบคีย์จริงออกไป
// ยามจะไม่จับ · การรันไฟล์ยังพิสูจน์ด้วยว่าค่าที่ได้ไม่ใช่สตริงว่างและไม่ใช่อังกฤษซ้ำคีย์
test('ข้อความใหม่ทุกตัวมีคีย์ภาษาญี่ปุ่นครบ และมีคำแปลจริง', () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'attendance/lang/ja.js'), 'utf8'), ctx);
  const JA = ctx.window.LANG_JA;
  assert.ok(JA && typeof JA === 'object', 'ja.js ต้องตั้งค่า window.LANG_JA');
  for (const key of ['📎 Attach file', '📎 Change file', 'No file attached',
                     'Replace the existing file? The old file stays in the record history.',
                     'File attached', 'File must not exceed 10MB',
                     'Could not attach the file. Please try again.',
                     'Still uploading the previous file — please wait']) {
    const ja = JA[key];
    assert.ok(typeof ja === 'string' && ja.trim() !== '', `ja.js ขาดคีย์: ${key}`);
    assert.notStrictEqual(ja, key, `ja.js คีย์ ${key} ยังเป็นอังกฤษตัวเดิม ไม่ใช่คำแปล`);
  }
});
test('cache-buster ของ app.js และ ja.js ถูกบัมพ์เป็นวันที่ 2026-12-08 ขึ้นไป', () => {
  const HTML = fs.readFileSync(path.join(ROOT, 'attendance/index.html'), 'utf8');
  for (const file of ['js/app.js', 'lang/ja.js']) {
    const m = new RegExp(`${file.replace('/', '\\/')}\\?v=(\\d{8})`).exec(HTML);
    assert.ok(m, `ไม่พบ cache-buster ของ ${file}`);
    assert.ok(Number(m[1]) >= 20261208, `${file} ยังเป็น ${m[1]} ต้องบัมพ์เป็น 20261208 ขึ้นไป`);
  }
});

// 2026-12-08 (รีวิว Task 5 รอบสอง): สองยามนี้จับรูปหน้าตาของโค้ด เพราะ attachToApprovedLeave()
// อยู่ในขอบเขตที่ต้องมี document / showToast / DATA_LEAVES จริง ดึงมารันเดี่ยวไม่ได้ — การรันของจริง
// เป็นงานของ Task 7 (เปิดเบราว์เซอร์จริง) · สิ่งที่ยามสองข้อนี้ห้ามคือ การหายไปของสองด่าน
// ที่รีวิวสั่งให้ใส่ ไม่ใช่การพิสูจน์ว่ามันทำงานถูก
test('attachToApprovedLeave ดัก observer เป็นอย่างแรก เหมือน shortenLeave()', () => {
  const fn = extractFunction(APP_SRC, 'attachToApprovedLeave');
  const body = fn.slice(fn.indexOf('{') + 1);
  const iObserver = body.indexOf('blockIfObserver()');
  assert.notStrictEqual(iObserver, -1,
    'attachToApprovedLeave ต้องเรียก blockIfObserver() -- บัญชี observer ยังเห็นปุ่มของใบตัวเอง ' +
    'แต่ middleware กลางตอบ 403 อังกฤษดิบ');
  for (const later of ['confirm(', 'DATA_LEAVES', '.click()']) {
    const iLater = body.indexOf(later);
    assert.notStrictEqual(iLater, -1, `ไม่พบ ${later} ใน attachToApprovedLeave`);
    assert.ok(iObserver < iLater,
      `blockIfObserver() ต้องมาก่อน ${later} -- ไม่ใช่หลังจากที่ผู้ใช้เสียเวลาไปแล้ว`);
  }
});
test('ยาม busy อยู่ทั้งตอนเริ่มกดและตอนไฟล์ถูกเลือก', () => {
  for (const name of ['attachToApprovedLeave', 'onRetroAttachFilePicked']) {
    const fn = extractFunction(APP_SRC, name);
    assert.ok(/_retroAttachBusy/.test(fn), `${name} ยังไม่ดู _retroAttachBusy`);
  }
  // ตัวแปรต้องประกาศก่อนฟังก์ชันทั้งสอง ไม่ใช่หลัง (let ไม่ถูก hoist — lint จับ TDZ ไม่ได้)
  const iDecl = APP_SRC.indexOf('let _retroAttachBusy');
  assert.notStrictEqual(iDecl, -1, 'ไม่พบจุดประกาศ _retroAttachBusy');
  for (const name of ['async function attachToApprovedLeave', 'async function onRetroAttachFilePicked']) {
    const iFn = APP_SRC.indexOf(name);
    assert.notStrictEqual(iFn, -1, `ไม่พบ ${name}`);
    assert.ok(iDecl < iFn, `let _retroAttachBusy ต้องอยู่ก่อน ${name}`);
  }
});

// ---------- ชุดที่ 6: ข้อความ WebSocket ----------
// ยามชุดนี้จับข้อความ **โดยเจตนา** เพราะ handler อยู่ในคลอเชอร์ของ onmessage ที่แตะ DOM
// ดึงมารันเดี่ยวไม่ได้ · แต่ข้อที่สำคัญที่สุดรันเทียบได้จริง: ชื่อ type ต้องตรงกันสองฝั่ง
// (บั๊กที่คอมเมนต์เหนือ LEAVES_ATTACHMENTS_CLEARED ใน app.js บอกว่าเคยเกิดจริง คือ
//  backend ยิงข้อความที่ฝั่งหน้าเว็บไม่มี handler เลย -- เงียบ ไม่มีใครรู้)
console.log('\nข้อความ WebSocket');
test('ชื่อ type ที่ server ยิง กับที่ app.js รับ ต้องเป็นสตริงเดียวกัน', () => {
  assert.ok(SERVER_SRC.includes("type: 'LEAVE_ATTACHMENT_UPDATED'"),
    'server.js ยังไม่ broadcast LEAVE_ATTACHMENT_UPDATED (Task 4)');
  assert.ok(APP_SRC.includes("data.type === 'LEAVE_ATTACHMENT_UPDATED'"),
    'app.js ยังไม่มี handler ของ LEAVE_ATTACHMENT_UPDATED');
});
test('handler ดึงของจริงมาใหม่ ไม่เชื่อค่าในข้อความ และวาดซ้ำทุกหน้าที่โชว์ใบนั้นได้', () => {
  const i = APP_SRC.indexOf("data.type === 'LEAVE_ATTACHMENT_UPDATED'");
  assert.notStrictEqual(i, -1);
  // ขอบเขตของ handler ต้องผูกกับโค้ดจริง ไม่ใช่จำนวนตัวอักษรคงที่: handler จริงยาวราว 650 ตัวอักษร
  // ถ้าใช้หน้าต่าง 900 ตัว จะกินเข้า handler FINALIZE_UPDATED ไปอีกราว 250 ตัว และถ้า handler นี้หดลง
  // ยามจะไปยืมบรรทัดของ handler ข้างเคียงมาผ่านแทน จึงตัดที่ `if (data.type ===` ตัวถัดไปหลังจุดเริ่ม
  // (ใช้ 900 ตัวเป็นทางสำรองเฉพาะกรณีหาตัวถัดไปไม่เจอ)
  const nextHandler = APP_SRC.indexOf('if (data.type ===', i + 1);
  const block = APP_SRC.slice(i, nextHandler !== -1 ? nextHandler : i + 900);
  // ข้อความนี้ไม่พาใบมา (กฎความเป็นส่วนตัวของเจ้าของ 2026-08-13) ⇒ handler ต้องไปดึงของจริง
  assert.ok(/loadLeavesFromBackend\(\)/.test(block),
    'ต้องดึงใบจาก GET /api/leaves ที่ผ่าน auth แล้ว ไม่ใช่อ่านจาก data.leave');
  assert.ok(!/data\.leave/.test(block),
    'ห้ามอ่าน data.leave -- ข้อความนี้ไม่มีใบ และถ้ามีก็แปลว่าฝั่ง server รั่วข้อมูลแล้ว');
  // ต้องกรองว่าใครมีสิทธิ์เห็นใบเต็มใบ ไม่ใช่ให้ทุกคนยิง GET /api/leaves ทุกครั้งที่มีใครแนบไฟล์
  assert.ok(/data\.userId === currentUser\.id/.test(block) && /isMdAccountingView\(\)/.test(block),
    'ต้องดึงเฉพาะเจ้าของใบและคนที่เห็นทุกใบเต็มใบ');
  // ผู้จัดการต้องอยู่ในด่านด้วย ไม่งั้นผู้จัดการจะหยุดเห็นการอัปเดตสดโดยไม่มีเทสต์ไหนรู้
  assert.ok(block.includes("actingRoles().includes('manager')"),
    'ด่านต้องรวมผู้จัดการ (actingRoles().includes(\'manager\')) ไว้ด้วย');
  // ลำดับต้องเป็น: ประกาศ seesFullRecord → เช็คด่าน → ค่อยดึงใหม่ ถ้าย้ายการดึงออกนอกด่าน
  // ทุกแท็บที่เชื่อมต่ออยู่จะดึง GET /api/leaves ทุกครั้งที่มีใครแนบไฟล์ รวมคนที่ไม่มีสิทธิ์เห็นใบ
  const iDecl = block.indexOf('const seesFullRecord');
  const iGate = block.indexOf('if (seesFullRecord)');
  const iFetch = block.indexOf('loadLeavesFromBackend');
  assert.ok(iDecl !== -1, 'ไม่พบการประกาศ const seesFullRecord ใน handler');
  assert.ok(iGate > iDecl, 'if (seesFullRecord) ต้องอยู่หลังการประกาศ seesFullRecord');
  assert.ok(iFetch > iGate, 'loadLeavesFromBackend ต้องอยู่ภายในด่าน if (seesFullRecord) ไม่ใช่ก่อนหรือนอกด่าน');
  for (const fn of ['renderLeaveHistory', 'renderMyRequests', 'renderApprovals', 'showLeaveDetail']) {
    assert.ok(block.includes(`${fn}(`), `handler ยังไม่วาดซ้ำ ${fn}`);
  }
});


// ===== ชุดที่ 7: ตัวแปลข้อความปฏิเสธจากหลังบ้าน (2026-12-11 เจ้าของสั่ง) =====
// ยามชุดนี้ **รันฟังก์ชันจริง** ไม่ใช่จับข้อความ และดึงรายการ code จาก server.js เอง
// ⇒ เพิ่ม code ใหม่ที่หลังบ้านแล้วลืมแปล ยามแดงทันที (นี่คือดริฟต์ที่ชุดนี้ตั้งใจจับ)
const ERR_FN_SRC = extractFunction(APP_SRC, 'retroAttachErrorText');

function runErrText() {
  const ctx = {
    L: (en) => en,
    _retroAttachInput: { accept: '.jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx' },
  };
  vm.createContext(ctx);
  vm.runInContext(ERR_FN_SRC + '; globalThis.__f = retroAttachErrorText;', ctx);
  return ctx.__f;
}
const FALLBACK = 'Could not attach the file. Please try again.';

test('ทุก code ที่ route ส่งมา มีคำแปลเป็นของตัวเอง ไม่ตกไปที่ข้อความสำรอง', () => {
  const codes = [...new Set([...SERVER_SRC.matchAll(/code: *'(attach-[a-z-]+)'/g)].map(m => m[1]))];
  assert.ok(codes.length >= 6, `ควรเจอ code อย่างน้อย 6 ตัวใน server.js แต่เจอ ${codes.length}`);
  const f = runErrText();
  for (const c of codes) {
    const out = f(400, c);
    assert.ok(typeof out === 'string' && out.trim() !== '', `code ${c} ไม่ได้ข้อความกลับมา`);
    assert.notStrictEqual(out, FALLBACK,
      `code ${c} ตกไปที่ข้อความสำรอง -- หลังบ้านส่ง code นี้มาแต่ตัวแปลไม่รู้จัก`);
  }
});

test('คำตอบที่ไม่มี code แปลตามรหัส HTTP และรหัสที่ไม่รู้จักตกไปที่ข้อความสำรอง', () => {
  const f = runErrText();
  for (const s of [401, 403, 404, 413, 429, 503]) {
    assert.notStrictEqual(f(s, ''), FALLBACK, `HTTP ${s} ยังไม่มีคำแปลของตัวเอง`);
  }
  assert.strictEqual(f(500, ''), FALLBACK, 'HTTP 500 ควรใช้ข้อความสำรอง');
  assert.strictEqual(f(418, 'something-new'), FALLBACK, 'code ที่ไม่รู้จักควรใช้ข้อความสำรอง');
});

test('ชนิดไฟล์ที่ไม่รองรับบอกรายการนามสกุล และดึงจาก accept ไม่ใช่สำเนาใหม่', () => {
  const f = runErrText();
  const out = f(400, 'upload-bad-type');
  assert.ok(/PDF/.test(out) && /JPG/.test(out), `ต้องบอกนามสกุลที่รองรับ แต่ได้: ${out}`);
  assert.ok(!/\./.test(out.split(': ')[1] || ''), 'ไม่ควรมีจุดนำหน้านามสกุล');
  // ห้ามประกาศรายการนามสกุลเป็นสำเนาที่สามในฟังก์ชันนี้
  assert.ok(/_retroAttachInput[\s\S]*accept/.test(ERR_FN_SRC),
    'ต้องดึงรายการนามสกุลจาก accept ของช่องเลือกไฟล์ ไม่ใช่พิมพ์สำเนาใหม่');
  assert.ok(!/'jpg'|"jpg"/.test(ERR_FN_SRC), 'เจอสำเนารายการนามสกุลในฟังก์ชัน');
});

test('เส้นทางล้มเหลวต้องแปลก่อนขึ้น toast ไม่ส่ง message ของหลังบ้านตรงๆ', () => {
  const picked = extractFunction(APP_SRC, 'onRetroAttachFilePicked');
  assert.ok(/retroAttachErrorText\(res\.status, data\.code\)/.test(picked),
    'ต้องแปลด้วย code ที่ route ส่งมา');
  assert.ok(/retroAttachErrorText\(up\.status,/.test(picked),
    'ขั้นอัปโหลดก็ต้องแปล ไม่ใช่แปลแค่ขั้นแนบ');
  assert.ok(!/data\.message/.test(picked),
    'ยังมี data.message -- ข้อความอังกฤษของหลังบ้านจะขึ้น toast บนหน้าจอภาษาไทย/ญี่ปุ่น');
  assert.ok(!/upData\.message/.test(picked), 'ยังมี upData.message');
});

test('ข้อความทุกตัวในตัวแปลมีคีย์ภาษาญี่ปุ่น', () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'attendance/lang/ja.js'), 'utf8'), ctx);
  const JA = ctx.window.LANG_JA;
  const keys = [...ERR_FN_SRC.matchAll(/L\('((?:[^'\\]|\\.)*)'/g)].map(m => m[1]);
  assert.ok(keys.length >= 12, `ควรเจอข้อความอย่างน้อย 12 ตัวในตัวแปล แต่เจอ ${keys.length}`);
  for (const k of keys) {
    assert.ok(typeof JA[k] === 'string' && JA[k].trim() !== '', `ja.js ขาดคีย์: ${k}`);
    assert.notStrictEqual(JA[k], k, `ja.js คีย์ "${k}" ยังเป็นอังกฤษตัวเดิม`);
  }
});

// ===== ชุดที่ 8: เพดานความยาวของชื่อไฟล์แนบ (2026-12-11 เจ้าของสั่ง "แก้เลย") =====
// ยามชุดนี้ **คำนวณค่าที่แย่ที่สุดจากตัวสร้างชื่อไฟล์ในซอร์สจริง** ไม่พิมพ์เลขเพดานซ้ำที่นี่
// เพราะถ้าพิมพ์ซ้ำ วันหน้าใครขยาย substring(0, 75) หรือเพิ่มนามสกุลที่ยาวกว่า ยามจะยังเขียว
// ทั้งที่เพดานกลับมาแคบเกินอีกรอบ -- ซึ่งคือบั๊กที่ชุดนี้เกิดมาเพื่อกัน
const SERVER_LABEL = 'attendance-server/backend/server.js';

function uploadRouteSource() {
  const start = SERVER_SRC.indexOf("app.post('/api/upload'");
  assert.notStrictEqual(start, -1, "หา route POST /api/upload ไม่เจอ");
  const end = SERVER_SRC.indexOf('\napp.', start + 1);
  const src = SERVER_SRC.slice(start, end === -1 ? SERVER_SRC.length : end);
  // กันกรณีตัดสั้นเกิน: ชิ้นที่ได้ต้องมีบรรทัดที่ประกอบชื่อไฟล์อยู่จริง
  assert.ok(src.includes('const filename = '),
    'ชิ้นส่วนของ route ที่ตัดมาไม่มีบรรทัดที่ประกอบชื่อไฟล์ ⇒ ตัวจับขอบเขตพัง');
  return src;
}

// ดึงตัวเลขของตัวสร้างชื่อไฟล์จากซอร์ส ไม่ใช่จากความจำ
function uploadFilenameParts() {
  const src = uploadRouteSource();
  // ตัวล้างอักขระต้องเป็นตัวเดิม ไม่งั้นการทำซ้ำในยามข้างล่างจะไม่ตรงของจริง
  assert.ok(src.includes("replace(/[^a-zA-Z0-9.\\-_]/g, '_')"),
    'ตัวล้างอักขระของ /api/upload เปลี่ยนไป ⇒ ให้ปรับยามชุดนี้ตามก่อนเชื่อผล');
  // อ่านเลขจาก "โค้ด" เท่านั้น ห้ามอ่านจากคอมเมนต์ -- ยามรุ่นแรกของผมใช้ /substring\(0, *(\d+)\)/
  // แล้วไปจับเลข 80 ที่อยู่ในคอมเมนต์ของ route (เพดานเก่าที่เลิกใช้แล้ว) แทนเลขจริงที่เป็น 75
  // ⇒ ทดลองขยาย substring จริงเป็น 120 แล้วยามยังเขียว (วัด 2026-12-11) ซึ่งคือยามหลอก
  const code = src.split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
  const hexAll = [...code.matchAll(/randomBytes\((\d+)\)\.toString\('hex'\)/g)];
  const stemAll = [...code.matchAll(/stem\.substring\(0, *(\d+)\)/g)];
  // บังคับว่าต้องเจอตัวเดียว ถ้าวันหน้ามีหลายตัว ยามต้องแดงให้คนมาดู ไม่ใช่เดาเอาตัวแรก
  assert.strictEqual(hexAll.length, 1,
    `หาส่วนสุ่มของชื่อไฟล์ (randomBytes) ใน route ได้ ${hexAll.length} จุด ต้องได้ 1 จุด`);
  assert.strictEqual(stemAll.length, 1,
    `หาเพดานความยาวของส่วนชื่อ (stem.substring) ใน route ได้ ${stemAll.length} จุด ต้องได้ 1 จุด`);
  return { hexLen: Number(hexAll[0][1]) * 2, stemCap: Number(stemAll[0][1]) };
}

function attachmentFilenameRe() {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(extractConstLine(SERVER_SRC, 'ATTACHMENT_FILENAME_RE', SERVER_LABEL), ctx);
  // const ที่รันใน vm ไปอยู่ใน global lexical env ของ realm ไม่ได้โผล่เป็น property ของ context
  // (ต่างจาก function declaration ที่ makePredicate() อ่านได้) ⇒ ต้องอ่านค่าด้วยการรันชื่อเป็นนิพจน์
  return vm.runInContext('ATTACHMENT_FILENAME_RE', ctx);
}

test('เพดานของ ATTACHMENT_FILENAME_RE ต้องครอบชื่อที่ยาวสุดที่ /api/upload สร้างได้เอง', () => {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(extractConstLine(SERVER_SRC, 'UPLOAD_ALLOWED_EXT', SERVER_LABEL), ctx);
  const exts = vm.runInContext('UPLOAD_ALLOWED_EXT', ctx);
  const RE = attachmentFilenameRe();
  const { hexLen, stemCap } = uploadFilenameParts();
  const longestExt = exts.reduce((a, b) => (b.length > a.length ? b : a));
  // Date.now() ยาว 13 หลักในยุคนี้ และ regex ยอม \d{10,15} อยู่แล้ว
  const worst = '9'.repeat(13) + '_' + 'a'.repeat(hexLen) + '_' + 'x'.repeat(stemCap) + '.' + longestExt;
  const tail = worst.slice(worst.indexOf('_') + 1).length;
  assert.ok(RE.test(worst),
    `ชื่อไฟล์ที่ยาวสุดที่ /api/upload สร้างได้ (ส่วนหลังขีดล่างตัวแรกยาว ${tail} ตัว ` +
    `= ${hexLen} + 1 + ${stemCap} + 1 + ${longestExt.length}) ถูกด่านปฏิเสธ ` +
    `⇒ ผู้ใช้จะอัปโหลดผ่านแล้วแนบไม่ผ่าน ต้องขยายเพดานของ ATTACHMENT_FILENAME_RE`);
});

test('ไฟล์ชื่อภาษาไทยและญี่ปุ่นที่ผู้ใช้แนบจริง ผ่านด่านชื่อไฟล์', () => {
  const RE = attachmentFilenameRe();
  const { hexLen, stemCap } = uploadFilenameParts();
  // ทำซ้ำตัวสร้างชื่อไฟล์ของ /api/upload -- app.js ส่งหัว x-filename เป็น encodeURIComponent(ชื่อไฟล์)
  // ซึ่งทำให้อักษรไทยหนึ่งตัวกลายเป็น 9 ตัวอักษร (%E0%B9%83 แล้ว % ถูกล้างเป็น _)
  const generate = (name) => {
    const raw = encodeURIComponent(name).replace(/[^a-zA-Z0-9.\-_]/g, '_');
    const ext = (raw.split('.').pop() || '').toLowerCase();
    const stem = raw.slice(0, raw.length - ext.length - 1);
    return '9'.repeat(13) + '_' + 'a'.repeat(hexLen) + '_' + stem.substring(0, stemCap) + '.' + ext;
  };
  const cases = [
    'ใบรับรองแพทย์.pdf',        // เหตุผลที่ฟีเจอร์นี้มีอยู่ -- เคยถูกปฏิเสธด้วยเพดาน 80
    'ใบรับรองแพทย์ของพนักงาน.pdf',
    '診断書.pdf',
    'IMG_0421.jpg',
    'medical-certificate.pdf',
    'x'.repeat(120) + '.xlsx',    // ยาวเกินจนถูกตัด ก็ยังต้องผ่าน
  ];
  for (const name of cases) {
    const made = generate(name);
    assert.ok(RE.test(made),
      `ไฟล์ชื่อ "${name}" ยังแนบไม่ได้: ชื่อที่ระบบสร้างคือความยาว ${made.length} ตัว ` +
      `ส่วนหลังขีดล่างตัวแรก ${made.slice(made.indexOf('_') + 1).length} ตัว`);
  }
});

test('การขยายเพดานไม่ได้เปิดช่องให้ชื่อไฟล์ที่ออกนอกโฟลเดอร์', () => {
  const RE = attachmentFilenameRe();
  // เหตุที่ความยาวไม่ใช่ด่านความปลอดภัย: ตัวคลาสอักขระปฏิเสธ / \ : และช่องว่างอยู่แล้ว
  const bad = [
    '1796962114738_../../etc/passwd',
    '1796962114738_..\\..\\windows\\system32',
    '1796962114738_a/b.pdf',
    '1796962114738_a b.pdf',
    '1796962114738_' + 'x'.repeat(200) + '.pdf',   // ยาวเกินเพดานใหม่ ต้องยังถูกปฏิเสธ
    'abc_file.pdf',                                 // ไม่ได้ขึ้นต้นด้วย timestamp
    '123_file.pdf',                                 // timestamp สั้นเกิน
  ];
  for (const name of bad) {
    assert.ok(!RE.test(name), `ด่านยอมรับชื่อไฟล์ที่ไม่ควรยอมรับ: ${name}`);
  }
});

console.log(`\n${passed} passed`);
