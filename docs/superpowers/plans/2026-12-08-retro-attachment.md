# แนบไฟล์ย้อนหลังในใบที่อนุมัติแล้ว — แผนลงมือ

> **สำหรับผู้ลงมือ:** ใช้ skill `superpowers:subagent-driven-development` (แนะนำ) หรือ
> `superpowers:executing-plans` เดินทีละ task · ทุกขั้นเป็น checkbox `- [ ]` ให้ติ๊กตามจริง
>
> **สเปคที่เจ้าของอนุมัติแล้ว:** `docs/superpowers/specs/2026-12-08-retro-attachment-design.md`
> อ่านสเปคก่อนเริ่ม task แรก — แผนนี้ไม่ทวนเหตุผลทางธุรกิจซ้ำ

**Goal:** ให้ผู้ยื่นใบคำขอที่อนุมัติแล้ว แนบหรือเปลี่ยนไฟล์แนบของใบนั้นเองได้ โดยสถานะการอนุมัติไม่เปลี่ยน

**Architecture:** route ใหม่ `POST /api/leaves/:id/attachment` ตามแบบ `revoke`/`shorten` ที่มีอยู่
ตรรกะทั้งหมดอยู่ในฟังก์ชันบริสุทธิ์สองตัว (`retroAttachmentError` ตัดสินว่าให้ผ่านไหม ·
`retroAttachmentPatch` สร้างใบฉบับใหม่) เพื่อให้ยามในรีโป **รันของจริงได้** ไม่ใช่จับข้อความ ·
ฝั่งหน้าเว็บมีตัวช่วยกลางตัวเดียวแล้วเสียบ 3 จุดที่เจ้าของใบเห็นใบของตัวเอง

**Tech Stack:** Node.js + Express (`attendance-server/backend/server.js`) · vanilla JS
(`attendance/js/app.js`) · เทสต์เป็นสคริปต์ node เปล่าที่ดึงฟังก์ชันออกมารันใน `vm`
(ดูแบบอย่าง `tests/leave-partial-cancel.test.js`) · ไม่มี framework เทสต์

## Global Constraints

- **ห้ามแก้ไฟล์ใน `Z:\Time_Attendance` ตรงๆ** นั่นคือเว็บจริง · แก้ใน worktree
  `C:\Users\tairo\ta-work` เท่านั้น · สาขา `feat/2026-12-08-retro-attachment`
- **ประเภทที่รับไฟล์แนบมี 4 ประเภทเท่านั้น:** `sick`, `ot`, `driver-ot`, `holiday-work`
- **ผู้ยื่นใบเท่านั้นแนบได้** ไม่ยกเว้นให้ `md` / `accounting` / superadmin
- **ห้ามแตะ** `status` · `approvalRoute` · `approver` · `approvedAt` · `rejectReason` ·
  ทุกฟิลด์วัน/จำนวนวัน/จำนวนเงิน
- **ไม่ส่งอีเมล ไม่ส่ง push ไม่สร้าง notification**
- **ไม่ลบไฟล์เดิมตอนทับ** (เจ้าของเลือกทางเก็บไว้)
- ฟังก์ชันที่มีสำเนาสองฝั่ง (`canAttachToApprovedLeave`) **ต้องมีคอมเมนต์ `DUAL-SYNC` กำกับทั้งคู่**
  และมียามพินว่าสองฝั่งตอบเหมือนกัน — แก้ข้างเดียวแล้วหน้าจอจะโกหกทันที
- **ยามในไฟล์นี้ห้ามประกาศสำเนาคอนสแตนต์ของตัวเอง** ค่าอย่าง `ATTACHABLE_LEAVE_TYPES` และ
  `ATTACHMENT_FILENAME_RE` ต้องดึงบรรทัดจริงจากซอร์สด้วย `extractConstLine()` มารันใน vm ·
  ถ้าเทสต์ป้อนค่าให้เอง ค่าจริงในไฟล์จะไม่เคยถูกรัน ⇒ แก้ค่าในไฟล์ข้างเดียวแล้วเทสต์ยังเขียว
  ซึ่งคือ drift ที่ยามชุดนี้ตั้งใจจะจับพอดี (รีวิว task 1 จับได้ 2026-12-08)
- ข้อความใหม่ทุกตัวต้องมี **TH/EN/JA** พร้อมกัน: `L(en, th)` ใน `app.js` + คีย์ภาษาอังกฤษตัวเดียวกัน
  ใน `attendance/lang/ja.js`
- **ทุก task ที่แก้ `attendance/js/app.js` ต้องบัมพ์เครื่องหมายแคชสองจุดใน task เดียวกัน**
  คือ `const APP_BUILD = N;` (`app.js:73`) และ `js/app.js?v=` (`index.html:2886`) ·
  ยาม `tests/cache-buster-bump.test.js` จะแดงทันทีถ้าไม่บัมพ์ และมันยอมให้ยังไม่ commit ก็เขียวได้
  ⇒ **แก้แล้วบัมพ์เลย ห้ามเลื่อนไปท้ายงาน** (ฉบับแรกของแผนนี้เลื่อนไปไว้ที่ task 5 ซึ่งทำให้
  `npm test` แดงข้ามหลาย task และ task review ของ task อื่นจะอ่านผลเทสต์ไม่ได้ · เจอตอน task 1
  2026-12-08) · ยามตัวนี้มีเพราะแคชเก่าเคยทำให้เสียเวลาไล่บั๊กที่ไม่มีอยู่จริงไปหนึ่งรอบ (2026-07-23)
- `node --check` หลังแก้ `.js` ก่อนเชื่อว่าใช้ได้ (eslint จับ TDZ ไม่ได้ — `server.js:7730`)
  · **ข้อยกเว้นที่วัดแล้ว 2026-12-08:** `node --check attendance-server/backend/server.js`
  **ถูกปลั๊กอินความเป็นส่วนตัวปฏิเสธ** เพราะไฟล์นั้นมีอีเมลของบริษัทฝังอยู่ (ค่า SMTP) มันจึงตีว่า
  เป็นการสั่งโปรแกรมให้อ่านไฟล์ที่ถืออีเมลของเจ้าของ · ใช้ `npm run lint` แทน — eslint พาร์สไฟล์
  ทั้งไฟล์ จึงจับ syntax error ได้เหมือนกัน (ที่มันจับไม่ได้คือ TDZ ซึ่ง `node --check` ก็จับไม่ได้)
  · `node --check attendance/js/app.js` และ `attendance/lang/ja.js` ใช้ได้ปกติ
- คอมเมนต์ทุกกฎที่ฝังในโค้ด: ลงวันที่ `2026-12-08` + บอกว่าเจ้าของตัดสิน + ของเดิมพังตรงไหน
- commit ท้ายทุก task · ลงท้ายข้อความ commit ด้วย
  `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`

---

## File Structure

| ไฟล์ | หน้าที่ | การเปลี่ยนแปลง |
|---|---|---|
| `attendance-server/backend/server.js` | API + ตรรกะฝั่งเซิร์ฟเวอร์ | เพิ่ม const 2 ตัว · ฟังก์ชัน 3 ตัว · route 1 ตัว · เอา regex ชื่อไฟล์ออกมาเป็น const |
| `attendance/js/app.js` | หน้าเว็บทั้งหมด | เพิ่มสำเนา predicate · ตัวช่วยปุ่ม · ฟังก์ชันแนบไฟล์ · เสียบ 3 จุด · handler WS |
| `attendance/lang/ja.js` | พจนานุกรมญี่ปุ่น | เพิ่มคีย์ของข้อความใหม่ |
| `attendance/index.html` | โครงหน้า | บัมพ์ cache-buster ของ `app.js` และ `lang/ja.js` |
| `tests/retro-attachment.test.js` | **สร้างใหม่** — ยามของฟีเจอร์นี้ | ทั้งไฟล์ |

ไฟล์ `server.js` และ `app.js` ใหญ่มากอยู่แล้ว (841 KB / 25,000+ บรรทัด) — **ห้ามรื้อโครงสร้าง
หรือแยกไฟล์ในงานนี้** นั่นเป็นงานคนละก้อนและไม่มีใครขอ · ให้วางของใหม่ติดกับของที่ทำเรื่องเดียวกัน
ตามที่แต่ละ task ระบุบรรทัดไว้

---

## Task 1: predicate ที่สองฝั่งใช้ร่วมกัน + ยามพิน dual-sync

**Files:**
- Modify: `attendance-server/backend/server.js` (วางถัดจาก `isShortenableApprovedLeave()` ที่ 8271–8279)
- Modify: `attendance/js/app.js` (วางถัดจาก `isShortenableApprovedLeave()` ที่ 4544)
- Test: `tests/retro-attachment.test.js` (สร้างใหม่)

**Interfaces:**
- Produces: `ATTACHABLE_LEAVE_TYPES` (Set ของ string, มีทั้งสองไฟล์) ·
  `canAttachToApprovedLeave(leave) -> boolean` (มีทั้งสองไฟล์, ตอบเหมือนกันทุกกรณี)
- Consumes: ไม่มี

- [ ] **Step 1: เขียนยามที่ยังแดง — สร้าง `tests/retro-attachment.test.js`**

