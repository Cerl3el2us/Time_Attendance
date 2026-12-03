# แผนลงมือ: วันหยุดที่ทับทริปต่างประเทศ ให้เป็นวันลาอัตโนมัติอย่างเดียว · ตัด OT ทุกชนิด

> **สำหรับ agent ที่มาทำต่อ:** ใช้ `superpowers:subagent-driven-development` หรือ
> `superpowers:executing-plans` ทำทีละ task · ขั้นตอนเป็น checkbox ไว้ติ๊กตามจริง
> **สเปกต้นเรื่อง:** `docs/superpowers/specs/2026-11-17-abroad-holiday-credit-design.md` (หัวข้อ 5 และ 5.1)

**เป้าหมาย:** ทริปต่างประเทศที่อนุมัติแล้ว ให้ +1 วันลาพักร้อนอัตโนมัติต่อวันหยุดที่เสียไป และห้ามเคลมเงินใดๆ บนวันนั้น

**วิธี:** แก้สูตรนับเครดิตให้เดินทุกวันในช่วงทริปแล้วเก็บลง `Set` (กันนับซ้ำ) · เพิ่ม `'ot'` กับ
`'holiday-work'` เข้ารายการห้ามเคลมของวัน abroad · เติมด่านที่ `submitOT`/`submitDriverOT` ซึ่งไม่มี ·
กรองวัน abroad ออกจากตัวคำนวณเงิน · ขยายด่านตอนยื่นทริปจาก 2 วันเป็นทั้งช่วง

**เครื่องมือ:** JavaScript ล้วน ไม่มี framework · เทสต์คือ `node --test tests/<ชื่อ>.test.js`
ซึ่งดึงฟังก์ชันจากไฟล์จริงมารันใน sandbox (`vm`) จึงพิสูจน์ dual-sync ให้เองด้วย

## ข้อบังคับที่ใช้กับทุก task

- **Dual-sync:** ทุกฟังก์ชันที่แก้มีฝาแฝดใน `attendance/js/app.js` และ
  `attendance-server/backend/server.js` — แก้ข้างเดียวตัวเลขเงินจะแตกกันเงียบๆ โค้ดสองฝั่ง
  ต้องเหมือนกันตัวอักษรต่อตัวอักษร
- **ห้ามลบคอมเมนต์คำตัดสินเดิมของเจ้าของ** ให้เพิ่มบรรทัดลงวันที่ `2026-11-25 (owner)` ทับ และบอกว่า
  ของเดิมคืออะไร (กฎโปรเจกต์: `feedback_attendance_annotate_rules_in_code.md`)
- **ข้อความผู้ใช้ต้องมาพร้อมกัน 3 ภาษา** TH/EN/JA ทุกครั้ง
- **ห้ามแตะ:** เบี้ยเลี้ยงเหมารายวัน (`abroadDays`) · กฎ "ต้องมาถึงแล้ว" (`d <= today`) ·
  การข้าม Company Trip · snapshot เงินเดือนของงวดที่ปิดแล้ว
- **`node --check` ทั้งสองไฟล์ก่อน commit ทุกครั้ง** (lint จับ TDZ ไม่ได้)
- **ห้ามแก้ `Z:\Time_Attendance`** ทำงานใน worktree ของเครื่องนั้นเท่านั้น
- เจ้าของอนุมัติดีไซน์แล้ว 2026-11-25 · ผลย้อนหลังตรวจแล้ว 2 ครั้ง = ไม่มี (ไม่ต้องเขียนสคริปต์ย้อนหลัง)

---
## Task 1: สูตรนับเครดิตวันหยุดที่ทับทริป

**ไฟล์:**
- แก้: `tests/year-end-abroad.test.js` (stub ของ sandbox + เทสต์ใหม่)
- แก้: `attendance/js/app.js:5054-5069` (`abroadTravelCreditDays`)
- แก้: `attendance-server/backend/server.js:5829-5845` (ฝาแฝด)

**อินเทอร์เฟซ:**
- ใช้ของเดิม: `bangkokDateStr()` `isNonWorkDayForComp(d)` `isPublicHoliday(d)` `isCompanyTripDay(d)`
- ส่งต่อ: `abroadTravelCreditDays(abroadLeaves, yStart, yEnd) -> number` — **ลายเซ็นไม่เปลี่ยน**
  ผู้เรียกทุกตัวจึงไม่ต้องแก้ (`getApprovedHolidayWorkAnnualLeaveDays` ฝั่ง server,
  `getApprovedHolidayWorkDays` ฝั่งเว็บ, `earnedCreditMinutesOf` ทั้งสองฝั่ง)

- [ ] **ขั้น 1: ทำ stub ของ sandbox ให้รับวันหยุดได้**

