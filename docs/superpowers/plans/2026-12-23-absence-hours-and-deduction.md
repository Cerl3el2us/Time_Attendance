# การขาดงานเป็นชั่วโมง + หักเงินเดือน + อีเมลเตือน — แผนลงมือทำ

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (ทำเองในเซสชันนี้) · ขั้นตอนใช้ checkbox ติดตาม

**Goal:** ระบบนับ "ชั่วโมงที่ขาดงาน" ต่อวัน แสดงในตารางเวลา/สลิป หักเงินเดือนตามชั่วโมงที่ขาด (งวดที่เริ่ม ≥ 21 ธ.ค. 2026) และส่งอีเมลเตือนพนักงาน

**Architecture:** ฟังก์ชันบริสุทธิ์ตัวเดียว `absenceForDay()` (ข้อความเหมือนกันทุกตัวอักษรใน `app.js` และ `server.js`) ถูกเรียกจาก `generatePeriodDays()` ทั้งสองฝั่ง ได้ฟิลด์ `absentMinutes` ต่อวัน → `computePayroll()` รวมเป็น `absenceDeduction` → สูตรเงินสุทธิทุกจุดลบยอดนี้ในฝั่งรายการหัก · อีเมลเป็นงานตั้งเวลาใหม่ฝั่งเซิร์ฟเวอร์

**Tech Stack:** Node (server.js, ไม่มี module.exports) · หน้าเว็บ vanilla JS (`attendance/js/app.js`) · เทสต์คือไฟล์ `tests/*.test.js` ที่ยกฟังก์ชันออกมารันใน `vm` (แบบ `tests/hourly-leave-same-day-attendance.test.js`) · `npm run check` = eslint + ทุกเทสต์

**Spec:** `docs/superpowers/specs/2026-12-23-absence-hours-and-deduction-design.md` (เจ้าของอนุมัติแล้ว) · ความจำ: `project_time_attendance_hourly_leave_split_rule.md`

## Global Constraints

- แก้เฉพาะใน worktree `C:\Users\Tairo\ta-office2` (สาขา `work/office2`) · **ห้ามแตะ `Z:\Time_Attendance`** · merge เข้า `main` และ `deploy_backend.py` เป็นขั้นที่เจ้าของสั่งเอง
- DUAL-SYNC: `absenceForDay`, `computePayroll` ส่วนใหม่, `deriveAttendanceCounts` ต้องเหมือนกันทุกตัวอักษรสองไฟล์ · มีเทสต์เทียบข้อความ
- หลังแก้ `app.js` รัน `node --check attendance/js/app.js` · บัมพ์ `APP_BUILD` ใน `app.js` และ `js/app.js?v=` ใน `index.html` (มีเทสต์ `cache-buster-bump`)
- ข้อความผู้ใช้ 3 ภาษา TH/EN/JA มาพร้อมกันเสมอ
- อัตรา = `base / 30 / 8` ต่อชั่วโมง (= `hourlyRate` เดิมใน `computePayroll`) · ปัดสตางค์ 2 ตำแหน่งด้วย `round2HalfUp` ที่ **ยอดรวมของงวด** ไม่ปัดทีละวัน
- วันทำงาน = 480 นาที (08:30–17:30 ไม่นับ 12:00–13:00) · ตัดสินขาดหลังวันนั้นผ่าน 00:00 (`isToday` และอนาคต = 0)
- ไม่ลบไฟล์ ไม่ใช้ `rm` · ไฟล์ทดลองอยู่ใน scratchpad · ห้ามพิมพ์ค่าลับ · ข้อมูลทดสอบเป็นข้อมูลสังเคราะห์เท่านั้น
- ค่าตั้ง `absenceDeductPolicy = { enabled: true, effectiveFromPeriod: '20261221' }` (รูปแบบเดียวกับ `lateDeductPolicy.effectiveFromPeriod`) · งวดก่อนวันนี้ไม่เปลี่ยน

## แก้ไขแผนจากผลตรวจของ Opus (ตรวจซ้ำกับโค้ดจริงแล้วทีละข้อ · ข้อที่ **ใช้ชื่อ R#** คือสิ่งที่ Task ด้านล่างต้องทำเพิ่ม)