```javascript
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
// ดึงบรรทัดประกาศ `const NAME = ...;` จริงจากซอร์ส เพื่อให้เทสต์รันชุดที่ไฟล์นั้นประกาศเอง
// (ไม่ใช่สำเนาที่เทสต์เตรียมให้ ซึ่งทำให้ถ้ามีใครเพิ่ม 'annual' หรือถอด 'driver-ot' ฝั่งเดียว
//  เทสต์ก็ยังเขียวอยู่ -- รีวิว task 1 2026-12-08 จับจุดนี้ได้)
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
    let block = '';
    for (let i = before.length - 1; i >= 0 && before[i].trim().startsWith('//'); i--) {
      block = before[i] + '\n' + block;
    }
    assert.ok(/DUAL-SYNC/.test(block), `${name} ไม่มีคอมเมนต์ DUAL-SYNC เหนือ canAttachToApprovedLeave`);
  }
});

console.log(`\n${passed} passed`);
```

- [ ] **Step 2: รันให้เห็นว่าแดงก่อน**

Run: `node tests/retro-attachment.test.js`
Expected: FAIL ทุกข้อ ด้วยข้อความ `function canAttachToApprovedLeave not found`

- [ ] **Step 3: ใส่ของจริงฝั่งเซิร์ฟเวอร์** — `attendance-server/backend/server.js` วางต่อท้าย
`isShortenableApprovedLeave()` (หลังบรรทัด 8279)

```javascript
// 2026-12-08 (เจ้าของสั่ง): ประเภทที่ "รับไฟล์แนบ" มีเท่านี้ -- วัดจากช่องเลือกไฟล์ที่มีอยู่จริง
// ในหน้าเว็บ ไม่ใช่จากฟิลด์ที่ backend ยอมเก็บ (UNIVERSAL_LEAVE_FIELDS ยอมให้ทุกประเภทมี
// attachment ได้ จึงใช้เป็นเกณฑ์ไม่ได้): leave-medical-file โชว์เฉพาะ sick (app.js:19818) ·
// ot-file ใช้โดย submitOT และ submitDriverOT · holiday-work-file ใช้โดย submitHolidayWork
// ลาพักร้อน/ลากิจ/ต่างจังหวัด/long-distance/personal-car/abroad/time-correction ไม่มีช่องแนบไฟล์
// เลยตั้งแต่ตอนยื่น ⇒ อยู่นอกขอบเขตรอบนี้ (จะให้แนบย้อนหลังต้องเพิ่มช่องให้ฟอร์มมันก่อน)
const ATTACHABLE_LEAVE_TYPES = new Set(['sick', 'ot', 'driver-ot', 'holiday-work']);

// DUAL-SYNC กับสำเนาใน app.js -- ฝั่งหน้าเว็บใช้ตัวนี้ตัดสินว่าจะโชว์ปุ่ม "แนบไฟล์" ไหม และฝั่ง
// เซิร์ฟเวอร์ใช้ตัวเดียวกันเป็นด่าน ⇒ ถ้าสองสำเนาไม่ตรงกัน หน้าจอจะโกหกทันที (ปุ่มขึ้นแล้วกดไม่ได้
// หรือกดได้แต่ปุ่มไม่โชว์) ยาม: tests/retro-attachment.test.js รันสำเนาทั้งสองกับเคสชุดเดียวกัน
//
// 2026-12-08 (เจ้าของสั่ง): เฉพาะใบที่ "อนุมัติแล้ว" -- ใบที่ยัง pending ใช้ทางแก้ใบเดิมได้อยู่แล้ว
// (saveLeaveEdit -> PUT /api/leaves/:id) การเปิดทางที่สองให้ใบเดียวกันคือการมีสองเส้นทางที่เขียน
// ฟิลด์เดียวกันด้วยกฎไม่เหมือนกัน · ใบที่ถูกปฏิเสธ/ถอน/ยกเลิกไม่ใช่ record ที่ต้องเก็บหลักฐาน
function canAttachToApprovedLeave(leave) {
  if (!leave || leave.status !== 'approved') return false;
  return ATTACHABLE_LEAVE_TYPES.has(leave.type);
}
```

- [ ] **Step 4: ใส่สำเนาฝั่งหน้าเว็บ** — `attendance/js/app.js` วางต่อท้าย
`isShortenableApprovedLeave()` (ฟังก์ชันที่เริ่มบรรทัด 4544) โดยวางถัดจาก
`const DAY_BASED_LEAVE_TYPES` ที่ 4506 ได้ถ้าอ่านง่ายกว่า

```javascript
// 2026-12-08 (เจ้าของสั่ง): สำเนาของรายการประเภทที่รับไฟล์แนบ -- ที่มาและเหตุผลเต็มอยู่ใน
// server.js เหนือ const ชื่อเดียวกัน
const ATTACHABLE_LEAVE_TYPES = new Set(['sick', 'ot', 'driver-ot', 'holiday-work']);

// DUAL-SYNC กับสำเนาใน server.js -- ตัวนี้คุมว่าปุ่ม "แนบไฟล์/เปลี่ยนไฟล์" จะโชว์ไหม และฝั่งนั้น
// ใช้ตัวเดียวกันเป็นด่านจริง ⇒ แก้ข้างเดียวแล้วหน้าจอจะโกหก
// ยาม: tests/retro-attachment.test.js
function canAttachToApprovedLeave(leave) {
  if (!leave || leave.status !== 'approved') return false;
  return ATTACHABLE_LEAVE_TYPES.has(leave.type);
}
```

- [ ] **Step 5: ตรวจไวยากรณ์ทั้งสองไฟล์**

Run: `node --check attendance/js/app.js && npm run lint`
Expected: `node --check` เงียบ · lint จบด้วย `0 errors` (มี warning เดิมค้างอยู่ 1 ตัวที่
`no-new-func` บรรทัด 54 ซึ่งไม่ใช่ของงานนี้) · **ห้ามใช้ `node --check` กับ `server.js`** —
ปลั๊กอินความเป็นส่วนตัวปฏิเสธ ดูเหตุผลใน Global Constraints

- [ ] **Step 6: รันยามให้เขียว**

Run: `node tests/retro-attachment.test.js`
Expected: `ok` ทั้ง 5 ข้อ และบรรทัดท้าย `5 passed`

- [ ] **Step 7: commit**

```bash
git add attendance-server/backend/server.js attendance/js/app.js tests/retro-attachment.test.js
git commit -m "feat(attachment): predicate ว่าใบไหนแนบไฟล์ย้อนหลังได้ (dual-sync 2 ไฟล์)"
```

---

## Task 2: ด่านตรวจของ route — `retroAttachmentError()`

**Files:**
- Modify: `attendance-server/backend/server.js` (เพิ่ม const regex + ฟังก์ชัน วางต่อจาก Task 1)
- Modify: `attendance-server/backend/server.js:6926` (เปลี่ยน regex inline ให้ใช้ const ตัวใหม่)
- Test: `tests/retro-attachment.test.js` (เพิ่มชุดที่ 2)

**Interfaces:**
- Consumes: `canAttachToApprovedLeave(leave)` จาก Task 1
- Produces: `ATTACHMENT_FILENAME_RE` (RegExp) ·
  `retroAttachmentError(leave, live, body, env) -> null | { status, code, message }`
  โดย `env = { fileExists: (name) => boolean, uploadOwnerOf: (name) => number|undefined }`

- [ ] **Step 1: เขียนยามที่ยังแดง** — ต่อท้าย `tests/retro-attachment.test.js` ก่อนบรรทัด
`console.log(\`\n${passed} passed\`)`

**ก่อนอื่น ขยาย `extractConstLine()` ที่มีอยู่แล้วจาก task 1 ให้รับคอนสแตนต์รูปอื่นได้ด้วย**
(ของเดิมล็อกไว้แค่ `new Set([...])` ซึ่งใช้กับ `ATTACHMENT_FILENAME_RE` ที่เป็น RegExp ไม่ได้) —
แก้บรรทัด `const re = ...` ในฟังก์ชันนั้นเป็น:

```javascript
  const re = new RegExp(`^const ${name} = .+;$`, 'm');
```

แล้วต่อท้ายไฟล์ ก่อนบรรทัด `console.log(\`\n${passed} passed\`)`:

```javascript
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
  for (const bad of ['', '../../etc/passwd', 'cert.pdf', '123_cert.pdf',
                     '1765200000000_' + 'x'.repeat(81), '1765200000000_ก.pdf']) {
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
test('อ้างไฟล์ที่คนอื่นอัปโหลดไม่ได้ -- ช่องโหว่เดิมที่ server.js:9745 เขียนไว้เอง', () => {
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
```

- [ ] **Step 2: รันให้เห็นว่าแดง**

Run: `node tests/retro-attachment.test.js`
Expected: ชุดที่ 1 เขียว · ชุดที่ 2 แดงด้วย `function retroAttachmentError not found`

- [ ] **Step 3: เอา regex ชื่อไฟล์ออกมาเป็น const** — `attendance-server/backend/server.js`
วาง const ไว้เหนือ `validateLeaveFreeFields()` (ฟังก์ชันที่ครอบบรรทัด 6926)