ตอนนี้ไฟล์เทสต์ตรึง `isPublicHoliday: () => false` ไว้ ⇒ เขียนเทสต์นักขัตฤกษ์ไม่ได้เลย
แก้ทั้งใน `makeClient` (บรรทัด ~59-60) และ `makeServer` (~73-74) ให้เป็น:

```js
    isPublicHoliday: d => !!(w.holidays && w.holidays.includes(d)),
    isCompanyTripDay: d => !!(w.companyTrips && w.companyTrips.includes(d)),
    isNonWorkDayForComp: d => {
      const x = new Date(d + 'T12:00:00').getDay();
      return x === 0 || x === 6 || !!(w.holidays && w.holidays.includes(d));
    },
```

เข้ากันได้กับเทสต์เดิมทุกตัว เพราะ world เดิมไม่มี `holidays`/`companyTrips` ⇒ ได้ `false` เหมือนเดิม

- [ ] **ขั้น 2: เขียนเทสต์ที่ต้องแดง**

เพิ่มท้ายไฟล์ — ตัวช่วยนี้ยืนยัน dual-sync ให้เองทุกเคส:

```js
// 2026-11-25 (owner): วันหยุดที่ทับทริปต่างประเทศได้ +1 วันลาอัตโนมัติ
// วันเดินทางไป/กลับ: เสาร์-อาทิตย์หรือนักขัตฤกษ์ · วันกลางทริป: นักขัตฤกษ์เท่านั้น
function creditBoth(over, leaves, yStart, yEnd) {
  const w = { today: '2026-12-31', leaves: [], users: [], leave: leaveSettings(),
    cf: {}, openingUsed: {}, ...over };
  const c = makeClient(w).abroadTravelCreditDays(leaves, yStart, yEnd);
  const s = makeServer(w).abroadTravelCreditDays(leaves, yStart, yEnd);
  assert.strictEqual(c, s, 'dual-sync แตก: app.js กับ server.js ให้ค่าต่างกัน');
  return c;
}
const trip = (dateFrom, dateTo) => [{ dateFrom, dateTo }];
const Y26 = ['2026-01-01', '2026-12-31'];

// วันจริงยืนยันแล้ว: 2026-03-02 จ · 03-06 ศ · 03-07 ส · 03-08 อา · 03-09 จ · 03-15 อา
test('นักขัตฤกษ์กลางทริปได้คืน 1 วัน', () => {
  assert.strictEqual(creditBoth({ holidays: ['2026-03-04'] }, trip('2026-03-02', '2026-03-06'), ...Y26), 1);
});
test('นักขัตฤกษ์กลางทริป 2 วันได้คืน 2 วัน', () => {
  assert.strictEqual(creditBoth({ holidays: ['2026-03-04', '2026-03-05'] }, trip('2026-03-02', '2026-03-06'), ...Y26), 2);
});
test('เสาร์-อาทิตย์กลางทริปไม่ได้คืน', () => {
  assert.strictEqual(creditBoth({}, trip('2026-03-02', '2026-03-09'), ...Y26), 0);
});
test('วันเดินทางไปตรงเสาร์ได้ 1 กลับตรงอาทิตย์ได้อีก 1', () => {
  assert.strictEqual(creditBoth({}, trip('2026-03-07', '2026-03-15'), ...Y26), 2);
});
test('วันเดินทางที่เป็นทั้งเสาร์และนักขัตฤกษ์ได้ 1 ไม่ใช่ 2', () => {
  assert.strictEqual(creditBoth({ holidays: ['2026-03-07'] }, trip('2026-03-07', '2026-03-09'), ...Y26), 1);
});
test('ทริปวันเดียวที่ตรงนักขัตฤกษ์ได้ 1 ครั้งเดียว', () => {
  assert.strictEqual(creditBoth({ holidays: ['2026-03-04'] }, trip('2026-03-04', '2026-03-04'), ...Y26), 1);
});
test('วันที่ยังไม่มาถึงไม่ได้เครดิต', () => {
  assert.strictEqual(creditBoth({ today: '2026-03-03', holidays: ['2026-03-04'] },
    trip('2026-03-02', '2026-03-06'), ...Y26), 0);
});
test('นักขัตฤกษ์ที่เป็น Company Trip ด้วย ไม่ได้เครดิต', () => {
  assert.strictEqual(creditBoth({ holidays: ['2026-03-04'], companyTrips: ['2026-03-04'] },
    trip('2026-03-02', '2026-03-06'), ...Y26), 0);
});
test('ทริปคาบปี นับเฉพาะวันที่อยู่ในปีที่ถาม', () => {
  // 2026-12-31 พฤ · 2027-01-01 ศ (นักขัตฤกษ์ทั้งคู่) · ทริป 2026-12-30 พ -> 2027-01-02 ส
  const t = trip('2026-12-30', '2027-01-02');
  const w = { today: '2027-12-31', holidays: ['2026-12-31', '2027-01-01'] };
  assert.strictEqual(creditBoth(w, t, ...Y26), 1);
  assert.strictEqual(creditBoth(w, t, '2027-01-01', '2027-12-31'), 2);
});
```