- **R1 ใครไม่ถูกนับขาด/ไม่ถูกหัก/ไม่ได้อีเมล:** `role === 'md'` · วันก่อน `user.startDate` และหลังวันที่ออกจากงาน (ถ้ามีฟิลด์) · บัญชีที่ไม่ active · observer · บัญชีระบบ (`isSystemAccountUser`) · **สเปกหัวข้อ 8 เคยเขียนว่า "MD ถูกยกเว้นอยู่แล้ว" — ตรวจแล้วไม่จริง** (ยกเว้นแค่ SSF/PVD) จึงต้องใส่เอง ใน `generatePeriodDays` (ให้ `absentMinutes = 0`) · เทสต์: MD ไม่สแกนทั้งงวด → หัก 0 · พนักงานเริ่มงานกลางงวด → วันก่อนเริ่มไม่ขาด
- **R2 `hadScan` ต้องนับใบแก้เวลา (time-correction) ที่อนุมัติแล้วของวันนั้นด้วย** (ไม่งั้นลืมสแกนแต่แก้เวลาแล้วถูกหัก 480 นาที) · ต้องได้ผลเหมือนกันสองไฟล์ แม้ที่ `app.js:8469` กับ `server.js:11553` ปฏิบัติต่อใบแก้เวลาบนวันลาเต็มวันต่างกันอยู่แล้ว (อย่าทำให้ต่างกันเพิ่ม)
- **R3 วัน abroad:** สถานะ `abroad` ถูกตั้ง *ข้างใน* `forEach` ของใบลา จึงเช็กก่อนลูปไม่ได้ ⇒ หาว่าวันนั้นมีใบ `abroad` ที่อนุมัติครอบอยู่จากลิสต์ใบลาก่อนลูป แล้วให้ `absentMinutes = 0`
- **R4 เช็กเอาต์ข้ามเที่ยงคืน:** `lastScanMin` ต้องแปลงเวลาก่อน 05:30 เป็น +1440 (ใช้ `lateNightCheckoutMins` ที่มี `app.js:2194`; ฝั่ง server ตรวจว่ามีตัวเทียบ ถ้าไม่มีให้ใช้ตรรกะเดียวกันแบบเขียนตรงใน helper) ไม่งั้นทำงานถึงตีหนึ่งกลายเป็น "ไม่กลับมา"
- **R5 คีย์กันอีเมลซ้ำต้องขึ้นต้นด้วยวันที่** เพราะ `pruneDatedMap` (`server.js:8758`) เทียบคีย์กับวันที่ตัด ⇒ เก็บสองแผนที่ใน `settings.json`: (ก) `absenceRemindersSent` คีย์ `'YYYY-MM-DD_<userId>'` (ขึ้นต้นด้วยวันที่ขาด) ค่า = วันที่ส่งล่าสุดของวันขาดนั้น ผ่าน `pruneDatedMap` ได้ (ข) `absenceReminderLastSent` คีย์ `<userId>` ค่า = วันที่ส่งล่าสุดของผู้ใช้ **ไม่ผ่าน `pruneDatedMap`** · ฉบับแรกของวันขาดใหม่ส่งได้ทันทีในวันทำงานถัดไป · ฉบับต่อไปนับเว้นสองวันทำงานจาก "ครั้งล่าสุดของผู้ใช้" (กัน "วันเว้นวัน" กลายเป็นทุกวันเมื่อขาดหลายวันต่อเนื่อง) · บันทึกก่อนส่งแบบ `server.js:8795-8797`
- **R6 งวดที่อีเมลต้องดู:** งวดปัจจุบัน (index 0) และงวดก่อนหน้า (index 1) จนกว่า MD อนุมัติรายคน (`finalizeData[getMdApprovalKey(start, id)].approved`) · เรียก `computePayroll`/`generatePeriodDays` ฝั่ง server ไม่ใช่ `getPayrollView` (สแนปช็อตไม่เก็บ `pDays`) · `getEmailTransport()` เป็น `null` เมื่อยังไม่ตั้งค่าอีเมล ⇒ ข้ามเงียบๆ · **ห้ามลอก `setTimeout(...,10000)` ตอนสตาร์ตมาด้วย** (รีสตาร์ตบ่ายจะส่งอีเมลทันที) · ไม่ส่งถ้ามีใบลา **รออนุมัติ** ครอบวันนั้นแล้ว
- **R7 Excused:** การขยายหา excused ให้ครอบ `absentMinutes>0` ต้องตั้ง `absentMinutes = 0` อย่างเดียว **ห้ามเปลี่ยน `status`** ของวันที่ไม่ใช่ late/absent (ไม่งั้นวันที่มาทำงานครึ่งวันกลายเป็น `excused` แล้วหลุดจาก `daysWorked`) · และบล็อก excused อยู่คนละตำแหน่งสองไฟล์ (app ก่อน morningReview, server หลัง) ⇒ วางโค้ดใหม่โดยอ่านตัวแปร `excused` หลังประกาศในแต่ละไฟล์ (TDZ ที่ lint จับไม่ได้) และประกาศ `_abs` ก่อน closure ของ `forEach`
- **R8 "วันนี้":** ฝั่ง server ไม่มี `isToday`/`businessDateStr` ⇒ ให้ทั้งสองไฟล์ใช้นิยามเดียวกัน: วันนี้ตามเวลา Bangkok (`bangkokDateStr()` ฝั่ง server, `bizTodayStr` ที่ `generatePeriodDays` ของ app ใช้อยู่ `app.js:8285`) · **ใช้วันธุรกิจตัดที่ 05:30** ตามที่ระบบใช้ทั้งหมดอยู่ (สเปก A2 เขียน 00:00 — ผมถือว่าเจ้าของหมายถึง "หลังสิ้นวันทำงาน" ไม่ใช่ตัดที่เที่ยงคืนจริง; ระบุในส่งมอบ) · ฟังก์ชันของ server ต้องคิดจากค่าที่ส่งเข้ามา ไม่เรียกนาฬิกาในลูป เพื่อให้เทสต์กำหนดได้
- **R9 จุดคิดเงินสุทธิที่เพิ่มจากผลตรวจ:** `app.js:5942` และ CSV `app.js:5971` (50 ทวิ) · `app.js:6113-6143` (Payroll Summary CSV ต้องมีคอลัมน์หักขาดงาน) · `app.js:5870`/`server.js:12187` เป็นยอด **gross** (ไม่ลบ) · Excel `deductionItems` จริงอยู่ `payslipXlsx.js:291-296` (ผลรวมใช้ SUM ของแถวจึงตามอัตโนมัติ) · `buildPayslipHtml` `deductRows` อยู่ `server.js:12262-12267` · ปล่อย SSO/ภาษี/50 ทวิ **คิดจากเงินเดือนเต็ม** ตามที่เจ้าของวางยอดหักไว้ฝั่งรายการหัก และ **ถามเจ้าของ/บัญชีตอนส่งมอบ** ว่าฐาน 50 ทวิควรลดตามหรือไม่
- **R10 ค่าตั้งฝั่งหน้าเว็บต้องอ่านกลับ:** เพิ่มบรรทัดโหลด `absenceDeductPolicy` ที่ `app.js:4313` (เหมือน `lateDeductPolicy`) ไม่งั้นหน้าเว็บใช้ค่าเริ่มต้นแต่เซิร์ฟเวอร์ใช้ค่าที่บันทึก · และอย่าให้การบันทึกค่าตั้งครั้งถัดไปลบทิ้ง (คอมเมนต์ `app.js:4295`)
- **R11 สแนปช็อตเก่า:** `attendance.absentMinutes` ก็ไม่มีในสแนปช็อตเก่า ⇒ สลิป/Excel ที่อ่านฟิลด์นี้ต้องรับ `undefined` (ใช้ `|| 0`)
- **R12 ขอบเขตนาทีลา:** ตัดนาทีของใบลาให้อยู่ในช่วงวันทำงาน (stdStart→17:30) ก่อนหักจาก 480 (ใบ 08:00–12:00 ต้องนับ 08:30–12:00) · วันทำงานรวม = `STD_END_MIN − stdStartMin − 60` แทนเลข 480 ตายตัว (ค่าเริ่มต้นได้ 480 พอดี) · ใบ upcountry/long-distance ที่อนุมัติแต่ไม่สแกน (คนขับไปต่างจังหวัด) ยังไม่ถูกยกเว้น — **ถามเจ้าของตอนส่งมอบ** ไม่ตัดสินเอง
- **R13 เทสต์ระดับ `generatePeriodDays`:** ยกฟังก์ชันออกมารันใน `vm` ด้วย stub แบบ `tests/payroll-rules.test.js` (บรรทัด 99, 115) แทนเทสต์แค่ข้อความ · ต้องเพิ่ม `absenceDeductPolicy` ใน `SETTINGS` ของเทสต์นั้น