```javascript
// 2026-12-08: รูปแบบชื่อไฟล์ที่ POST /api/upload สร้างขึ้น (timestamp_ชื่อที่ถูกล้างแล้ว) -- เดิม
// regex ตัวนี้เขียน inline อยู่ใน validateLeaveFreeFields() ที่เดียว ตอนนี้ด่านของ
// POST /api/leaves/:id/attachment ต้องใช้ตัวเดียวกัน ⇒ ยกออกมาเป็น const เพื่อให้มีนิยามเดียว
// (ถ้าปล่อยให้มีสองสำเนา วันที่รูปแบบชื่อไฟล์เปลี่ยน จะมีด่านหนึ่งผ่านและอีกด่านไม่ผ่าน)
const ATTACHMENT_FILENAME_RE = /^\d{10,15}_[A-Za-z0-9.\-_]{1,80}$/;
```

แล้วแก้บรรทัด 6926 จาก

```javascript
      (typeof body.attachment !== 'string' || !/^\d{10,15}_[A-Za-z0-9.\-_]{1,80}$/.test(body.attachment))) {
```

เป็น

```javascript
      (typeof body.attachment !== 'string' || !ATTACHMENT_FILENAME_RE.test(body.attachment))) {
```

- [ ] **Step 4: เขียน `retroAttachmentError()`** — วางต่อท้าย `canAttachToApprovedLeave()` ของ Task 1

```javascript
// ด่านตรวจของ POST /api/leaves/:id/attachment ทั้งหมด แยกออกมาเป็นฟังก์ชันบริสุทธิ์ด้วยเหตุผล
// เดียว: ยามในรีโปต้องรันของจริงได้ (tests/retro-attachment.test.js) -- route ของ express
// ทดสอบด้วยการดึงมารันไม่ได้ และ "จับข้อความในไฟล์" ไม่เคยพิสูจน์ว่าด่านทำงานถูก
//
// env แยก I/O ออกจากการตัดสินใจ: { fileExists(name), uploadOwnerOf(name) }
// คืน null = ผ่าน · คืน { status, code, message } = ปฏิเสธ
//
// 2026-12-08 (เจ้าของสั่ง): **ไม่มีด่านงวดล็อก/ภาษียืนยันแล้วโดยเจตนา** ต่างจาก PUT /api/leaves/:id
// และ /shorten ที่มีทั้ง lockedPeriodInRange() และ accountingConfirmedInRange() -- สองด่านนั้น
// มีไว้กันการแก้ *จำนวนเงิน/จำนวนวัน* ของงวดที่แช่แข็งแล้ว ส่วนไฟล์แนบไม่แตะยอดเงินใดๆ
// ⇒ ห้ามมีใครมาเติมให้ "เหมือน PUT" โดยไม่ถามเจ้าของก่อน
function retroAttachmentError(leave, live, body, env) {
  if (!leave || !live) return { status: 403, code: 'attach-forbidden', message: 'Forbidden' };
  // ปุ่มโชว์แค่บนใบของเจ้าตัว แต่ห้ามเชื่อแค่นั้น (เหตุผลเดียวกับ /shorten ที่ server.js:9475)
  if (leave.userId !== live.id) {
    return { status: 403, code: 'attach-not-owner', message: 'You can only attach a file to your own request' };
  }
  if (!canAttachToApprovedLeave(leave)) {
    return { status: 400, code: 'attach-not-eligible', message: 'This request cannot take an attachment' };
  }
  const name = body && typeof body.attachment === 'string' ? body.attachment : '';
  if (!ATTACHMENT_FILENAME_RE.test(name)) {
    return { status: 400, code: 'attach-bad-filename', message: 'attachment must be a filename returned by /api/upload' };
  }
  if (!env.fileExists(name)) {
    return { status: 400, code: 'attach-missing-file', message: 'That uploaded file no longer exists' };
  }
  // ตัวชี้ขาดว่าใครอัปโหลดไฟล์นี้คือ uploadOwners.json ซึ่งเขียนจาก req.user.sub (JWT ที่ตรวจแล้ว)
  // ไม่ใช่ฟิลด์ attachment ของใบ ซึ่งเป็นค่าที่ client เขียนมา -- ช่องโหว่เดิมที่คอมเมนต์ยาวๆ ที่
  // server.js:9745 อธิบายไว้เองคือพนักงานยื่นใบของตัวเองแล้วใส่ชื่อไฟล์ใบรับรองแพทย์ของเพื่อน
  // ร่วมงานลงไป แล้วผ่านด่านความเป็นเจ้าของได้ ⇒ ทางใหม่นี้ต้องไม่เปิดช่องนั้นขึ้นมาอีก
  // ไฟล์ที่ไม่มีเจ้าของในทะเบียนเลยก็ไม่ผ่าน (ไม่มีข้อยกเว้นให้ไฟล์เก่าเหมือน GET /api/upload
  // เพราะทางนี้รับเฉพาะไฟล์ที่เพิ่งอัปโหลดในขั้นตอนเดียวกัน)
  if (env.uploadOwnerOf(name) !== live.id) {
    return { status: 403, code: 'attach-not-uploader', message: 'You can only attach a file you uploaded yourself' };
  }
  return null;
}
```

- [ ] **Step 5: ตรวจไวยากรณ์**

Run: `npm run lint`
Expected: `0 errors` (warning เดิม 1 ตัวที่บรรทัด 54 ไม่ใช่ของงานนี้) · **ห้ามใช้ `node --check`
กับ `server.js`** ปลั๊กอินความเป็นส่วนตัวปฏิเสธ ดูเหตุผลใน Global Constraints

- [ ] **Step 6: รันยามให้เขียว**

Run: `node tests/retro-attachment.test.js`
Expected: `ok` ทั้ง 12 ข้อ (5 ของ Task 1 + 7 ของ Task 2) · `12 passed`

- [ ] **Step 7: รันยามเดิมทั้งชุด เพราะเพิ่งแตะ regex ที่ของเดิมใช้อยู่**

Run: `npm test`
Expected: จบด้วย `N/N test files passed` (N ต้องเพิ่มขึ้น 1 จาก 79 เป็น 80)

- [ ] **Step 8: commit**

```bash
git add attendance-server/backend/server.js tests/retro-attachment.test.js
git commit -m "feat(attachment): ด่านตรวจ 6 ชั้นของการแนบไฟล์ย้อนหลัง (ฟังก์ชันบริสุทธิ์ + ยามรันจริง)"
```

---

## Task 3: ใบฉบับใหม่ — `retroAttachmentPatch()` และข้อที่เป็นหัวใจ

**Files:**
- Modify: `attendance-server/backend/server.js` (วางต่อท้าย `retroAttachmentError()`)
- Test: `tests/retro-attachment.test.js` (เพิ่มชุดที่ 3)

**Interfaces:**
- Consumes: ไม่มี (ฟังก์ชันบริสุทธิ์ล้วน)
- Produces: `retroAttachmentPatch(leave, body, live, nowIso) -> object` (ใบฉบับใหม่ทั้งใบ)

- [ ] **Step 1: เขียนยามที่ยังแดง** — ต่อท้ายไฟล์เทสต์ ก่อนบรรทัดสรุป

```javascript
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
  assert.deepStrictEqual(out.attachmentHistory[0], {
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
test('ใบเดิมไม่ถูกแก้ในที่ (ไม่ mutate) -- กันบั๊กที่เขียนทับ leaves[] ก่อนด่านอื่นจะได้ตรวจ', () => {
  const X = makePatch();
  const had = { ...FULL, attachment: '1765100000000_old.jpg', attachmentName: 'เก่า.jpg' };
  const snapshot = JSON.stringify(had);
  X.retroAttachmentPatch(had, BODY_OK, OWNER, NOW);
  assert.strictEqual(JSON.stringify(had), snapshot, 'retroAttachmentPatch ต้องไม่แก้ใบที่ส่งเข้ามา');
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
```

- [ ] **Step 2: รันให้เห็นว่าแดง**

Run: `node tests/retro-attachment.test.js`
Expected: ชุด 1–2 เขียว · ชุด 3 แดงด้วย `function retroAttachmentPatch not found`

- [ ] **Step 3: เขียน `retroAttachmentPatch()`** — วางต่อท้าย `retroAttachmentError()`