- [ ] **ขั้น 3: รันให้เห็นว่าแดงจริง**

รัน: `node --test tests/year-end-abroad.test.js`
คาดหวัง: เคสนักขัตฤกษ์กลางทริปแดง (ได้ 0 ควรได้ 1) ส่วนเคสวันเดินทางผ่านอยู่แล้ว
**ถ้าเคสที่ควรแดงกลับเขียว ให้หยุดและหาสาเหตุ** — แปลว่า stub หรือเทสต์ไม่ได้วัดของจริง

- [ ] **ขั้น 4: แก้สูตรในไฟล์จริงทั้งสองไฟล์ (โค้ดเหมือนกันตัวต่อตัว)**

แทนที่ตัวฟังก์ชันเดิม **เก็บคอมเมนต์เดิมไว้ทั้งก้อน** แล้วเพิ่มคอมเมนต์ใหม่ต่อท้ายก่อน `function`:

```js
// 2026-11-25 (owner): ขอบเขตกว้างขึ้น -- ของเดิม (2026-09-23) ให้เครดิตเฉพาะวันเดินทาง
// คือวันเริ่มกับวันจบทริปเท่านั้น วันหยุดที่อยู่กลางทริปไม่ได้อะไรเลย เจ้าของสั่งเปลี่ยนเป็น:
//   วันเดินทางไป/กลับ -> ได้เมื่อตรงเสาร์-อาทิตย์ "หรือ" นักขัตฤกษ์ (เหมือนเดิม)
//   วันกลางทริป       -> ได้เมื่อตรงนักขัตฤกษ์เท่านั้น (เสาร์-อาทิตย์กลางทริปไม่ได้คืน)
// เจ้าของพูดเองว่า "หากเป็นการเดินทางยาว วันเสาร์อาทิตย์จะไม่ได้คืน เสาร์อาทิตย์จะได้คืน
// แค่เฉพาะเป็นกรณีของวันเดินทางเท่านั้น" · ไม่มีเพดานต่อทริป (เจ้าของยืนยัน 2026-11-25)
// `credited` เป็น Set ต่อหนึ่งทริป จึงกันการนับซ้ำเมื่อวันเดินทางตรงนักขัตฤกษ์ด้วย
// และกันทริปวันเดียวนับสองครั้งไปในตัว · Dual-sync กับอีกไฟล์
function abroadTravelCreditDays(abroadLeaves, yStart, yEnd) {
  const today = bangkokDateStr();
  const pad2 = v => String(v).padStart(2, '0');
  const ymd = dt => `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  let n = 0;
  abroadLeaves.forEach(l => {
    if (!l || !l.dateFrom) return;
    const from = l.dateFrom;
    const to = l.dateTo || l.dateFrom;
    if (to < from) return;
    const travel = new Set([from, to]);
    const credited = new Set();
    // ความยาวทริปถูกจำกัดด้วย ABROAD_SPAN_MAX_DAYS อยู่แล้ว เพดาน 400 รอบนี้กันเฉพาะกรณี
    // ข้อมูลเสียหาย (dateTo ห่างผิดปกติ) ไม่ให้ลูปวิ่งไม่สิ้นสุด
    let guard = 0;
    for (let dt = new Date(from + 'T12:00:00'); guard < 400; dt.setDate(dt.getDate() + 1)) {
      guard++;
      const d = ymd(dt);
      if (d > to) break;
      if (d < yStart || d > yEnd || d > today) continue;
      if (isCompanyTripDay(d)) continue;
      if (travel.has(d) ? isNonWorkDayForComp(d) : isPublicHoliday(d)) credited.add(d);
    }
    n += credited.size;
  });
  return n;
}
```

- [ ] **ขั้น 5: รันเทสต์ให้เขียว + ตรวจไวยากรณ์**

```bash
node --check attendance/js/app.js
node --check attendance-server/backend/server.js
node --test tests/year-end-abroad.test.js
```

คาดหวัง: `node --check` ไม่พิมพ์อะไร (เงียบ = ผ่าน) · เทสต์ 0 failed

- [ ] **ขั้น 6: commit**

```bash
git add tests/year-end-abroad.test.js attendance/js/app.js attendance-server/backend/server.js
git commit -m "feat(abroad): นักขัตฤกษ์ที่ทับกลางทริปต่างประเทศได้วันลาอัตโนมัติ"
```

---
## Task 2: ห้ามเคลม OT และ Holiday Work บนวัน abroad

**ไฟล์:**
- แก้: `attendance-server/backend/server.js:10666-10678` (`ABROAD_NO_CLAIM_TYPES`, `abroadNoClaimMessage`)
- แก้: `attendance/js/app.js:24068-24072` (ฝาแฝดของ set) และ `:24135-24143` (`blockIfAbroadDay`)
- แก้: `attendance/js/app.js` เติมด่านที่ `submitOT` (หลัง ~21260) และ `submitDriverOT` (หลัง ~21380)
- สร้าง: `tests/abroad-no-claims.test.js`

**สิ่งที่ต้องรู้ก่อนลงมือ (ตรวจกับโค้ดจริงแล้ว):**
- ฝั่ง server `isAbroadClaimBlocked(type, user, dateFrom)` ถูกเรียกอยู่แล้ว **ทั้ง POST**
  (`server.js:7221`) **และ PUT** (`server.js:7780`) และคีย์ด้วย `type`
  ⇒ **เพิ่มชนิดเข้า set ครอบทั้งสองเส้นทางให้เอง ไม่ต้องไปเติมการเรียก**
- **Driver OT ไม่ใช่ประเภทใบแยก** มันคือ `type: 'ot'` + ธง `isDriverOT: true`
  (ยืนยันที่ `app.js:21382` และ `21393`) ⇒ ฝั่ง server ครอบให้เองด้วย `'ot'`
- ฝั่งเว็บ `app.js:22162` **เรียก `blockIfAbroadDay(date, 'holiday-work')` รออยู่แล้ว** —
  ตอนนี้เป็น no-op เพราะชนิดนั้นไม่อยู่ใน set ⇒ พอเพิ่มเข้า set ด่านนี้ทำงานทันที
- ฝั่งเว็บ **ไม่มี** `blockIfAbroadDay(date, 'ot')` ที่ไหนเลย `submitOT` และ `submitDriverOT`
  เรียกแค่ `blockIfCompanyTrip()` ⇒ ต้องเติมมือทั้งสองที่
- ตรวจแล้วว่า **ไม่มีเทสต์ไฟล์ไหนยืนยันข้อความ abroad เดิม** ⇒ เปลี่ยนข้อความได้ไม่ทำเทสต์เก่าแดง

- [ ] **ขั้น 1: เขียนเทสต์ที่ต้องแดง**

สร้าง `tests/abroad-no-claims.test.js` — อ่าน set ออกจากไฟล์จริง ไม่เขียนรายการซ้ำไว้ในเทสต์
(ไม่งั้นเทสต์จะยืนยันแค่ตัวเอง):

```js
// 2026-11-25 (owner): วัน abroad เคลมอะไรไม่ได้เลย -- วันหยุดที่ทับจะเพิ่มวันลาให้อัตโนมัติแทน
// ของเดิม (2026-09-21 และ 2026-09-23) อนุญาต OT และ Holiday Work บนวัน abroad โดยเจตนา
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'attendance/js/app.js'), 'utf8');
const SERVER_SRC = fs.readFileSync(path.join(ROOT, 'attendance-server/backend/server.js'), 'utf8');

