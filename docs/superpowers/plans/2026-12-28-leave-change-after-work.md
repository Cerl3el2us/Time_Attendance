# Leave Change After Work Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** เปลี่ยนวันลาเต็มวันที่อนุมัติแล้วเป็นลารายชั่วโมง เมื่อถึงวันลาแล้ว

**Architecture:** คำขอเปลี่ยน = ใบลารายชั่วโมงประเภทเดิมที่มี `replacesLeaveId` ใช้สายอนุมัติ การ์ดอนุมัติ และอีเมลเดิม
ระหว่างรอคิดเป็น 0 นาที เมื่ออนุมัติจึงตัดวันนั้นออกจากใบเดิม

**Tech Stack:** `server.js` (Node), `app.js`, `index.html`

**Spec:** docs/superpowers/specs/2026-12-28-leave-change-after-work-design.md

## Global Constraints

- ประเภท: `annual`, `sick`, `business` · วันตั้งแต่ `LEAVE_CHANGE_FROM = '2026-12-28'`
- ไม่อนุมัติ/ปฏิเสธ/ไม่ตอบ: ใบเดิมไม่เปลี่ยน
- DUAL-SYNC app.js/server.js · ข้อความ TH/EN/JA · คอมเมนต์ลงวันที่และผู้ตัดสิน
- ห้าม merge เข้า main ก่อนเจ้าของสั่ง

## Review Focus

- ใบเดิมถูกยกเลิก/เปลี่ยนระหว่างรออนุมัติ → อนุมัติต้องถูกปฏิเสธ (409)
- ใบหลายวันคร่อมเสาร์อาทิตย์ → ส่วนที่ไม่มีวันทำงานต้องไม่กลายเป็นใบ `days:0`
- ยื่นสองคำขอวันเดียวกัน → ใบที่สองถูกปฏิเสธ
- พักร้อนเหลือ 0 → ยังเปลี่ยนได้ (เป็นการคืนโควตา)
- ส่ง `replacesLeaveId` ของคนอื่น → ปฏิเสธ

### Task 1: หลังบ้าน

**Files:** Modify `attendance-server/backend/server.js` · Test `tests/leave-change.test.js`

**Interfaces (Produces):**
- `leaveChangeError(leaves, req, today) -> string|null` (req = {userId,type,dateFrom,dateTo,hourlyStart,hourlyEnd,replacesLeaveId}; คืนรหัส `bad-original|not-full-day|bad-date|not-hourly|duplicate`)
- `applyLeaveChange(leaves, changeId, byName, atIso) -> boolean` แก้อาร์เรย์ในที่ · false = ใบเดิมใช้ไม่ได้แล้ว
- `leaveMinutesOf` คืน 0 เมื่อมี `replacesLeaveId`
- ฟิลด์: คำขอ `replacesLeaveId` → หลังอนุมัติเป็น `changedFromLeaveId` · ใบเดิม `noWorkDates[]`, `changeAskedDates[]`
- `POST /api/leaves/:id/stayed-away {date}` เจ้าของใบเท่านั้น

- [ ] เทสต์: วันเดียว (ใบเดิม `cancelled`+`cancelledWith`=id คำขอ), หลายวันเปลี่ยนวันกลาง (สามส่วน วันรวมถูก), วันแรก, วันสุดท้าย, ส่วนคร่อมเสาร์อาทิตย์, ใบเดิมไม่ approved → false, ทุกรหัสของ `leaveChangeError`, นาทีของคำขอค้าง = 0
- [ ] รันให้แดง → เขียนโค้ด → POST (ตรวจ, ข้าม balance, ใบเดิมไม่นับทับ), PUT อนุมัติ (apply, 409 `change-stale`, refresh carry-forward), PUT เจ้าของแก้คำขอ = 409 → เขียว → commit

### Task 2: หน้าเว็บ

**Files:** Modify `attendance/js/app.js`, `attendance/index.html` · Test `tests/leave-change.test.js`

**Interfaces (Produces):** `leaveChangeCandidates(leaves, log, userId, today) -> [{leaveId,type,date,checkIn,checkOut}]` (log = attendanceLog)

- [ ] เทสต์ candidates: มีสแกน → ขึ้น · ไม่มีสแกน/คนอื่น/รายชั่วโมง/ตอบแล้ว/มีคำขอค้างหรือถูกปฏิเสธ/ก่อน `LEAVE_CHANGE_FROM` → ไม่ขึ้น
- [ ] `leaveRecordMinutes` คืน 0 เมื่อมี `replacesLeaveId`
- [ ] การ์ด `#leave-change-cards` บนหน้า checkin, modal ครึ่งเช้า/บ่าย/ระบุเอง (ค่าเดียวกับ `setHalfDayLeave`), ปุ่มในรายการใบลา, ป้าย "เปลี่ยนจากลาเต็มวัน" บนการ์ดอนุมัติ · commit

### Task 3: แจ้งเตือนและ Finalize

- [ ] ชั่วโมงงานเดิม (`runHourlyLeaveJobs`) ส่ง kind `leave-change-ask` ครั้งเดียวต่อวันลา ตั้งแต่ 09:00 ของวันถัดไป; เพิ่ม kind ในรายการและตัวแสดงผล 3 ภาษา
- [ ] หน้า Finalize เตือนรายชื่อที่ยังไม่ตอบ/รออนุมัติ ไม่ขวางการปิด · commit

### Task 4: ตรวจ

- [ ] `node --check`, `npm run check`, bump `APP_BUILD`+`?v=`, FAQ 3 ภาษา
- [ ] ลองในเบราว์เซอร์กับหลังบ้านของ worktree บนข้อมูลสำเนา/จำลอง