```javascript
// สร้างใบ "ฉบับใหม่" โดยไม่แก้ใบเดิมในที่ -- คืนออบเจ็กต์ใหม่ให้ route เอาไปวางทับ leaves[idx]
// แยกเป็นฟังก์ชันบริสุทธิ์เพื่อให้ยามพิสูจน์ข้อที่สำคัญที่สุดของงานนี้ได้จริง: **ไม่มีฟิลด์อื่น
// เปลี่ยนเลย** โดยเทียบคีย์ทั้งหมดของใบก่อน-หลัง ไม่ใช่เทียบเฉพาะฟิลด์ที่คนเขียนเทสต์นึกออก
//
// 2026-12-08 (เจ้าของสั่ง "ทับของเดิมได้ เป็นการแก้ไข"): การทับแปลว่าหลักฐานที่ผู้อนุมัติเคยเห็น
// เปลี่ยนได้ ⇒ ต้องมีร่องรอย ไม่ใช่เปลี่ยนแบบไม่มีใครรู้ · attachmentHistory ต่อท้ายทุกครั้งที่ทับ
// และ **ไฟล์เดิมไม่ถูกลบ** (เจ้าของเลือกทางเก็บไว้) ⇒ ไฟล์นั้นจะไม่มีใบไหนชี้ถึงอีก และตัวกวาด
// "Clear Old Attachments" (เดินจาก l.attachment เท่านั้น) จะมองไม่เห็นมันตลอดไป -- จดเป็นงาน
// ตามเก็บไว้ใน STATUS.md แล้ว ห้ามแก้ด้วยการลบเงียบๆ นอกกลไกที่ MD อนุมัติ
//
// ฟิลด์ร่องรอยสามตัว (attachmentUpdatedAt / attachmentUpdatedBy / attachmentHistory) เป็นของที่
// **เซิร์ฟเวอร์เขียนเองเท่านั้น** ห้ามอยู่ใน UNIVERSAL_LEAVE_FIELDS หรือ TYPE_SCOPED_LEAVE_FIELDS
// ไม่งั้น client ปลอมประวัติได้ (ยาม: tests/retro-attachment.test.js ชุดที่ 4)
function retroAttachmentPatch(leave, body, live, nowIso) {
  const name = String(body.attachment);
  const next = {
    ...leave,
    attachment: name,
    attachmentName: String(body.attachmentName || name).slice(0, 150),
    attachmentUpdatedAt: nowIso,
    attachmentUpdatedBy: live.name,
  };
  if (leave.attachment) {
    const prior = Array.isArray(leave.attachmentHistory) ? leave.attachmentHistory : [];
    next.attachmentHistory = [...prior, {
      attachment: leave.attachment,
      attachmentName: leave.attachmentName || leave.attachment,
      replacedAt: nowIso,
      replacedBy: live.name,
    }];
  }
  return next;
}
```

- [ ] **Step 4: ตรวจไวยากรณ์แล้วรันยาม**

Run: `npm run lint && node tests/retro-attachment.test.js`
Expected: lint `0 errors` แล้วยาม `18 passed` · **ห้ามใช้ `node --check` กับ `server.js`**

- [ ] **Step 5: commit**

```bash
git add attendance-server/backend/server.js tests/retro-attachment.test.js
git commit -m "feat(attachment): สร้างใบฉบับใหม่พร้อมประวัติการเปลี่ยนไฟล์ และยามว่าฟิลด์อื่นไม่ขยับ"
```

---

## Task 4: route จริง + ยามว่า route ใช้สองฟังก์ชันนั้นและไม่แตะสถานะ

**Files:**
- Modify: `attendance-server/backend/server.js` — วาง route **ต่อท้าย `GET /api/upload/:filename`
  และเหนือคอมเมนต์ `// ===== ATTACHMENT CLEANUP`** (ราวบรรทัด 9772)
- Test: `tests/retro-attachment.test.js` (เพิ่มชุดที่ 4)

**ทำไมวางตรงนั้น ไม่ใช่ต่อท้าย `/shorten`:** ตรวจแล้ว 2026-12-08 ว่า `UPLOADS_DIR` ประกาศที่
บรรทัด 9646 ซึ่งอยู่ **ใต้** route `/shorten` (9463) · ตัวแปรที่ประกาศใต้จุดลงทะเบียน route
ใช้ได้อยู่แล้วเพราะตัว handler รันตอนมีรีเควสต์ ไม่ใช่ตอนโหลดไฟล์ — แต่ไฟล์นี้มีรอยจาก TDZ
มาแล้ว 4 แห่ง (`server.js:2938`, `7340`, `7351`, `7730`) การวางโค้ดที่ใช้ `UPLOADS_DIR`
ไว้ใต้จุดประกาศของมันจึงเป็นการไม่สร้างคำถามนั้นขึ้นมาตั้งแต่ต้น · และของเรื่องไฟล์แนบทั้งหมด
(`/api/upload`, `GET /api/upload/:filename`, ตัวกวาด) อยู่ย่านนั้นด้วยกันอยู่แล้ว
· `path` (บรรทัด 64) และ `fs` (65) อยู่ต้นไฟล์ ไม่มีปัญหาลำดับ

**Interfaces:**
- Consumes: `retroAttachmentError()`, `retroAttachmentPatch()`, `withLeavesLock`, `parseBody`,
  `readLeaves`, `saveLeaves`, `readUsers`, `readJSON`, `UPLOADS_DIR`, `broadcast`
- Produces: `POST /api/leaves/:id/attachment` → `{ success: true, leave }` เมื่อสำเร็จ

- [ ] **Step 1: เขียนยามที่ยังแดง** — ต่อท้ายไฟล์เทสต์

```javascript
// ---------- ชุดที่ 4: route ต้องเดินผ่านสองฟังก์ชันนั้น และต้องไม่มีทางแตะสถานะ ----------
// ชุดนี้จับข้อความโดยเจตนา เพราะ route ของ express ดึงมารันใน vm ไม่ได้ -- แต่จับในสิ่งที่
// "ถ้าเขียนผิดจะพังจริง" ไม่ใช่จับว่ามีคำนั้นอยู่ในไฟล์
function routeSource() {
  const start = SERVER_SRC.indexOf("app.post('/api/leaves/:id/attachment'");
  assert.notStrictEqual(start, -1, "ไม่พบ route POST /api/leaves/:id/attachment");
  // อ่านถึง route ตัวถัดไป หรือ 8000 อักขระ แล้วแต่อะไรมาก่อน
  const nextRoute = SERVER_SRC.indexOf('\napp.', start + 10);
  return SERVER_SRC.slice(start, nextRoute === -1 ? start + 8000 : nextRoute);
}

console.log('\nroute');
test('route มีอยู่ ครอบด้วย withLeavesLock และ fail-closed เมื่ออ่าน leaves.json ไม่ได้', () => {
  const src = routeSource();
  assert.ok(/withLeavesLock\(/.test(src), 'ต้องครอบด้วย withLeavesLock');
  assert.ok(/leaves === null/.test(src) && /503/.test(src), 'ต้อง fail-closed 503');
});
test('route เรียกด่านตรวจและตัวสร้างใบฉบับใหม่ ไม่ตัดสินใจเองซ้ำ', () => {
  const src = routeSource();
  assert.ok(/retroAttachmentError\(/.test(src), 'ต้องเรียก retroAttachmentError');
  assert.ok(/retroAttachmentPatch\(/.test(src), 'ต้องเรียก retroAttachmentPatch');
});
test('route ไม่มีการเขียนทับสถานะหรือฟิลด์การอนุมัติเลย', () => {
  const src = routeSource();
  for (const forbidden of [/\bstatus\s*:/, /\bapprover\s*:/, /\bapprovedAt\s*:/,
                           /\bapprovalRoute\s*:/, /\.status\s*=/]) {
    assert.ok(!forbidden.test(src),
      `route ไม่ควรมี ${forbidden} -- การแนบไฟล์ต้องไม่เปลี่ยนสถานะใบ`);
  }
});
test('route ไม่ส่งอีเมลและไม่ส่ง push ตามที่เจ้าของสั่ง', () => {
  const src = routeSource();
  assert.ok(!/sendMail|sendPush|notifyApprov/i.test(src), 'ต้องไม่แจ้งเตือนใคร');
});
// ข้อนี้ตรวจ **เฉพาะฝั่ง server** โดยเจตนา · handler ฝั่ง app.js เป็นงานของ Task 6 และยามที่
// พินว่าชื่อ type ตรงกันสองฝั่งอยู่ในชุดที่ 6 -- ถ้าเอามารวมไว้ที่นี่ เทสต์จะแดงค้างตั้งแต่
// จบ Task 4 ถึงจบ Task 6 ซึ่งทำให้ reviewer ของ Task 5 อ่านผลเทสต์ไม่ได้ว่าอะไรพังจริง
test('route ยิง WebSocket บอกแท็บอื่น', () => {
  assert.ok(/LEAVE_ATTACHMENT_UPDATED/.test(routeSource()), 'route ต้อง broadcast');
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
```

- [ ] **Step 2: รันให้เห็นว่าแดง**

Run: `node tests/retro-attachment.test.js`
Expected: ชุด 4 แดงด้วย `ไม่พบ route POST /api/leaves/:id/attachment`

- [ ] **Step 3: เขียน route** — วางต่อท้าย `GET /api/upload/:filename` เหนือคอมเมนต์
`// ===== ATTACHMENT CLEANUP ("Clear Old Attachments" feature) =====` (ราวบรรทัด 9772)