function noClaimTypes(src) {
  const m = /const ABROAD_NO_CLAIM_TYPES = new Set\(\[([^\]]*)\]\)/.exec(src);
  assert.ok(m, 'ไม่เจอ ABROAD_NO_CLAIM_TYPES');
  return new Set(m[1].split(',').map(s => s.trim().replace(/^'|'$/g, '')).filter(Boolean));
}

function functionBody(src, name) {
  const m = new RegExp(`^(async )?function ${name}\(`, 'm').exec(src);
  assert.ok(m, `ไม่เจอ ${name}`);
  const i = src.indexOf('{', m.index);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(m.index, j + 1); }
  }
  throw new Error(`unbalanced ${name}`);
}

test('วัน abroad ห้ามเคลมทุกชนิด รวม OT และ Holiday Work (ทั้งสองไฟล์)', () => {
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
```

- [ ] **ขั้น 2: รันให้เห็นว่าแดง**

รัน: `node --test tests/abroad-no-claims.test.js`
คาดหวัง: แดงทั้ง 4 เคส

---

## สถานะการลงมือ (2026-11-25)

**ทำครบทุก task แล้ว** บนสาขา `feat/2026-11-25-abroad-holiday-credit` · `npm test` 78/78 · lint 0 error

| Task | คอมมิต | หมายเหตุ |
|---|---|---|
| 1 สูตรนับเครดิต | `58c8c42` | เทสต์ 9 เคสใน `tests/year-end-abroad.test.js` · ก่อนแก้โค้ดแดง 3 เคสตามที่ควร |
| 2 ห้ามเคลมบนวัน abroad | `c485c23` | `tests/abroad-no-claims.test.js` ไฟล์ใหม่ · ก่อนแก้แดง 3 ใน 4 |
| 3 ตัวคำนวณเงิน | `bbc104f` | รวมกับ Task 4 ในคอมมิตเดียว |
| 4 ด่านยื่นทริป | `bbc104f` | รวมคีย์ภาษาญี่ปุ่นที่ผูกกับข้อความอังกฤษเดิม |
| 5 ปิดงาน | คอมมิตนี้ | เอกสาร + `STATUS.md` |

**Task 3-5 ไม่ได้ถูกเขียนลงแผนล่วงหน้า** (แผนค้างไว้กลาง Task 2 ตอนเจ้าของเปลี่ยนเรื่องไปงานพิมพ์)
⇒ ลงมือตามดีไซน์หัวข้อ 5.1 ของสเปกโดยตรง โดยยังเดินลำดับ TDD เหมือนเดิมทุก task
(เขียนเทสต์ → รันให้เห็นว่าแดง → แก้โค้ด → รันให้เขียว → commit)

### สิ่งที่พิสูจน์แล้วในเบราว์เซอร์กับข้อมูลจริง (อ่านอย่างเดียว)

- `computePayroll` รันผ่านทั้งคนที่มีทริป 9 วันและคนปกติ ⇒ การย้ายลำดับประกาศ `abroadDates` ไม่เกิด TDZ
- ใส่ใบ OT ปลอม **ในหน่วยความจำเบราว์เซอร์เท่านั้น** ให้ผู้ใช้ 6 งวด 21 ก.ย.-20 ต.ค.:
  วันกลางทริป (23 ก.ย.) `otAmount` 2000 → 2000 ไม่ขยับ · วันปกติงวดเดียวกัน (1 ต.ค.) 2000 → 2562.5
  ⇒ **เคสควบคุมขยับจริง** การทดลองจึงมีความหมาย (รอบแรกเคสควบคุมไม่ขยับ เพราะ role ของคนที่เลือก
  ไม่มีสิทธิ์ OT — ทิ้งผลรอบนั้นแล้ววัดใหม่ ไม่เอามาอ้าง)
- ด่านฝั่งเว็บ: `isApprovedAbroadDate` ตอบถูกทั้งในและนอกช่วงทริป · ชนิดที่ห้ามครบ 4 ชนิด
- `payslipXlsx.js` รับค่าจาก `computePayroll` ไม่ได้คิดเงินเอง ⇒ ไม่มีเส้นทางที่สองที่ยังจ่าย

### สิ่งที่ยังไม่ได้พิสูจน์ (อ่านก่อน merge)

1. **ด่านฝั่งเซิร์ฟเวอร์ยังไม่ได้ยิงจริง** การพิสูจน์ต้อง POST/PUT เข้าเซิร์ฟเวอร์ ซึ่งเป็นการเขียน
   ข้อมูลจริง จึงไม่ทำ · สิ่งที่มีคือ: ชนิดถูกเพิ่มเข้า `ABROAD_NO_CLAIM_TYPES` ซึ่ง
   `isAbroadClaimBlocked()` ใช้อยู่แล้วทั้ง POST และ PUT และมีเทสต์ตรึงไว้ว่าชนิดครบ
2. **ฝาแฝดฝั่ง server ของ `computePayroll` ไม่ได้ถูกรัน** รันจริงเฉพาะฝั่งเว็บ · ที่ยืนยันได้คือ
   การแก้เป็นข้อความเดียวกันทั้งสองไฟล์ และมียามตรวจว่าทั้งสองไฟล์มีตัวกรอง
3. **ยังไม่ได้ทดสอบบนเว็บจริงหลัง deploy** — ต้องรีสตาร์ต backend ด้วย ไม่ใช่แค่ merge
   (ดู memory `feedback_attendance_deploy_blocked_by_permission.md`: หน้าเว็บอัปเดตทันทีที่ `main`
   ขยับ แต่ backend ยังรันโค้ดเก่าใน memory จนกว่าจะรีสตาร์ต)

### ผลการพิสูจน์ 3 ข้อข้างบน (2026-12-03)

รายการข้างบนเก็บไว้เป็นประวัติว่า ณ วัน merge อะไรยังไม่ได้พิสูจน์ · ข้างล่างคือผลรันสดของรอบตรวจ
`npm test` ของรอบนี้: `payroll-rules` 29 passed 0 failed · `abroad-no-claims` 15 passed 0 failed

**ข้อ 2 (ฝาแฝดฝั่ง server ของ `computePayroll`) — พิสูจน์แล้ว** ✅
- โน้ตเดิมที่เคยเขียนว่า "computePayroll ใหญ่เกินกว่าจะดึงมารันในแซนด์บ็อกซ์" ไม่จริง
  `tests/payroll-rules.test.js` มี `makeClient`/`makeServer` ที่รันมันอยู่แล้วทั้งสองเครื่องยนต์
- เทสต์ใหม่ `computePayroll: วัน abroad ไม่จ่าย OT / Holiday Work / Early Morning` รันของจริง
  ทั้งสองไฟล์: วัน abroad ได้ OT 0 ชม. · ค่าเดินทาง Holiday Work 0 · upcountry 0 ·
  เคสควบคุมวันปกติในงวดเดียวกันยังจ่าย (Early Morning 555 บาท, OT 2 ชม./300 บาท) และ
  `grossIncome` ของสองเครื่องยนต์เท่ากัน
- **มีเทสต์ก่อกวนกำกับ**: ถอด `!abroadDates.has(l.dateFrom)` ออกจาก `approvedOTs` ในหน่วยความจำ
  แล้วรันโลกเดิมซ้ำ ⇒ OT กลับมาเป็น 5 ชม./750 บาท ⇒ ตัวกรองนั้นทำงานจริง ไม่ใช่เขียวเพราะอย่างอื่น
- `makeClient`/`makeServer` ถูกแก้ให้รับซอร์สเป็นอาร์กิวเมนต์ที่สอง (ค่าตั้งต้น = ไฟล์จริง)
  เพื่อให้เทสต์ก่อกวนทำได้โดยไม่แตะไฟล์จริงเลย

**ข้อ 1 (ด่านฝั่งเซิร์ฟเวอร์) — พิสูจน์แล้วเท่าที่ทำได้โดยไม่เขียนข้อมูลจริง** ✅
- `tests/abroad-no-claims.test.js` หัวข้อ T4 ยก `isAbroadClaimBlocked()` ตัวจริงออกมารันใน `vm`:
  ทั้ง 7 ชนิดในรายการถูกบล็อกบนวัน abroad · วันปกติไม่ถูกบล็อกเลย (เคสควบคุม) · ชนิดนอกรายการ
  (`leave-annual` `leave-sick` `abroad` `comp`) ไม่ถูกบล็อก · user/วันที่ที่หายไปตอบ false
- **มีเทสต์ก่อกวนกำกับ**: ถอด `'ot'` ออกจากรายการในหน่วยความจำ ⇒ `ot` หลุดด่าน แต่ `holiday-work`
  ยังบล็อก ⇒ ด่านอ่านรายการจริง ไม่ได้ฮาร์ดโค้ด
- การต่อสายถูกตรึงด้วยตำแหน่ง: จุดเรียกที่ตอบ 400 + `abroadNoClaimMessage()` มี **2 จุดพอดี**
  จุดหนึ่งอยู่ระหว่าง `app.post('/api/leaves'` กับ `app.put('/api/leaves/:id'` อีกจุดอยู่ระหว่าง
  `app.put('/api/leaves/:id'` กับ `app.post('/api/leaves/:id/revoke'`
- **ชั้น HTTP ถึงย่านด่าน พิสูจน์แล้วโดยไม่เขียนข้อมูล**: `leaves.json` ของจริงมีใบที่ `submittedAt`
  = `2026-12-03T02:30:02.521Z` (09:30 น. ไทย) ซึ่งช้ากว่าเวลาที่โปรเซส backend ที่รันอยู่สตาร์ต
  (2026-11-26 04:03:03) ไป 7 วัน ⇒ `POST /api/leaves` ของ **โปรเซสนี้** วิ่งผ่านจนสร้างใบได้จริง
  และด่าน abroad อยู่บรรทัด 7251 ถัดจากด่านลาเต็มวันที่ 7248 ใน handler เดียวกัน ⇒ ตัวกลางก่อน
  ถึงด่านทำงานอยู่ (ดูเฉพาะเวลา ไม่เปิดเนื้อหาใบ)
- **ที่ยังไม่ได้พิสูจน์ และจะไม่พิสูจน์**: กิ่ง *ปฏิเสธ* ของด่านผ่าน HTTP จริง — ต้อง POST บนวัน
  abroad ซึ่งถ้าโค้ดผิดจะได้ใบจริงขึ้นมา · **เจ้าของเลือก "SSH ดู ps" เมื่อ 2026-12-03 แทนการยิงจริง**
  ⇒ ปิดที่ระดับนี้ ไม่ต้องเสนอยิงจริงซ้ำ

**ข้อ 3 (เว็บจริงหลัง deploy) — พิสูจน์แล้วทั้งฝั่งเว็บและฝั่ง backend** ✅
- ดึง `https://attendance.tozaiboeki.co.th/index.html` ⇒ เสิร์ฟ `js/app.js?v=20261125f` ตรงกับ `main`
- ดึงไฟล์ `app.js` ที่เว็บเสิร์ฟจริง (1,990,918 ไบต์) ⇒ **sha256 ตรงกับไฟล์ใน repo เป๊ะ** (`31af8d32…`)
  และในไฟล์นั้นมี `!abroadDates.has(l.dateFrom)` 3 จุด · `ABROAD_NO_CLAIM_TYPES` ครบ 7 ชนิด
  รวม `'ot'` และ `'holiday-work'` · `blockIfAbroadDay(date, 'ot')` 2 จุด (submitOT + submitDriverOT)
  ⇒ ผู้ใช้โหลดโค้ดใหม่จริง
- ไฟล์ที่ deploy อยู่บน NAS สะอาดตรงคอมมิต `672901c` และ `server.js` ที่นั่นมีตัวกรอง abroad 3 จุด
  ⇒ ไฟล์ที่ backend จะโหลดมีโค้ดใหม่
- **โปรเซสที่รันอยู่โหลดโค้ดใหม่แล้ว — พิสูจน์เมื่อ 2026-12-03** (เจ้าของอนุญาตให้ SSH ดู `ps`
  แบบอ่านอย่างเดียว) ด้วย `attendance-server/scripts/deploy/nas_inspect.py` ซึ่ง memory สั่งให้ใช้
  ตัวนี้ ห้ามเขียนสคริปต์ใหม่:
  · `ps` คืน `13383 13378 root Thu Nov 26 04:03:03 2026 node server.js`
  · `stat` ของ `server.js` ที่ deploy = `2026-11-25 17:46:01 +0700` ⇒ **โปรเซสสตาร์ตช้ากว่าไฟล์
    10 ชม. 17 นาที** จึงโหลดไฟล์ฉบับใหม่ · ไฟล์นั้นสะอาดตรงคอมมิต `672901c` และมีตัวกรอง 3 จุด
  · ไม่มีการรีสตาร์ตหลังจากนั้น: `watchdog.log` 36 บรรทัด `backend down` = 6 บรรทัดท้ายสุดคือ
    cloudflared 2026-11-24 ⇒ ตัวเฝ้าไม่ได้แตะ backend เลยตั้งแต่ก่อนโปรเซสนี้เกิด
  · `/api/health` 200 · `/api/login` 400 (ปกติ) · หน้าเว็บจาก DSM 200 · รหัสไม่หลุดใน `ps`
  · นาฬิกาสองฝั่งตรงกัน: NAS ตอบ 09:49:37 เครื่องออฟฟิศ 09:50:15 (ห่างเท่าเวลาที่ผ่านไปจริง)
- **PID ที่ `STATUS.md` บันทึกไว้ (9241→26621) ไม่ใช่ตัวที่รันอยู่** — ตัวจริงคือ 13383 และ
  `pushserver` ของ DSM ก็สตาร์ต `Thu Nov 26 04:03:36` ห่างกัน 33 วินาที ⇒ **NAS บูตใหม่ราว
  2026-11-26 04:03** ไม่ใช่ตัวเฝ้ากู้และไม่ใช่การรีสตาร์ตของเซสชันก่อน · ผลไม่เปลี่ยน เพราะการบูต
  ก็โหลดไฟล์ฉบับใหม่เหมือนกัน แต่ยืนยันบทเรียนว่า **ห้ามเชื่อ PID ในโน้ต ต้องถาม NAS เอง**
  (memory `feedback_attendance_prove_process_paternity.md`)
- กับดักเล็กที่เสียเวลาไปหนึ่งรอบ: `nas_inspect.py` พิมพ์ภาษาไทย ⇒ รันจากเชลล์ที่ stdout เป็น
  cp1252 จะตายด้วย `UnicodeEncodeError` ตั้งแต่บรรทัดแรก · ต้องตั้ง `PYTHONIOENCODING=utf-8`
  (ไม่ใช่สคริปต์พัง — SSH ต่อติดและรันคำสั่งแรกไปแล้ว)

### ช่องที่พบระหว่างตรวจ (2026-12-03) — เจ้าของสั่งอุด และอุดแล้ว

**เจ้าของสั่ง "อุดช่องนั้น" เมื่อ 2026-12-03** หลังเห็นรายงานข้างล่าง ⇒ ลงมือตามลำดับ TDD:
พลิกเทสต์ให้คาดหวัง 0 → เห็นแดงด้วยเหตุผลถูก (`actual {ld:300, pc:1000, up:1}` vs
`expected {ld:0, pc:0, up:0}`) → เพิ่ม `!abroadDates.has(l.dateFrom)` ใน `approvedLD` และ
`approvedPC` และเพิ่ม `d.status !== 'abroad'` ใน `upcountryCount` ของ **ทั้งสองไฟล์** → เขียว

- เทสต์ใหม่ `วัน abroad ไม่จ่าย long-distance / personal-car / upcountry ของ pDays (เจ้าของสั่ง
  2026-12-03)` รันของจริงทั้งสองเครื่องยนต์: วัน abroad ได้ `{pc:0, ld:0, up:0}` และ **เคสควบคุม
  วันเดียวกันที่ไม่ใช่ abroad ยังจ่าย `{pc:1000, ld:300, up:1}` เต็ม** ⇒ 0 ที่เห็นมาจากกฎ abroad
  ไม่ใช่เพราะเครื่องยนต์เลิกจ่ายทั้งหมด (เคสควบคุมคือเขี้ยวของเทสต์นี้ แทนเทสต์ก่อกวน)
- `grossIncome` ของสองเครื่องยนต์ยังเท่ากัน · `npm test` 78/78 · `node --check` ผ่านทั้งสองไฟล์
- บัมพ์ `APP_BUILD` 190→191 และ cache-buster `js/app.js` → `20261203b` ตามกฎของโปรเจกต์
- **ตรวจแล้วว่าไม่มีเส้นทางเงินที่สอง:** ตัวพรีวิวเงินในฟอร์ม (`app.js` ~3576) กัน `!onAbroad`
  ไว้ครบแล้วทั้ง upcountry / early-late / ค่าเดินทาง Holiday Work และมันไม่คิด long-distance
  หรือ personal-car เลย (สองชนิดนั้นเป็นฟอร์มแยก) · `payslipXlsx.js` รับค่าจาก `computePayroll`
- **ขึ้นเว็บจริงแล้ว 2026-12-03 10:42** (เจ้าของสั่ง "ขึ้นเว็บจริงเลย") — `merge --ff-only`
  `9e000ce..deafa4e` แล้วรีสตาร์ต backend ติดกันทันที เพราะงานนี้แตะ `server.js` · PID 13383 →
  17948 สตาร์ต 10:42:12 ขณะที่ `server.js` ถูกเขียน 10:40:38 · `backend down` ใน `watchdog.log`
  ยังเป็น 6 เท่าเดิม ⇒ สคริปต์สตาร์ตเอง ไม่ใช่ตัวเฝ้ากู้ · login ด้วยชื่อที่ไม่มีจริงได้ 401 ไม่ใช่ 503
  ⇒ สิทธิ์ไฟล์ไม่พังซ้ำรอย 2026-11-02 · `app.js` ที่เว็บเสิร์ฟ sha256 ตรงกับ `Z:` (`be461ab7…`)
  มีตัวกรอง `abroadDates` 5 จุด · `origin/main` ตรงกับ `main` · หลักฐานเต็มอยู่ใน
  `docs/STATUS_CLOSED.md` หัวข้อ "ปิดไปแล้ว 2026-12-03"

รายงานเดิมที่ทำให้เจ้าของตัดสิน (เก็บไว้เป็นที่มา):

ด่านตอน **ยื่น** บล็อกครบ 7 ชนิด แต่ตัวกรอง **ย้อนหลัง** ใน `computePayroll` มีแค่ `ot`,
`holiday-work`, `early-morning` และ upcountry ของ Holiday Work ⇒ ใบ **`long-distance`**,
**`personal-car`** และธง **`upcountry` บน `pDays`** ที่ถูกอนุมัติไว้ *ก่อน* ทริปถูกอนุมัติ
**ยังจ่ายบนวัน abroad** ด้วยเหตุผลเดียวกับที่ทำให้ต้องเพิ่มตัวกรองสองตัวแรกเมื่อ 2026-11-25 เป๊ะ

- วัดด้วยการรันของจริงทั้งสองเครื่องยนต์ วันเดียวกัน ต่างแค่ `d.status`: วัน abroad ได้
  personal-car 1,000 · long-distance 300 · upcountry 1 **เท่ากับวันปกติเป๊ะ**
  (เทสต์ `ช่องที่ยังเปิดอยู่ (รอเจ้าของตัดสิน): …` ตรึงตัวเลขชุดนี้ไว้)
- **ช่องนี้มีมาก่อนงาน 2026-11-25** — สามชนิดนี้อยู่ใน `ABROAD_NO_CLAIM_TYPES` ตั้งแต่ 2026-09-21
  งานรอบนั้นเพิ่มตัวกรองย้อนหลังให้เฉพาะชนิดที่มันเพิ่มเข้า set เอง ⇒ ไม่ใช่ของเสียจากงานรอบนี้
- **วันนี้ยังไม่มีเงินจริงได้รับผล** ตามหลักฐานที่ `STATUS.md` บันทึกไว้ (ทริป abroad 2 ใบ
  ไม่มีใบสามชนิดนี้ตกในช่วง) — แต่ข้อนี้มาจากการนับของเซสชันก่อน รอบนี้ไม่ได้นับซ้ำ
- การอุดช่องนี้ขยับตัวเลขเงิน = เกณฑ์ธุรกิจ **ห้ามแก้เองก่อนเจ้าของตัดสิน** · ถ้าเจ้าของสั่งอุด
  ให้เพิ่ม `!abroadDates.has(l.dateFrom)` ใน `approvedLD` และ `approvedPC` และเพิ่ม
  `!abroadDates.has(d.date)` ใน `upcountryCount` ของ **ทั้งสองไฟล์** แล้วพลิกตัวเลขในเทสต์นั้นเป็น 0