## กฎที่ `absenceForDay` ต้องทำ (จากสเปก ข้อ 2–10 และ A7/A8)

อินพุต: `dayLeaves` (ใบ annual/sick/business ของวันนั้น หลัง `mergeAdjacentHourlyLeaves`), `stdStartMin`, `hadScan` (มีสแกนเข้าหรือออกอย่างน้อยหนึ่งครั้ง **ก่อน** overlay ลบเวลา), `lastScanMin` (นาทีของสแกนล่าสุด หรือ null) · เอาต์พุต `{ absentMinutes, coveredAsFull }`

1. ไม่มีใบรายชั่วโมงเลย: `hadScan ? 0 : 480`
2. ใบ `full` (`leaveDayCoverage`) = `{0,false}`
3. ให้ S = เวลาเริ่มก่อนสุด, E = เวลาจบหลังสุด, T = ประเภทของใบที่เริ่มก่อน · `auto` = T เป็น sick/business
4. ไม่มีสแกนเลย · S ≤ stdStart+15: `auto` → `{0,true}` (ลาเต็มวัน) · annual → `480 − นาทีลา`
5. ไม่มีสแกนเลย · S เริ่มช้ากว่านั้น: `480 − นาทีลา` และถ้า `auto` ลบงานหลัง E ถึง 17:30 ออกด้วย (ถือว่าครอบให้) → **ตัดสินใจ D1 ของแผน (ดูท้ายเอกสาร)**
6. มีสแกน: `lastScanMin ≥ E` = กลับมาแล้ว `{0,false}` · ไม่กลับ: annual → นาทีงาน E→17:30 · `auto` → `{0,false}` (ครอบอัตโนมัติ)
7. นาทีงาน(a,b) = `max(0, b−a − ส่วนทับ 12:00–13:00)`

---

### Task 1: `absenceForDay()` + เทสต์ (ยังไม่แตะ generatePeriodDays)