```javascript
// 2026-12-08 (เจ้าของสั่ง): "การลาป่วยที่ยื่นไปแล้วและได้รับการอนุมัติแล้ว อยากให้สามารถไปแนบไฟล์
// ใบรับรองแพทย์ย้อนหลังได้ ในกรณีที่ไม่ได้แนบไว้ เพื่อให้เป็น reccord ไว้ดูย้อนหลังได้" และตอบ
// เกณฑ์เพิ่มว่า "ใช้กับทุกประเภทที่รับไฟล์แนบ ไม่ต้องแจ้งใคร คนที่แนบได้คือเจ้าของคำขอที่เป็นผู้ยื่น"
// กับ "ทับของเดิมได้ เป็นการแก้ไข"
//
// ทำไมเป็น route ของตัวเองแทนที่จะเพิ่มรูปแบบที่สามให้ PUT /api/leaves/:id: ฝั่งเจ้าของใบของ PUT
// มีด่าน "Only pending requests can be edited" (server.js:7712) **และ** รีเซ็ต status/approvalRoute/
// approver/approvedAt กลับไปรออนุมัติใหม่โดยเจตนา (เหตุผลที่ server.js:7958) ⇒ การทำให้แนบไฟล์
// ผ่านทางนั้นได้ ต้องข้ามสองจุดพร้อมกัน และเขียนพลาดนิดเดียวแปลว่าใบที่อนุมัติแล้วเด้งกลับเป็น
// pending ซึ่งผู้ใช้เห็นทันที · route นี้เดินตามแบบ /revoke (9166) และ /shorten (9463)
// ตรรกะทั้งหมดอยู่ใน retroAttachmentError() และ retroAttachmentPatch() เพื่อให้ยามรันของจริงได้
app.post('/api/leaves/:id/attachment', withLeavesLock((req, res) => {
  try {
    const id = parseInt(req.params.id);
    const body = parseBody(req) || {};
    const leaves = readLeaves();
    if (leaves === null) return res.status(503).json({ success:false, message:'Service temporarily unavailable' });
    const idx = leaves.findIndex(l => l.id === id);
    if (idx < 0) return res.status(404).json({ success:false, message:'Not found' });
    const leave = leaves[idx];
    const users = readUsers() || [];
    const live = users.find(u => u.id === req.user.sub);
    if (!live) return res.status(403).json({ success:false, message:'Forbidden' });

    const owners = readJSON('uploadOwners.json', {});
    if (owners === null) return res.status(503).json({ success:false, message:'Service temporarily unavailable' });
    const env = {
      // path.basename() ตัดส่วนที่เป็นไดเรกทอรีทิ้ง -- ด่านรูปแบบชื่อไฟล์ปฏิเสธ `/` และ `..`
      // ไปแล้วชั้นหนึ่ง นี่เป็นชั้นที่สองแบบเดียวกับ GET /api/upload/:filename
      fileExists: (name) => fs.existsSync(path.join(UPLOADS_DIR, path.basename(name))),
      uploadOwnerOf: (name) => owners[path.basename(name)],
    };
    const err = retroAttachmentError(leave, live, body, env);
    if (err) return res.status(err.status).json({ success:false, code:err.code, message:err.message });

    leaves[idx] = retroAttachmentPatch(leave, body, live, new Date().toISOString());
    saveLeaves(leaves);
    // บอกแท็บอื่นที่เปิดค้างอยู่ · handler ฝั่ง app.js เป็นงานของ Task 6 และยามชุดที่ 6 พินว่า
    // ชื่อ type ตรงกันสองฝั่ง -- การยิงข้อความที่ไม่มีใครรับคือกับดักที่คอมเมนต์เหนือ
    // LEAVES_ATTACHMENTS_CLEARED (ค้นชื่อนั้นในไฟล์นี้) เขียนเตือนไว้เอง
    broadcast({ type: 'LEAVE_ATTACHMENT_UPDATED', id, userId: leaves[idx].userId });
    res.json({ success:true, leave: leaves[idx] });
  } catch (e) {
    console.error('[ATTACH] retro attachment failed', e && e.message);
    res.status(500).json({ success:false, message:'Server error' });
  }
}));
```

- [ ] **Step 4: ยืนยันว่า route ถูกวางใต้จุดประกาศ `UPLOADS_DIR`**

Run: `grep -n "const UPLOADS_DIR\|api/leaves/:id/attachment" attendance-server/backend/server.js`
Expected: บรรทัดของ `UPLOADS_DIR` ต้องมีเลข **น้อยกว่า** บรรทัดของ route · ถ้ากลับกัน
ให้ย้าย route ลงล่าง **ห้ามย้าย `const` ขึ้น** — การย้าย const คือกับดัก TDZ ที่ไฟล์นี้เจ็บมาแล้ว 4 ครั้ง

- [ ] **Step 5: ตรวจไวยากรณ์แล้วรันยาม**

Run: `npm run lint && node tests/retro-attachment.test.js`
Expected: lint `0 errors` · ชุด 1–4 เขียว ยกเว้นข้อ "ฝั่งหน้าเว็บมี handler จริง" ที่ยังแดง
(จะเขียวใน Task 6) · ให้ปล่อยแดงไว้ข้อเดียวนี้และเดินต่อ

- [ ] **Step 6: commit**

```bash
git add attendance-server/backend/server.js tests/retro-attachment.test.js
git commit -m "feat(attachment): route POST /api/leaves/:id/attachment แนบไฟล์ย้อนหลังโดยสถานะใบไม่เปลี่ยน"
```

---

## Task 5: ปุ่มและการแนบไฟล์ฝั่งหน้าเว็บ

**Files:**
- Modify: `attendance/js/app.js` — เพิ่ม `retroAttachButtonHtml()` + `attachToApprovedLeave()`
  (วางต่อท้าย `shortenLeaveButtonHtml()` ที่ 23438–23443) · เสียบ 3 จุด:
  `renderLeaveHistory()` แถว action (ราว 23075) · `renderMyRequests()` (ราว 25026) ·
  `showLeaveDetail()` (23130–23136)
- Modify: `attendance/lang/ja.js` — เพิ่มคีย์ของข้อความใหม่
- Modify: `attendance/index.html` — บัมพ์ cache-buster สองตัว (2882 และ 2886)
- Test: `tests/retro-attachment.test.js` (เพิ่มชุดที่ 5)

**Interfaces:**
- Consumes: `canAttachToApprovedLeave(l)` (Task 1) · `POST /api/leaves/:id/attachment` (Task 4)
- Produces: `retroAttachButtonHtml(l) -> string` · `attachToApprovedLeave(id)` (เรียกจาก onclick)

- [ ] **Step 1: เขียนยามที่ยังแดง** — ต่อท้ายไฟล์เทสต์

```javascript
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
test('ตอนทับไฟล์เดิมต้องถามยืนยันก่อน', () => {
  const fn = extractFunction(APP_SRC, 'attachToApprovedLeave');
  assert.ok(/confirm/i.test(fn), 'ต้องถามยืนยันก่อนทับไฟล์เดิม');
});
test('ขั้นตอนแนบไฟล์ใช้ /api/upload เดิมแล้วจึงเรียก route ใหม่ และจำกัดขนาด 10MB', () => {
  const fn = extractFunction(APP_SRC, 'attachToApprovedLeave');
  assert.ok(/\/api\/upload/.test(fn), 'ต้องอัปโหลดผ่าน /api/upload ตัวเดิม');
  assert.ok(/\/attachment/.test(fn), 'ต้องเรียก route ใหม่');
  assert.ok(/10 \* 1024 \* 1024/.test(fn), 'ต้องจำกัดขนาดเหมือน uploadOTAttachment');
  assert.ok(/apiFetch\(/.test(fn), 'ต้องยิงผ่าน apiFetch -- ด่านเขียนของระบบอยู่ในนั้น');
});
// รายการนี้ต้องครบทุกข้อความใหม่ที่ส่งผ่าน L() ในงานนี้ · 'No file attached' ขาดไปในฉบับแรก
// ของแผน ซึ่งเป็นรอยเดิมของโปรเจกต์: ข้อความขึ้นไทย/อังกฤษแต่ญี่ปุ่นได้อังกฤษกลับมา
test('ข้อความใหม่ทุกตัวมีคีย์ภาษาญี่ปุ่นครบ', () => {
  const JA_SRC = fs.readFileSync(path.join(ROOT, 'attendance/lang/ja.js'), 'utf8');
  for (const key of ['📎 Attach file', '📎 Change file', 'No file attached',
                     'Replace the existing file? The old file stays in the record history.',
                     'File attached', 'File must not exceed 10MB']) {
    assert.ok(JA_SRC.includes(JSON.stringify(key)) || JA_SRC.includes(`"${key}"`),
      `ja.js ขาดคีย์: ${key}`);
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
```

- [ ] **Step 2: รันให้เห็นว่าแดง**

Run: `node tests/retro-attachment.test.js`
Expected: ชุด 5 แดงด้วย `function retroAttachButtonHtml not found`

- [ ] **Step 3: เขียนตัวช่วยปุ่ม** — `attendance/js/app.js` วางต่อท้าย `shortenLeaveButtonHtml()`
(หลังบรรทัด 23443)

```javascript
// 2026-12-08 (เจ้าของสั่ง): ปุ่มแนบ/เปลี่ยนไฟล์แนบของใบที่อนุมัติแล้ว -- โชว์เฉพาะบนใบของเจ้าตัว
// เงื่อนไขต้องสะท้อน retroAttachmentError() ฝั่งเซิร์ฟเวอร์ตัวต่อตัว โดยใช้ predicate ร่วม
// canAttachToApprovedLeave() ไม่เขียนเงื่อนไขซ้ำ -- ถ้าสองฝั่งหลุดกัน หน้าจอจะโกหกทันที
// (ปุ่มขึ้นแล้วกดไม่ได้ หรือกดได้แต่ปุ่มไม่ขึ้น) ยาม: tests/retro-attachment.test.js
function retroAttachButtonHtml(l) {
  if (!canAttachToApprovedLeave(l)) return '';
  if (!currentUser || l.userId !== currentUser.id) return '';
  const label = l.attachment
    ? L('📎 Change file', '📎 เปลี่ยนไฟล์')
    : L('📎 Attach file', '📎 แนบไฟล์');
  return `<button class="btn btn-outline btn-sm" onclick="attachToApprovedLeave(${l.id})">${label}</button>`;
}

// ใช้ input ซ่อนตัวเดียวสร้างครั้งเดียว -- สร้างใหม่ทุกครั้งที่กดจะทิ้ง element ค้างใน DOM
let _retroAttachInput = null;
let _retroAttachLeaveId = null;

// 2026-12-08: ขั้นตอนคือ เลือกไฟล์ -> อัปโหลดผ่าน /api/upload ตัวเดิม -> เรียก route ใหม่
// ไม่สร้างทางอัปโหลดใหม่ เพราะ /api/upload เป็นที่เดียวที่บันทึกว่าใครอัปโหลดไฟล์นี้ลง
// uploadOwners.json จาก JWT ที่ตรวจแล้ว ซึ่งเป็นสิ่งที่ด่านฝั่งเซิร์ฟเวอร์ใช้ตรวจ
async function attachToApprovedLeave(id) {
  const l = DATA_LEAVES.find(x => x.id === id);
  if (!l || !canAttachToApprovedLeave(l)) return;
  if (!currentUser || l.userId !== currentUser.id) return;
  // เจ้าของบอกว่าการทับคือ "การแก้ไข" ⇒ ผู้ใช้ต้องรู้ว่ากำลังทับ ไม่ใช่กำลังเติม
  if (l.attachment && !confirm(L('Replace the existing file? The old file stays in the record history.',
      'แทนที่ไฟล์เดิมหรือไม่? ไฟล์เดิมจะยังถูกเก็บไว้ในประวัติของรายการนี้'))) {
    return;
  }
  _retroAttachLeaveId = id;
  if (!_retroAttachInput) {
    _retroAttachInput = document.createElement('input');
    _retroAttachInput.type = 'file';
    _retroAttachInput.accept = '.jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx';
    _retroAttachInput.style.display = 'none';
    _retroAttachInput.addEventListener('change', onRetroAttachFilePicked);
    document.body.appendChild(_retroAttachInput);
  }
  _retroAttachInput.value = '';
  _retroAttachInput.click();
}

async function onRetroAttachFilePicked() {
  const file = _retroAttachInput.files[0];
  const id = _retroAttachLeaveId;
  if (!file || !id) return;
  try {
    if (file.size > 10 * 1024 * 1024) {
      throw new Error(L('File must not exceed 10MB', 'ไฟล์ต้องไม่เกิน 10MB'));
    }
    const up = await apiFetch('/api/upload', {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream',
                 'x-filename': encodeURIComponent(file.name) },
      body: file,
    });
    const upData = await up.json();
    if (!upData.success) throw new Error(upData.message || 'upload failed');
    const res = await apiFetch(`/api/leaves/${id}/attachment`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attachment: upData.filename, attachmentName: file.name }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'attach failed');
    const i = DATA_LEAVES.findIndex(x => x.id === id);
    if (i >= 0) DATA_LEAVES[i] = data.leave;
    showToast(L('File attached', 'แนบไฟล์แล้ว'), 'success');
    if (currentPage === 'leave') renderLeaveHistory();
    if (currentPage === 'my-requests') renderMyRequests();
    if (currentLeaveDetailId === id) showLeaveDetail(id);
  } catch (e) {
    showToast(e.message, 'error');
  } finally {
    _retroAttachLeaveId = null;
  }
}
```

**ตรวจแล้ว 2026-12-08:** `showToast(msg, type = 'info')` มีจริงที่ `app.js:24220` และเป็นกลไก
แจ้งเตือนตัวเดียวของไฟล์นี้ ⇒ โค้ดข้างบนใช้ได้ตามที่เขียน ห้ามสร้างกลไกแจ้งเตือนใหม่

- [ ] **Step 4: เสียบจุดที่ 1 — ตารางประวัติการลา** `renderLeaveHistory()` ในแถว action ของใบที่
ไม่ใช่ pending (ราวบรรทัด 23075) เพิ่มต่อท้าย `${shortenLeaveButtonHtml(l)}`

```javascript
           ${shortenLeaveButtonHtml(l)}
           ${retroAttachButtonHtml(l)}
```

- [ ] **Step 5: เสียบจุดที่ 2 — การ์ด My Requests** `renderMyRequests()` แก้บรรทัดที่ 25026 จาก

```javascript
              ${l.attachment ? `<div style="font-size:13px;margin-top:4px">📎 ${buildAttachmentLinkHtml(l)}</div>` : ''}
```

เป็น

```javascript
              ${l.attachment ? `<div style="font-size:13px;margin-top:4px">📎 ${buildAttachmentLinkHtml(l)}</div>` : ''}
              ${retroAttachButtonHtml(l) ? `<div style="margin-top:6px">${retroAttachButtonHtml(l)}</div>` : ''}
```

- [ ] **Step 6: เสียบจุดที่ 3 — modal รายละเอียด** `showLeaveDetail()` แก้บล็อกที่ 23130–23136 จาก

```javascript
  const attachRow = document.getElementById('leave-detail-attachment-row');
  if (l.attachment) {
    document.getElementById('leave-detail-attachment').innerHTML = buildAttachmentLinkHtml(l);
    attachRow.style.display = 'grid';
  } else {
    attachRow.style.display = 'none';
  }
```

เป็น

```javascript
  // 2026-12-08: แถวนี้เคยซ่อนตัวเองเมื่อใบไม่มีไฟล์แนบ ⇒ ใบที่ "ยังไม่ได้แนบ" ซึ่งเป็นกรณีที่
  // เจ้าของสั่งให้แก้ จะไม่มีที่ให้กดแนบเลย · ตอนนี้โชว์เมื่อมีไฟล์ หรือเมื่อเจ้าตัวแนบย้อนหลังได้
  const attachRow = document.getElementById('leave-detail-attachment-row');
  const attachBtn = retroAttachButtonHtml(l);
  if (l.attachment || attachBtn) {
    const linkHtml = l.attachment ? buildAttachmentLinkHtml(l) : `<span style="color:#94a3b8">${L('No file attached', 'ยังไม่มีไฟล์แนบ')}</span>`;
    document.getElementById('leave-detail-attachment').innerHTML =
      attachBtn ? `${linkHtml} ${attachBtn}` : linkHtml;
    attachRow.style.display = 'grid';
  } else {
    attachRow.style.display = 'none';
  }
```

- [ ] **Step 7: เพิ่มคีย์ญี่ปุ่น** — `attendance/lang/ja.js` เพิ่มในออบเจ็กต์ `window.LANG_JA`
(วางใกล้คีย์ `"Open attachment"` ที่บรรทัด 610 เพื่อให้ของเรื่องเดียวกันอยู่ด้วยกัน)

```javascript
  // 2026-12-08 แนบไฟล์ย้อนหลังในใบที่อนุมัติแล้ว
  "📎 Attach file": "📎 ファイルを添付",
  "📎 Change file": "📎 ファイルを変更",
  "No file attached": "添付ファイルなし",
  "Replace the existing file? The old file stays in the record history.": "既存のファイルを置き換えますか？古いファイルは記録の履歴に残ります。",
  "File attached": "ファイルを添付しました",
  "File must not exceed 10MB": "ファイルは10MBを超えてはいけません",
```

**หมายเหตุ:** ถ้า `"File must not exceed 10MB"` มีคีย์อยู่แล้ว **ห้ามใส่ซ้ำ** ตรวจก่อนด้วย
`grep -n "must not exceed 10MB" attendance/lang/ja.js`

- [ ] **Step 8: บัมพ์เครื่องหมายแคชของ task นี้**

task นี้แก้ทั้ง `app.js` และ `lang/ja.js` ⇒ ต้องขยับเครื่องหมายของทั้งสองไฟล์
- `attendance/index.html` บรรทัด ~2882: `lang/ja.js?v=...` → `lang/ja.js?v=20261208a`
- `const APP_BUILD = N;` ใน `attendance/js/app.js:73` → บวกหนึ่งจากค่าที่เห็น
- `attendance/index.html` บรรทัด ~2886: `js/app.js?v=...` → ขยับตัวอักษรท้าย (เช่น
  `20261208a` → `20261208b`) ให้ต่างจากค่าเดิมที่เห็น

**หมายเหตุ 2026-12-08:** task 1 บัมพ์ `APP_BUILD` เป็น 192 และ `js/app.js?v=20261208a` ไปแล้ว
⇒ task นี้ต้องขยับ**ต่อจากค่านั้น** ไม่ใช่ตั้งค่าเดิมซ้ำ · ยืนยันด้วย
`node tests/cache-buster-bump.test.js` ต้องได้ `12 passed, 0 failed`

- [ ] **Step 9: ตรวจไวยากรณ์และ lint**