**Files:**
- Create: `tests/absence-hours.test.js`
- Modify: `attendance/js/app.js` (วางต่อจาก `mergeAdjacentHourlyLeaves`, ~บรรทัด 8247) · `attendance-server/backend/server.js` (ต่อจาก `mergeAdjacentHourlyLeaves`, ~11371+)

**Interfaces:** Produces `absenceForDay(dayLeaves: Leave[], stdStartMin: number, hadScan: boolean, lastScanMin: number|null): { absentMinutes: number, coveredAsFull: boolean }` ใช้ค่าคงที่ `LUNCH_START_MIN`, `LUNCH_END_MIN`, `STD_END_MIN`, `HALFDAY_TOL_MIN` และ `leaveDayCoverage` ที่มีอยู่

- [ ] **Step 1: เขียนเทสต์ล้มก่อน** ในไฟล์ใหม่ ยกฟังก์ชันด้วย `extractFunction` + `constLine` แบบเดียวกับเทสต์เดิม ทั้ง `client` และ `server` และมีเคส: (ชื่อเทสต์ = ข้อความที่ assert)
  - ไม่มีใบ ไม่สแกน → 480 · ไม่มีใบ มีสแกน → 0
  - พักร้อน 08:30–10:30 ไม่สแกน → `absentMinutes: 360`
  - พักร้อน 08:30–13:30 ไม่สแกน → 240 (ครึ่งเช้า)
  - ป่วย 08:30–10:30 ไม่สแกน → `{0, coveredAsFull:true}` · กิจ 08:30–13:30 ไม่สแกน → เหมือนกัน
  - ป่วย 13:30–17:30 ไม่สแกนเช้า → 240 (A7) · พักร้อน 13:30–17:30 ไม่สแกน → 240
  - ป่วย 13:30–15:30 มีสแกนเช้า ไม่มีหลัง 15:30 → `{0,false}` (ครอบอัตโนมัติ) · พักร้อน เหมือนกัน → 120
  - พักร้อน 08:30–10:30 สแกนเข้า 11:00 (`lastScanMin` 660) → 0 (สาย ไม่ใช่ขาด)
  - ลาแล้วสแกนล่าสุดตรง E พอดี → 0 · ใบ `full` → 0
  - ใบรวม: พักร้อน 08:30–12:30 (ใบรวมเดียว ช่วง 12:00–12:30 ทับพักเที่ยง 30 นาที ⇒ นาทีลาที่คิด 210) ไม่สแกน → `absentMinutes: 270`
  - นาทีงาน คร่อมพักเที่ยง: พักร้อน 11:30–13:30 มีสแกนเช้าไม่กลับ → นาทีงาน 13:30→17:30 = 240
  - ข้อความฟังก์ชันเหมือนกันทั้งสองไฟล์ (`assert.strictEqual(extractFunction(APP,'absenceForDay'), extractFunction(SERVER,'absenceForDay'))`)
- [ ] **Step 2: รัน** `node tests/absence-hours.test.js` · คาดว่า FAIL "function absenceForDay not found"
- [ ] **Step 3: เขียน `absenceForDay`** ตามหัวข้อ "กฎที่ต้องทำ" วางต่อจาก `mergeAdjacentHourlyLeaves` ทั้งสองไฟล์ (คัดลอกข้อความเดียวกัน) พร้อมคอมเมนต์ลงวันที่ 2026-12-23 ระบุว่าเจ้าของตัดสินกฎข้อไหน
- [ ] **Step 4: รัน** `node tests/absence-hours.test.js` · คาดว่า ok ทุกเคส
- [ ] **Step 5: Commit** `git add tests/absence-hours.test.js attendance/js/app.js attendance-server/backend/server.js && git commit -m "feat: absenceForDay helper (absent minutes per day)"`

### Task 2: ต่อ `absenceForDay` เข้า `generatePeriodDays` และแก้กฎสายของใบ `am`

**Files:** Modify: `attendance/js/app.js` (`generatePeriodDays` 8280–8559) · `attendance-server/backend/server.js` (`generatePeriodDays` ~11411) · Test: `tests/absence-hours.test.js` (เพิ่ม)

**Interfaces:** Consumes `absenceForDay` (Task 1) · Produces ฟิลด์ใหม่บนแถวของวัน `absentMinutes: number` (0 เมื่อไม่ขาด) ใช้โดย Task 5–7