Run: `node --check attendance/js/app.js && node --check attendance/lang/ja.js && npm run lint`
Expected: เงียบ แล้ว lint ผ่าน

- [ ] **Step 10: รันยาม**

Run: `node tests/retro-attachment.test.js`
Expected: ชุด 1–5 เขียวทั้งหมด ยกเว้นข้อ handler WS ที่ยังแดง (เขียวใน Task 6)

- [ ] **Step 11: commit**

```bash
git add attendance/js/app.js attendance/lang/ja.js attendance/index.html tests/retro-attachment.test.js
git commit -m "feat(attachment): ปุ่มแนบ/เปลี่ยนไฟล์แนบของใบที่อนุมัติแล้ว 3 จุด + ข้อความ 3 ภาษา"
```

---

## Task 6: handler WebSocket ให้แท็บอื่นเห็นทันที

**Files:**
- Modify: `attendance/js/app.js` — เพิ่ม handler ต่อท้ายบล็อก `LEAVES_ATTACHMENTS_CLEARED`
  (วัดหลัง Task 5 คือบรรทัด 26048–26055 — เลขขยับได้เรื่อยๆ
  ให้ค้นคำว่า `LEAVES_ATTACHMENTS_CLEARED` เอา อย่าเชื่อเลขบรรทัด)

**Interfaces:**
- Consumes: `broadcast({ type: 'LEAVE_ATTACHMENT_UPDATED', id, userId })` จาก Task 4 — **ข้อความนี้ไม่พาใบมาด้วย**
- Produces: ไม่มี

- [ ] **Step 1: เขียนยามที่ยังแดง** — ต่อท้ายไฟล์เทสต์

```javascript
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
  const block = APP_SRC.slice(i, i + 900);
  // ข้อความนี้ไม่พาใบมา (กฎความเป็นส่วนตัวของเจ้าของ 2026-08-13) ⇒ handler ต้องไปดึงของจริง
  assert.ok(/loadLeavesFromBackend\(\)/.test(block),
    'ต้องดึงใบจาก GET /api/leaves ที่ผ่าน auth แล้ว ไม่ใช่อ่านจาก data.leave');
  assert.ok(!/data\.leave/.test(block),
    'ห้ามอ่าน data.leave -- ข้อความนี้ไม่มีใบ และถ้ามีก็แปลว่าฝั่ง server รั่วข้อมูลแล้ว');
  // ต้องกรองว่าใครมีสิทธิ์เห็นใบเต็มใบ ไม่ใช่ให้ทุกคนยิง GET /api/leaves ทุกครั้งที่มีใครแนบไฟล์
  assert.ok(/data\.userId === currentUser\.id/.test(block) && /isMdAccountingView\(\)/.test(block),
    'ต้องดึงเฉพาะเจ้าของใบและคนที่เห็นทุกใบเต็มใบ');
  for (const fn of ['renderLeaveHistory', 'renderMyRequests', 'renderApprovals', 'showLeaveDetail']) {
    assert.ok(block.includes(`${fn}(`), `handler ยังไม่วาดซ้ำ ${fn}`);
  }
});
```

- [ ] **Step 2: รันให้เห็นว่าแดง**

Run: `node tests/retro-attachment.test.js`
Expected: ชุด 6 แดงที่ข้อ `app.js ยังไม่มี handler ของ LEAVE_ATTACHMENT_UPDATED`
(ข้อฝั่ง server ต้องเขียวอยู่แล้วเพราะ Task 4 ใส่ `broadcast` ไปแล้ว — ถ้าข้อนั้นแดงด้วย
แปลว่า Task 4 ไม่ครบ ให้หยุดและรายงาน ไม่ใช่ไปแก้ `server.js` เอง)

- [ ] **Step 3: เขียน handler** — วางต่อท้ายบล็อก `LEAVES_ATTACHMENTS_CLEARED` (หลังบรรทัด 25941)

```javascript
      // 2026-12-08: เจ้าของใบแนบไฟล์ย้อนหลังจากแท็บหนึ่ง แท็บอื่นที่เปิดหน้าเดิมค้างอยู่ต้องเห็น
      // ด้วย ไม่ใช่รอรีโหลด -- บทเรียนเดียวกับที่คอมเมนต์เหนือ LEAVES_ATTACHMENTS_CLEARED
      // เขียนไว้เองว่า backend ยิงข้อความที่ไม่มี handler ฝั่งนี้เลยมาก่อน
      //
      // ข้อความนี้ **ไม่พาใบมาด้วย** มีแค่ id กับ userId เพราะ broadcast() ฝั่งเซิร์ฟเวอร์ส่งก้อน
      // เดียวกันให้ทุก client ไม่ย่อตามสิทธิ์ ⇒ ใส่ใบลงไปคือยิง reason/note/ชื่อไฟล์แนบของเพื่อน
      // ร่วมงานให้ทุกคน ซึ่งกฎของเจ้าของ 2026-08-13 (คอมเมนต์เหนือ PUBLIC_LEAVE_FIELDS) ห้ามไว้
      // ⇒ คนที่มีสิทธิ์เห็นไปดึงของจริงจาก GET /api/leaves ที่ผ่าน auth แล้วเอง · วิธีเดียวกับ
      // สาขา isWithdrawnLeaveStatus ใน handler LEAVE_UPDATED ข้างบนที่ทำอย่างนี้ด้วยเหตุผลเดียวกัน
      //
      // ใครต้องดึง: เจ้าของใบ (เห็นใบตัวเองเต็มใบ) และ md/accounting/manager (เห็นทุกใบเต็มใบ)
      // ส่วนพนักงานคนอื่นไม่ต้องทำอะไรเลย เพราะฉบับที่เขาถืออยู่ไม่มีฟิลด์ไฟล์แนบตั้งแต่ต้น
      if (data.type === 'LEAVE_ATTACHMENT_UPDATED') {
        const seesFullRecord = !!currentUser &&
          (data.userId === currentUser.id || isMdAccountingView() || actingRoles().includes('manager'));
        if (seesFullRecord) {
          loadLeavesFromBackend().then(() => {
            if (currentPage === 'leave') renderLeaveHistory();
            if (currentPage === 'my-requests') renderMyRequests();
            if (currentPage === 'approval') renderApprovals();
            if (currentLeaveDetailId === data.id) showLeaveDetail(data.id);
          });
        }
      }
```

**ตรวจแล้ว 2026-12-08 ว่าสามตัวนี้มีจริงใน `app.js`:** `isMdAccountingView()` · `actingRoles()` ·
`loadLeavesFromBackend()` — ทั้งสามถูกใช้ใน handler `LEAVE_UPDATED` ที่อยู่เหนือจุดนี้อยู่แล้ว
(ค้นคำว่า `seesAllLeaves` ในไฟล์) ⇒ ใช้ชุดเดียวกัน ไม่ต้องเขียนเกณฑ์สิทธิ์ขึ้นใหม่

- [ ] **Step 4: บัมพ์เครื่องหมายแคช (task นี้แก้ `app.js`)**

ขยับ `const APP_BUILD = N;` (`app.js:73`) บวกหนึ่ง และขยับ `js/app.js?v=` (`index.html:2886`)
ให้ต่างจากค่าเดิม · ยืนยันด้วย `node tests/cache-buster-bump.test.js` → `12 passed, 0 failed`

- [ ] **Step 5: ตรวจไวยากรณ์แล้วรันยามทั้งไฟล์**

Run: `node --check attendance/js/app.js && node tests/retro-attachment.test.js`
Expected: เขียวครบทุกข้อ ไม่มี FAIL เหลือ

- [ ] **Step 6: รันยามเดิมทั้งชุด**

Run: `npm run check`
Expected: lint `0 errors` และจบด้วย `80/80 test files passed`

- [ ] **Step 7: commit**

```bash
git add attendance/js/app.js attendance/index.html
git commit -m "feat(attachment): handler WS ให้แท็บอื่นเห็นไฟล์ที่แนบย้อนหลังทันที"
```

---

## Task 7: พิสูจน์ในของจริง แล้วจดสถานะ

**Files:**
- Modify: `C:\Users\tairo\ta-work\STATUS.md` — **เฉพาะขั้นที่ระบุไว้ท้าย task นี้เท่านั้น**
  (ไฟล์เดียวกันนี้บนเว็บจริงคือ `Z:\Time_Attendance\STATUS.md` · **ห้ามเปิดแก้ที่ `Z:` เด็ดขาด**
  แก้ในworktree แล้วให้เจ้าของสั่ง merge ตามปกติ)

**Task นี้ผู้ควบคุมทำเอง ห้ามส่ง subagent** — มันต้องเขียนข้อมูลลงระบบจริงและลบข้อมูลทดสอบทิ้ง
ซึ่งเป็นสองเรื่องที่กฎของเจ้าของสั่งให้ "หยุดถามก่อน" · ลำดับที่ถูกคือ ทำขั้นที่อ่านอย่างเดียว
ให้ครบก่อน (ขั้น 1, 2, 4.1) แล้ว **หยุดขออนุญาตเจ้าของ** ก่อนขั้นที่สร้าง/ลบใบทดสอบ (ขั้น 3, 5)

- [ ] **Step 1: ยืนยันว่าเว็บจริงยังสุขภาพดีก่อนแตะอะไร**

Run:
```bash
curl -s --max-time 10 "http://192.168.100.100:3000/api/health"
```
Expected: `{"status":"ok",...}` — ถ้าไม่ใช่ **หยุด** และไปอ่าน memory
`project_time_attendance_serving_paths` ก่อน ห้ามทดสอบเขียนข้อมูลบนระบบที่สภาพไม่ชัด

- [ ] **Step 2: เปิดหน้าเว็บของ worktree คุยกับ backend จริง**

ทำตามวิธีใน memory `feedback_attendance_browser_verify_against_live_backend` — ต้องเสิร์ฟที่
`127.0.0.1` ไม่ใช่ `localhost` และมีกับดักเรื่อง service worker กับ rate limit ของ `/api/login`
เขียนไว้ในนั้นแล้ว

- [ ] **Step 3: ทดสอบเส้นทางหลักด้วยบัญชีทดสอบ (ไม่ใช่บัญชีพนักงานจริง)**

บัญชีทดสอบของแต่ละ role อยู่ใน memory `project_time_attendance_qa_accounts`

1. ล็อกอินเป็นพนักงาน หาใบลาป่วยที่ **อนุมัติแล้วและยังไม่มีไฟล์แนบ**
   (ถ้าไม่มี ให้สร้างใบทดสอบแล้วให้ผู้อนุมัติอนุมัติ — และ **ลบทิ้งเมื่อจบ**)
2. กดปุ่ม "📎 แนบไฟล์" แนบไฟล์ทดสอบ
3. **ยืนยันว่าสถานะบนหน้าจอยังเป็น "อนุมัติ"** ไม่ใช่กลับไปรออนุมัติ ← ข้อที่พลาดไม่ได้
4. กดลิงก์ไฟล์แล้วยืนยันว่าเปิดไฟล์ได้จริง
5. กด "เปลี่ยนไฟล์" ทับด้วยไฟล์ที่สอง ยืนยันว่ามีคำถามยืนยันขึ้นก่อน
6. เทียบข้อมูลในไฟล์จริง: `attachmentHistory` ต้องมี 1 รายการที่เก็บไฟล์แรกไว้
7. `0 console error` ทุกขั้น

- [ ] **Step 4: ทดสอบด่านความปลอดภัยในของจริง**

1. ล็อกอินเป็น role อื่น (เช่น `accounting`) → ยืนยันว่า **ปุ่มไม่โชว์** บนใบของคนอื่น
2. ยิง route ตรงๆ ด้วย token ของคนอื่นไปที่ใบของพนักงานคนแรก → ต้องได้ `403 attach-not-owner`
3. ยิงด้วยชื่อไฟล์ที่พนักงานอีกคนอัปโหลด → ต้องได้ `403 attach-not-uploader`

- [ ] **Step 5: เก็บกวาดข้อมูลทดสอบ**

ลบใบทดสอบและไฟล์ทดสอบที่สร้างขึ้นในขั้น 3 ออกให้หมด · ห้ามทิ้งใบคำขอทดสอบไว้ในระบบจริง
(มีรอยเดิมเรื่องนี้ใน memory `project_time_attendance`)

- [ ] **Step 6: รันยามครบชุดอีกครั้งหลังแตะทุกอย่างแล้ว**

Run: `npm run check`
Expected: `80/80 test files passed`

- [ ] **Step 7: จดงานตามเก็บลง `STATUS.md`**

เพิ่มข้อใต้หัวข้อ `## เปิดอยู่` (รูปแบบถูกบังคับด้วย `tests/status-structure.test.js` —
ต้องมี `· ตรวจ: <ไอดี>` หรือ `· รอเจ้าของ: <รออะไร>` และ **บรรทัดต่อเนื่องห้ามขึ้นต้นด้วย `**`**):

```markdown
- **ไฟล์แนบเดิมที่ถูกทับค้างบนดิสก์ถาวร ตัวกวาดมองไม่เห็น**
  ตัวกวาด "Clear Old Attachments" (`server.js`) เดินจาก `l.attachment` ของใบที่ยังชี้อยู่เท่านั้น
  ⇒ ไฟล์ที่หลุดไปอยู่ใน `attachmentHistory` ไม่มีใครชี้ถึง ตัวกวาดจึงลบไม่ได้และตารางสรุปขนาด
  ก็นับไม่เจอ · เกิดจากดีไซน์ที่เจ้าของเลือกเองเมื่อ 2026-12-08 ว่า "เก็บไฟล์เดิมไว้ ไม่ลบ"
  ⇒ **ไม่ใช่บั๊ก** แต่เป็นหนี้ที่ควรเก็บ: ให้ตัวกวาดรู้จักชื่อไฟล์ใน `attachmentHistory` ด้วย
  โดยใช้เกณฑ์ cutoff เดิมและยังผ่านการอนุมัติของ MD เหมือนเดิม
  · รอเจ้าของ: ยังไม่เร่ง รอให้มีการทับไฟล์เกิดขึ้นจริงก่อนจะรู้ว่าโตเร็วแค่ไหน
```

- [ ] **Step 8: commit แล้วรายงานเจ้าของ (ยังไม่ merge เข้า `main`)**

```bash
git add STATUS.md
git commit -m "docs(status): งานตามเก็บ -- ไฟล์แนบเดิมที่ถูกทับ ตัวกวาดมองไม่เห็น"
```

**ห้าม merge เข้า `main` เอง** — `main` คือเว็บจริง การ merge ต้องรอเจ้าของสั่ง และต้องนับไฟล์
รูปพนักงานใน `attendance/images/employees/` ก่อนและหลัง merge ให้ได้ 10 ไฟล์
(ข้อส่งต่อข้อแรกใน `STATUS.md`)

---

## Self-Review ของแผนนี้

**ความครบตามสเปค** — ไล่ทีละหัวข้อของสเปคแล้วชี้ได้ว่า task ไหนทำ:

| สเปคข้อ | task ที่ทำ |
|---|---|
| ด่าน 1–3 (fail-closed, 404, ไม่พบบัญชี) | Task 4 (ใน route) |
| ด่าน 4 ผู้ยื่นเท่านั้น | Task 2 |
| ด่าน 5–6 ประเภทและสถานะ | Task 1 (predicate) + Task 2 (เรียกใช้) |
| ด่าน 7 รูปแบบชื่อไฟล์ | Task 2 |
| ด่าน 8 ไฟล์มีจริง | Task 2 + Task 4 (`env.fileExists`) |
| ด่าน 9 เจ้าของไฟล์ | Task 2 + Task 4 (`env.uploadOwnerOf`) |
| ไม่มีด่านงวดล็อก (ตั้งใจ) | Task 2 (คอมเมนต์กำกับ) |
| ฟิลด์ที่เขียน + ประวัติ | Task 3 |
| ห้ามแตะสถานะ | Task 3 (ยามเทียบทั้งใบ) + Task 4 (ยามจับ route) |
| ฟิลด์ร่องรอยห้ามรับจาก client | Task 4 (ยามชุด 4 ข้อสุดท้าย) |
| WebSocket + handler | Task 4 (ยิง) + Task 6 (รับ) |
| ตัวช่วยกลาง + 3 จุด | Task 5 |
| ถามยืนยันก่อนทับ | Task 5 |
| 3 ภาษา | Task 5 |
| cache-buster | Task 5 |
| ยาม 9 ข้อตามสเปค | ชุด 1–4 ใน Task 1–4 ครอบครบ |
| Playwright ในของจริง | Task 7 |
| `npm run check` | Task 6 ขั้น 3 และ Task 7 ขั้น 6 |
| งานตามเก็บเรื่องตัวกวาด | Task 7 ขั้น 7 |

**ไม่มี placeholder** — ทุกขั้นที่แก้โค้ดมีโค้ดจริง ทุกคำสั่งมีผลที่คาดไว้ · ที่เหลือเป็น "ไปตรวจชื่อ
ฟังก์ชันแจ้งเตือนในไฟล์จริงก่อนใช้" ซึ่งเป็นคำสั่งตรวจที่มีคำสั่งให้รันจริง ไม่ใช่การเลี่ยงไม่เขียน

**ชื่อและชนิดตรงกันทุก task** — `canAttachToApprovedLeave` · `ATTACHABLE_LEAVE_TYPES` ·
`ATTACHMENT_FILENAME_RE` · `retroAttachmentError(leave, live, body, env)` ·
`retroAttachmentPatch(leave, body, live, nowIso)` · `retroAttachButtonHtml(l)` ·
`attachToApprovedLeave(id)` · `LEAVE_ATTACHMENT_UPDATED` — ใช้สะกดเดียวกันทุกที่ในแผนนี้แล้ว

**ข้อที่ผู้ลงมือต้องระวัง** — ยาม "ฝั่งหน้าเว็บมี handler จริง" ในชุดที่ 4 จะ **แดงข้ามสอง task**
(เขียนใน Task 4 เขียวใน Task 6) ซึ่งตั้งใจไว้แบบนั้น เพราะมันคือข้อที่พิสูจน์ว่าสองฝั่งต่อกันติด
⇒ อย่าลบมันออกเพื่อให้ Task 4 เขียวครบ