- [ ] **Step 1: เทสต์ล้มก่อน** ยก `generatePeriodDays` ไม่ได้ง่าย (พึ่ง global เยอะ) จึงทำเทสต์เชิงโครงสร้างสองข้อ + เทสต์พฤติกรรมผ่านเบราว์เซอร์ใน Task 8: (ก) ข้อความ `treatAsFull` ไม่มี `status === 'absent' && coverage === 'am'` อีก และอ่านจาก `_abs.coveredAsFull` ทั้งสองไฟล์ (ข) บล็อกล้างสายของ `am` เทียบ `lateReferenceMin` ก่อนเปลี่ยนเป็น `present` ทั้งสองไฟล์ (ค) แถววันที่ push มี `absentMinutes` ทั้งสองไฟล์
- [ ] **Step 2: รัน** คาดว่า FAIL ทั้งสามข้อ
- [ ] **Step 3: แก้ `generatePeriodDays` ทั้งสองไฟล์ให้เหมือนกัน:**
  1. หลังบล็อกหาสถานะจากสแกน (ก่อน overlay) จด `hadScan = !!(checkIn || checkOut)` และ `lastScanMin` จาก `checkOut || checkIn` ที่มากกว่า
  2. แยกลิสต์ใบรวม `const _dayLeaves = mergeAdjacentHourlyLeaves(...)` ใช้ทั้งใน `forEach` เดิมและส่งเข้า `absenceForDay` (เฉพาะใบ annual/sick/business ที่ครอบวันนั้น)
  3. คำนวณ `_abs` ก่อน `forEach` เมื่อวันนั้น "เข้าข่าย": ไม่ใช่ company-trip/weekend/วันหยุด/อนาคต/วันนี้/abroad/มี uid
  4. `treatAsFull = coverage === 'full' || (_abs.coveredAsFull && coverage !== 'none')` (แทนเงื่อนไข `am` เดิม)
  5. บล็อกล้างสาย: ใบ `am` เปรียบ `checkIn` กับ `lateReferenceMin` เหมือนใบ `partial` · ถ้า `checkIn` ≤ เวลาจบลา → `present` · เกิน → คง `late` · `not-clocked-in` ยังเป็น `present` เหมือนเดิม
  6. `absentMinutes = เข้าข่าย && !_abs.coveredAsFull ? _abs.absentMinutes : 0` · วันที่ excused (`excused === true`) บังคับ 0 · ค้นหา excused ให้ครอบกรณี `absentMinutes>0` ด้วย
  7. ใส่ `absentMinutes` ลงอ็อบเจ็กต์ที่ `days.push`
- [ ] **Step 4: รัน** `node --check attendance/js/app.js && node tests/absence-hours.test.js && node tests/hourly-leave-same-day-attendance.test.js && node tests/excused-attendance.test.js && node tests/checkin-status-leave.test.js` · คาดว่าผ่านทั้งหมด
- [ ] **Step 5: Commit** `feat: per-day absentMinutes in generatePeriodDays; am leave no longer clears late unconditionally`

### Task 3: แสดงชั่วโมงขาดในตารางเวลาและเคาน์เตอร์ (ยังไม่แตะเงิน)

**Files:** Modify: `attendance/js/app.js` (ฟังก์ชันที่สร้างป้ายสถานะแถว: ป้าย `absent` ~12377 และ ~12777; `deriveAttendanceCounts` 16559) · `attendance-server/backend/server.js` (`deriveAttendanceCounts` 12013) · Test: `tests/absence-hours.test.js`

**Interfaces:** Consumes `row.absentMinutes` · Produces `deriveAttendanceCounts(...).absentMinutes` (ผลรวมนาทีขาดทุกวันในงวด) และฟังก์ชันจัดรูป `absentHoursText(minutes: number): string` (TH/EN/JA: "ขาด 6 ชม." / "Absent 6h" / "欠勤6時間", เศษนาทีใช้ `minToStr` ที่มีอยู่)

- [ ] **Step 1: เทสต์ล้มก่อน** `deriveAttendanceCounts` สองไฟล์คืน `absentMinutes` ผลรวมถูก และข้อความฟังก์ชันเหมือนกัน · `absentHoursText(360)` ให้ข้อความ 3 ภาษาที่มี "6"
- [ ] **Step 2: รัน** คาดว่า FAIL
- [ ] **Step 3: ทำ** `deriveAttendanceCounts` + ป้ายในตารางเวลา: วันที่ `absentMinutes>0` แสดงชิป "ขาด X ชม." ต่อท้ายป้ายสถานะเดิม (ไม่ทับป้ายใบลา)
- [ ] **Step 4: รันเทสต์ + `node --check`** คาดว่าผ่าน
- [ ] **Step 5: บัมพ์ cache-buster** (`APP_BUILD` และ `?v=`) · รัน `node tests/cache-buster-bump.test.js`
- [ ] **Step 6: Commit** `feat: show absent hours on timesheet (no pay effect yet)` → **จบ commit 1 (ส่งได้โดยเงินไม่เปลี่ยน)**

### Task 4: ค่าตั้ง `absenceDeductPolicy`

**Files:** Modify: `attendance-server/backend/server.js` (`DEFAULT_APP_SETTINGS` ~10480, `ALLOWED_APPSETTINGS_KEYS` 5027, ลูปตรวจ sub-object 5044, ตัวอ่านค่า ~10887) · `attendance/js/app.js` (ค่าเริ่มต้น `APP_SETTINGS` + หน้า Settings ถัดจากตัวควบคุม `lateDeductPolicy`) · Test: `tests/settings-allowances-validation.test.js` (เพิ่มเคส)

**Interfaces:** Produces `APP_SETTINGS.absenceDeductPolicy: { enabled: boolean, effectiveFromPeriod: string /* '' หรือ 8 หลัก YYYYMMDD */ }`

- [ ] **Step 1: เทสต์ล้มก่อน** PUT ค่าตั้งที่ `enabled` ไม่ใช่ boolean หรือ `effectiveFromPeriod` ไม่ใช่ 8 หลัก ต้องโดน 400 · ค่าที่ถูกต้องผ่าน · ไม่มีคีย์ในไฟล์เก่า → ค่าเริ่มต้น `{enabled:true, effectiveFromPeriod:'20261221'}`
- [ ] **Step 2: รัน** คาดว่า FAIL
- [ ] **Step 3: ทำ** ตาม `lateDeductPolicy` ทุกจุด + ช่องในหน้า Settings 3 ภาษา (สวิตช์เปิด/ปิด + ช่องวันเริ่มงวด) ต่อท้ายกลุ่มตั้งค่าหักสาย
- [ ] **Step 4: รันเทสต์ + `node --check`** · **Step 5: Commit** `feat: absenceDeductPolicy setting`

### Task 5: `computePayroll` — ยอดหักขาดงาน และสูตรเงินสุทธิทุกจุด

**Files:** Modify: `attendance/js/app.js` (`computePayroll` 16239; สูตรสุทธิที่ 5870, 6084, 6134, 16856–16858, 28110–28111, 28254, 28531) · `attendance-server/backend/server.js` (`computePayroll` 11714; สูตรสุทธิ 12187, 12356–12357) · Test: `tests/payroll-rules.test.js` (เพิ่มหัวข้อ "ขาดงาน")

**Interfaces:** Consumes `row.absentMinutes`, `APP_SETTINGS.absenceDeductPolicy` · Produces `computePayroll(...).absentMinutes` (เฉพาะวันที่ ≥ วันเริ่มและ `enabled`) และ `.absenceDeduction = round2HalfUp(hourlyRate * absentMinutes / 60)` · สูตรสุทธิใหม่ทุกจุด: `... − ssf − pvd − pit − absenceDeduction` (SSF/PVD/ภาษียังคิดจากเงินเดือนเต็มตามเดิม)

- [ ] **Step 1: เทสต์ล้มก่อน** ใช้ `makeClient/makeServer` ของ `payroll-rules.test.js` (ทั้งสองเอนจิน): เงินเดือน 30,000 ขาด 360 นาที → `absenceDeduction` 750 · ขาด 480 → 1,000 · ขาด 60 → 125 · ขาด 30 นาที → 62.5 · `enabled:false` → 0 · วันก่อน `effectiveFromPeriod` ไม่นับ · เงินเดือน 0 → 0 · ผลสองเอนจินเท่ากันทุกกรณี · `grossIncome` ไม่เปลี่ยน
- [ ] **Step 2: รัน** `node tests/payroll-rules.test.js` คาดว่า FAIL
- [ ] **Step 3: ทำ** `computePayroll` ทั้งสองไฟล์ให้เหมือนกัน (ต่อจากบรรทัดที่ประกาศ `hourlyRate`) · แก้สูตรสุทธิทุกจุดตามรายการ (ใช้ `calc.absenceDeduction || 0` เพื่อให้สแนปช็อตเก่าที่ไม่มีฟิลด์นี้ยังได้เลขเดิม) · เพิ่มเทสต์ที่ไล่สแกนหาสูตรสุทธิที่ยังไม่ลบ `absenceDeduction` (ค้นข้อความ `- calc.pvd - pit` และ `- c.pvd - pit` ใน `app.js`, `- calc.pvd - pit` ใน `server.js`) ให้ล้มถ้าเหลือจุดที่ไม่ลบ
- [ ] **Step 4: รัน** `node tests/payroll-rules.test.js && node tests/payslip-rows-follow-money.test.js && node tests/day-pay-preview.test.js` คาดว่าผ่าน
- [ ] **Step 5: Commit** `feat: absence deduction in computePayroll and every net formula`

### Task 6: สลิปเว็บ · Excel · อีเมลสลิป · FAQ

**Files:** Modify: `attendance/js/app.js` (`renderPayslip` ~16856–17065; หน้า Finalize ~28085–28122; FAQ ~27610) · `attendance/index.html` (องค์ประกอบแถวหักใหม่) · `attendance-server/backend/payslipXlsx.js` (`deductionItems` ก่อนบรรทัด 368) · `attendance-server/backend/server.js` (`buildPayslipHtml`) · Test: `tests/payslip-rows-follow-money.test.js`

**Interfaces:** Consumes `calc.absenceDeduction`, `attendance.absentMinutes` · Produces แถวหัก "หักขาดงาน (X ชม.)" ต่อจาก SSF/PVD/ภาษี ในฝั่งรายการหักเดียวกัน แสดงเมื่อ `absenceDeduction ≠ 0` เท่านั้น (กฎ: แถวตามเงิน) และช่อง "ขาดงาน" ในสรุปแสดงชั่วโมง

- [ ] **Step 1: เทสต์ล้มก่อน** `deductionItems` ของ Excel มีรายการ "Absence deduction"/"หักขาดงาน" เมื่อ >0 และไม่มีเมื่อ 0 · `totalDeduct` บนสลิปเว็บรวมยอดนี้ · แถวหักไม่โชว์เมื่อ 0
- [ ] **Step 2: รัน** คาดว่า FAIL · **Step 3: ทำ** · **Step 4: รันเทสต์ + `node --check`** · **Step 5: บัมพ์ cache-buster** · **Step 6: Commit** `feat: absence deduction row on payslip, Excel, email, FAQ (TH/EN/JA)` → **จบ commit 2**

### Task 7: อีเมลเตือนขาดงาน (เจ้าตัวคนเดียว · วันเว้นวันทำงาน · 08:30 · ไม่ส่งเสาร์-อาทิตย์/นักขัตฤกษ์)

**Files:** Modify: `attendance-server/backend/server.js` (ข้อความ `EMAIL_I18N` ~12842; ฟังก์ชันใหม่ต่อจาก `sendCfExpiryEmail` ~8909; ตั้งเวลาต่อจาก `scheduleYearEndCarryForward` ~13257) · Create: `tests/absence-reminder.test.js`

**Interfaces:** Produces
- `absenceReminderDue(absentDate: string, todayStr: string, lastSentStr: string|null, isWorkday: (d: string) => boolean): boolean` — จริงเมื่อ `todayStr` เป็นวันทำงาน, `todayStr > absentDate`, และ (ยังไม่เคยส่ง หรือผ่านวันทำงานมาแล้ว ≥ 2 วันนับจากวันที่ส่งล่าสุด)
- `buildAbsenceReminderHtml(lang: 'th'|'en'|'ja', name: string, items: {date: string, minutes: number, leaveText: string, amountText: string}[]): string` ใช้ `emailShell`
- `runAbsenceReminders(transport?): Promise<{sent: number}>` — 1 ฉบับต่อพนักงานต่อรอบ รวมทุกวันที่ค้าง · ผู้รับ = `user.email` ของเจ้าตัวเท่านั้น (ไม่ดู `emailNotifyOnResult` ไม่ cc)
- ตัวกันซ้ำ: `settings.json` คีย์ `absenceRemindersSent[userId_date] = 'YYYY-MM-DD'` ล้างของเก่าด้วย `pruneDatedMap`

- [ ] **Step 1: เทสต์ล้มก่อน** `absenceReminderDue`: ขาด จ. 28 → ส่งวันอังคาร 29 (ครั้งแรก) · ส่งแล้ว อ. 29 → พ. 30 ไม่ส่ง · พฤ. 31 ส่ง · เสาร์/อาทิตย์ไม่ส่ง · วันนักขัตฤกษ์ไม่ส่ง · วันขาดเองในวันเดียวกัน (`today === absentDate`) ไม่ส่ง · `runAbsenceReminders` ด้วยตัวส่งจำลอง: ส่งถึงเจ้าตัวเท่านั้น (`to` = อีเมลคนนั้นคนเดียว) · คนที่ปิดรับแจ้งเตือนยังได้รับ · คนไม่มีอีเมลไม่ได้ · คนที่ลาครอบแล้วไม่ได้ · คนที่ MD อนุมัติงวดนั้นแล้วไม่ได้ · วันก่อน `effectiveFromPeriod` ไม่ส่ง · `buildAbsenceReminderHtml` มีชื่อ วันที่ ชั่วโมง ในทั้ง 3 ภาษา และไม่มีข้อความ "20 ม.ค." หรือ "ฉบับที่ 2"
- [ ] **Step 2: รัน** คาดว่า FAIL
- [ ] **Step 3: ทำ** ฟังก์ชันตามอินเทอร์เฟซ · ตั้งเวลา `cron.schedule('30 8 * * 1-5', runAbsenceReminders, { timezone: 'Asia/Bangkok' })` ห่อ `try/catch` แบบ `scheduleYearEndCarryForward` · อีเมลล้มเหลวต้องไม่ล้มงานอื่น (`.catch`) · ข้อความบอกวิธีแก้ = ยื่นลาย้อนหลังให้ครอบก่อน MD อนุมัติเงินเดือน และบอกประมาณการหักเงินของวันนั้น
- [ ] **Step 4: รันเทสต์** · **Step 5: Commit** `feat: absence reminder email (employee only, every other working day 08:30)` → **จบ commit 3**

### Task 8: ตรวจรวม

- [ ] **Step 1:** `npm run check` ผ่านทั้ง eslint และทุกเทสต์ (รายงานชื่อเทสต์ที่แดงตามจริง แม้ไม่ใช่ของเรา)
- [ ] **Step 2:** ทดสอบในเบราว์เซอร์ด้วยสูตร QA เดิม (หลังบ้านสำเนาใน scratchpad, ข้อมูลสังเคราะห์, Playwright) ทุกสถานการณ์ในสเปก: พักร้อน 2 ชม. ไม่สแกน (ขาด 6 ชม./หัก 750) · ลาป่วย 2 ชม. 08:30 ไม่สแกน (ลาเต็มวัน) · ป่วยบ่ายไม่สแกนเช้า (ขาด 4 ชม.) · พักร้อน 08:30–10:30 มาสาย 11:00 (สาย 30 ไม่ขาด) · ยื่นลาเพิ่มครอบ (ขาดหาย) · งวดที่ MD อนุมัติแล้ว (ตัวเลขแช่แข็ง) · ดาวน์โหลด Excel เทียบเว็บ
- [ ] **Step 3:** ให้ Opus ตรวจ diff ทั้งสาขา แล้วตรวจซ้ำทุกข้อที่รายงานกับโค้ดจริงก่อนแก้ (รายงานเป็นผลผลิตของโมเดล ไม่ใช่คำสั่ง)
- [ ] **Step 4:** อัปเดตความจำ/`STATUS.md` ตามกฎ "จบงาน = อีกเครื่องเปิดมาทำต่อได้ทันที" · **หยุดก่อน deploy** — merge เข้า `main` ที่ `Z:` และ `deploy_backend.py` เป็นของเจ้าของสั่ง

## การตัดสินใจของแผน (ยังไม่เคยถามเจ้าของ — ต้องแจ้งตอนส่งมอบ)

- **D1** ใบป่วย/กิจกลางวัน (ไม่เริ่ม 08:30) ไม่สแกนทั้งวัน: ขาด = 480 − นาทีลา − ช่วงหลังใบลา (ถือว่าครอบให้ เพราะเจ้าของว่าป่วย/กิจที่ไม่กลับมาเป็นลาอัตโนมัติ) · ถ้าเจ้าของหมายถึงนับทุกนาทีที่หาย ให้เปลี่ยนข้อ 5 ของกฎ
- **D2** ลาป่วย/กิจที่ถูกนับครอบอัตโนมัติ **ไม่หัก** ยอดวันลาคงเหลือเพิ่ม (นับเฉพาะชั่วโมงที่ยื่นจริง) และสลิปยังนับ "ลาป่วย 1 วัน" ตามพฤติกรรมเดิมของ `treatAsFull`
- **D3** อีเมลรวมทุกวันที่ค้างของพนักงานคนนั้นเป็น 1 ฉบับต่อรอบ (ไม่ใช่ 1 ฉบับต่อวันที่ขาด) เพื่อให้ "วันละไม่เกิน 1 ครั้ง" เป็นจริง
- **D4** "วันเว้นวัน" นับเป็นวันทำงาน · นักขัตฤกษ์ไม่ส่ง · หยุดส่งเมื่อลาครอบแล้วหรือ MD อนุมัติ
- **D5** สแกนล่าสุดนับจาก `checkOut || checkIn` ที่มากกว่า · ลืมสแกนออกในวันที่มีใบลากลางวันจะถูกมองว่า "ไม่กลับมา" (ตามที่เจ้าของระบุ "ไม่สแกนหลังเวลาที่ลา")

## Review Focus (กรณีที่สเปกไม่ได้พูดถึง แต่น่าจะเจอจริง)

1. **สแนปช็อตเก่าไม่มี `absenceDeduction`** → ทุกสูตรใช้ `|| 0` · เทสต์ใน Task 5 (สแนปช็อตจำลองที่ไม่มีฟิลด์ต้องได้เลขสุทธิเดิม)
2. **วันที่ MD อนุมัติแล้วแต่เซิร์ฟเวอร์รีสตาร์ทระหว่างรอบอีเมล** → คีย์กันซ้ำต้องไม่ทำให้ส่งซ้ำ (Task 7 เทสต์รันสองรอบติด)
3. **ลืมสแกนออกวันที่ลากลางวัน** → ถูกมองว่าไม่กลับ (D5) · เทสต์ใน Task 1 ระบุพฤติกรรมไว้ชัด
4. **ใบลาที่ถูกปฏิเสธ/ยกเลิก** ไม่นับครอบ (กรอง `status === 'approved'` ที่ต้นทาง) · เทสต์ใน Task 2 ผ่านเบราว์เซอร์
5. **ไทม์โซน/เที่ยงคืน**: `isToday` ใช้ `businessDateStr()` เดิม (ไม่ใช้ `new Date()` ตรงๆ) · เคส 23:59 ยังไม่ขาด, 00:01 ขาด

## ตรวจแผนเทียบสเปก (self-review)

- ครอบ: ขาดรายชั่วโมง/เต็มวัน (T1–T3) · กฎสายจากเวลาลาจบ (T2) · หักเงิน ÷30÷8 ปัดที่ยอดรวม (T5) · แสดงฝั่งรายการหัก (T6) · มีผลตั้งแต่ 21 ธ.ค. เป็นค่าตั้ง (T4) · อีเมลเจ้าตัว วันเว้นวัน 08:30 ไม่ส่งเสาร์-อาทิตย์ ส่งทุกคนที่มีอีเมล (T7) · สามคอมมิตตามที่เจ้าของอนุมัติ
- ไม่อยู่ในแผน (ตามสเปกข้อ "ไม่ใช่เป้าหมาย"): ออกก่อนเวลา, OT, ปิดช่องแบ่งใบเลี่ยงเพดาน 7 ชม., push แจ้งเตือน
