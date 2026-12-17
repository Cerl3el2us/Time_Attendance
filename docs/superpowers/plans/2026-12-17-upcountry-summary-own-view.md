# Upcountry Summary Own-View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ผู้ที่ได้สิทธิ์ Upcountry (ตามตารางสิทธิ์) เปิดหน้า "สรุป Upcountry" ได้ และเห็นเฉพาะของตัวเอง ยกเว้น md / manager / accounting / superadmin ที่เห็นทุกคนเหมือนเดิม

**Architecture:** ทำตามแบบสรุปเลขไมล์ที่มีอยู่ (`canSeeMileageSummary` + พารามิเตอร์ `onlyUserId`) — เพิ่มตัวตัดสินสิทธิ์ตัวเดียวใช้ร่วมกันทั้งเมนู ด่าน `navigateTo` และการเรนเดอร์ กรองฝั่งหน้าเว็บอย่างเดียว ไม่แตะหลังบ้านและสูตรเงิน

**Tech Stack:** vanilla JS (`attendance/js/app.js`), เทสต์ node ที่รันฟังก์ชันจริงจากซอร์สใน `vm` (`tests/*.test.js`), Playwright สำหรับตรวจหน้าจริง

**Spec:** `docs/superpowers/specs/2026-12-17-upcountry-summary-own-view-design.md`

## Global Constraints

- แก้ใน worktree `C:\Users\Tairo\ta-office2` เท่านั้น ห้ามแตะ `Z:\Time_Attendance` ตรงๆ
- เห็นหน้านี้ = `['md','accounting','manager','superadmin']` หรือ `isAllowanceEligible(APP_SETTINGS.allowanceEligibility, role, 'upcountry')` · ทุก role นอกจาก md/accounting/manager/superadmin เห็นเฉพาะ `userId === currentUser.id`
- role ที่ใช้ตัดสินมาจาก `effectiveRole()` (ไม่ใช่ `currentUser.role` ตรงๆ)
- ข้อความใหม่ทุกจุดต้องผ่าน `L(en, th)` และถ้าใช้ `t()` ต้องมีครบ TH/EN/JA (ตอนนี้ไม่คาดว่าจะมีข้อความใหม่)
- คอมเมนต์กำกับกฎใหม่ในโค้ด: ลงวันที่ 2026-12-17 + "เจ้าของสั่ง" + ของเดิมพังตรงไหน
- แก้ `app.js` แล้วต้อง `node --check` และบัมพ์ `js/app.js?v=` ใน `attendance/index.html` (ปัจจุบัน `20261213m` → ตัวถัดไปของวัน เช่น `20261217a`)
- ท้ายข้อความคอมมิตใส่ `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`
- ห้ามรันคำสั่งลบไฟล์ · ไฟล์ทดลองอยู่ใน scratchpad

## Review Focus

- พนักงานมีสิทธิ์แต่ไม่มีใบ Upcountry ในรอบนั้น → ต้องเห็นข้อความ "ไม่มีคำขอ Upcountry ในรอบนี้" ไม่ใช่หน้าว่าง
- ค้นหาด้วยชื่อสถานที่ในมุมมองของพนักงาน → ต้องไม่เจอของเพื่อนร่วมงาน (กรอง `onlyUserId` ก่อนค้น)
- ใบทำงานวันหยุดที่กรอกสถานที่ของ "ตัวเอง" ต้องขึ้น ของคนอื่นต้องไม่ขึ้น
- superadmin กดดูเป็น role `user` (preview) → เห็นของตัวเอง ไม่ใช่ทุกคน · superadmin ไม่พรีวิว (เต็มสิทธิ์) → เห็นทุกคน
- `ta_page` ค้างเป็น `upcountry-summary` ใน localStorage แต่ role ไม่มีสิทธิ์ (เช่น คนขับ/การตลาด) → ขึ้น toast "หน้านี้ไม่เปิดสำหรับสิทธิ์ของคุณ" ไม่เปิดหน้า
- ตั้งค่าติ๊กสิทธิ์ Upcountry เป็นรายคนไม่ได้ (ตารางเป็นราย role) → ไม่ต้องรองรับ per-user

---

### Task 1: ตัวตัดสินสิทธิ์และตัวกรองเฉพาะตัวเอง (ตรรกะ + เทสต์)

**Files:**
- Modify: `attendance/js/app.js` — `upcountrySummaryGroups` (~บรรทัด 15332) เพิ่มพารามิเตอร์ที่ 6; เพิ่ม `canSeeUpcountrySummary` ใกล้ๆ ก่อนฟังก์ชันนั้น
- Modify: `tests/upcountry-summary.test.js`
- Modify: `tests/full-access-sees-everything.test.js:234` (รายการฟังก์ชันที่โหลดเข้า vm เพื่อรัน `applyRolePermissions` ต้องเพิ่ม `canSeeUpcountrySummary` — มิฉะนั้นเทสต์นั้นแดงเมื่อ Task 2 เรียกใช้)

**Interfaces:**
- Produces: `canSeeUpcountrySummary(role: string): boolean`
- Produces: `upcountrySummaryGroups(leaves, users, startStr, endStr, query, onlyUserId?)` — `onlyUserId` เป็น `null`/`undefined` = ทุกคน (พฤติกรรมเดิม) · ตัวเลข = เฉพาะ `l.userId === onlyUserId` กรองก่อนค้นหา/จัดกลุ่ม

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** ใน `tests/upcountry-summary.test.js` — ดูวิธีโหลด `canSeeMileageSummary` ใน `tests/mileage-record.test.js:93` เป็นแบบ (ต้องโหลด `isAllowanceEligible`, `DEFAULT_ALLOWANCE_ELIGIBILITY`, `APP_SETTINGS` เข้า ctx ด้วย) แล้วเพิ่ม:
  - `test('canSeeUpcountrySummary: md/accounting/manager/superadmin เห็นเสมอ · user และ driver ตามตารางสิทธิ์')` — ตั้ง `APP_SETTINGS.allowanceEligibility.upcountry = ['manager','user']` (ค่าตามภาพตารางจริง: ผจก.+พนักงาน) แล้ว assert: `md,accounting,manager,superadmin,user` → true · `driver,marketing` → false · แล้วเปลี่ยนเป็น `['driver']` assert `driver` → true, `user` → false
  - `test('onlyUserId: ได้เฉพาะของคนนั้น แม้ค้นด้วยชื่อสถานที่ของอีกคน')` — ใช้ `LEAVES`/`USERS` เดิมในไฟล์: `upcountrySummaryGroups(LEAVES, USERS, '2026-11-01', '2026-12-31', 'โคราช', 1)` ต้องได้ `[]` (โคราชเป็นของ user 2) และ `(…, '', 2)` ต้องได้เฉพาะกลุ่มที่ `user.id === 2`
  - `test('onlyUserId: ใบทำงานวันหยุดที่กรอกสถานที่ของตัวเองขึ้น ของคนอื่นไม่ขึ้น')` — สร้างใบ `type:'holiday-work'` สองใบ (userId 1 และ 2, มี `locations`) แล้ว assert ตาม `onlyUserId`
  - แก้เทสต์เดิมที่บรรทัด 88–93: เปลี่ยนชื่อและเนื้อหาเป็น "หน้าและเมนูมีอยู่จริง และ `upcountry-summary` ไม่อยู่ในรายการ `isStaffRole` อีกต่อไป แต่มีด่าน `canSeeUpcountrySummary` ใน `navigateTo`" (assert ด้วย regex ว่า guard `isStaffRole && [...]` ไม่มี `'upcountry-summary'` และซอร์สมี `page === 'upcountry-summary' && !canSeeUpcountrySummary(viewRole)`) — ส่วนนี้จะแดงจนกว่าจะเสร็จ Task 2 ให้เก็บไว้เป็นเทสต์ของ Task 2 (เขียนตอนนี้ได้ ยอมให้แดงข้อเดียวระหว่างทาง แล้วขีดทิ้งว่าแดงตามแผน)

- [ ] **Step 2: รันให้เห็นล้ม** — `node tests/upcountry-summary.test.js` — ต้อง FAIL ว่า `canSeeUpcountrySummary` not found (+ ข้อ guard)

- [ ] **Step 3: เขียน `canSeeUpcountrySummary(role)` และเพิ่มพารามิเตอร์ `onlyUserId` ใน `upcountrySummaryGroups`** — ตัวแรกคืน `['md','accounting','manager','superadmin'].includes(role) || isAllowanceEligible(APP_SETTINGS.allowanceEligibility, role, 'upcountry')` · ตัวหลังเพิ่มบรรทัด `if (onlyUserId != null && l.userId !== onlyUserId) return;` ในลูปแรก ต่อจากบรรทัดกรองช่วงวันที่ (ก่อนสร้าง `stops`) ให้คอมเมนต์ 2026-12-17 เจ้าของสั่ง ต่อท้ายหัวคอมเมนต์ของฟังก์ชัน และแก้หัวคอมเมนต์ `// ===== UPCOUNTRY SUMMARY (MD / Accounting / Manager) =====` ให้ตรงความจริงใหม่

- [ ] **Step 4: เพิ่ม `'canSeeUpcountrySummary'` ในรายการที่ `tests/full-access-sees-everything.test.js:234`** (ต่อจาก `'canSeeMileageSummary'`)

- [ ] **Step 5: รันเทสต์** — `node --check attendance/js/app.js` · `node tests/upcountry-summary.test.js` · `node tests/full-access-sees-everything.test.js` · `node tests/mileage-record.test.js` — ผ่านทั้งหมด ยกเว้นเทสต์ guard ของ Task 2 ที่ยอมแดงข้อเดียว

- [ ] **Step 6: Commit** — `feat(upcountry): ตัวตัดสินสิทธิ์และตัวกรองเฉพาะตัวเองของหน้าสรุป`

---

### Task 2: ต่อสายเมนู ด่านเข้าหน้า และการเรนเดอร์ แล้วตรวจในหน้าจริง

**Files:**
- Modify: `attendance/js/app.js` — `navigateTo` (~9695), `applyRolePermissions` (~9567), เมนูในแม่แบบ sidebar (~25023), `renderUpcountrySummary` (~15426)
- Modify: `attendance/index.html` (บัมพ์ `app.js?v=`)
- Modify: `docs/STATUS_CLOSED.md` (เพิ่มบรรทัดปิดงานตามรูปแบบเดิม ทั้งสารบัญและรายละเอียด)
- Test: `tests/upcountry-summary.test.js` (เทสต์ guard จาก Task 1 ต้องเขียว)

**Interfaces:**
- Consumes: `canSeeUpcountrySummary(role)` และ `upcountrySummaryGroups(..., onlyUserId)` จาก Task 1

- [ ] **Step 1: `navigateTo`** — เอา `'upcountry-summary'` ออกจากอาร์เรย์ใน guard `isStaffRole && [...]` แล้วเพิ่มด่านถัดจากด่าน `mileage-summary` รูปแบบเดียวกัน: `if (page === 'upcountry-summary' && !canSeeUpcountrySummary(viewRole)) { toast ⛔ ...; return; }` (ข้อความเดียวกับด่านเลขไมล์)

- [ ] **Step 2: เมนู** — ที่แม่แบบ sidebar เปลี่ยน class ของรายการ `upcountry-summary` จาก `nav-admin` เป็น `nav-upcountry` (marker เหมือน `nav-mileage`) แล้วใน `applyRolePermissions` เพิ่ม `setBtnVisible('.nav-item[data-page="upcountry-summary"]', canSeeUpcountrySummary(role));` ต่อจากบรรทัด `mileage-summary` · **ก่อนแก้** ไล่หาทุกที่ที่อ้าง `.nav-admin` (grep) ว่ามีที่ไหนที่ซ่อน/แสดงเมนูนี้เป็นกรณีพิเศษอีก (เช่น role manager/accounting) เพื่อไม่ให้ MD/ผจก./บัญชีเสียเมนู

- [ ] **Step 3: `renderUpcountrySummary`** — แทนบรรทัดเช็ก role ด้วย `if (!canSeeUpcountrySummary(viewRole)) {...}` และคำนวณ `onlyOwn = ['md','accounting','manager','superadmin'].includes(viewRole) ? null : currentUser.id` เหมือน `renderMileageSummary` แล้วส่งเป็นอาร์กิวเมนต์ที่ 6 ของ `upcountrySummaryGroups`

- [ ] **Step 4: บัมพ์ `app.js?v=`** ใน `attendance/index.html` + `node --check attendance/js/app.js`

- [ ] **Step 5: รันชุดเทสต์** — `npm run check` — ผ่านทั้งหมด (รวม `cache-buster-bump`, `full-access-sees-everything`, `upcountry-summary`, `mileage-record`, ยามเรื่องธีมมืด/ข้อความ 3 ภาษา)

- [ ] **Step 6: ตรวจหน้าจริงด้วย Playwright** ตามสูตรใน memory `feedback_attendance_browser_verify_against_live_backend.md` (เสิร์ฟจาก worktree ที่ `127.0.0.1`, ข้อมูลสมมติ ไม่ใช้เนื้อหาพนักงานจริง) ตรวจ 4 บทบาท: (ก) `user` มีสิทธิ์ → เห็นเมนู เปิดหน้า เห็นเฉพาะของตัวเอง และค้นชื่อสถานที่ของเพื่อนแล้วไม่เจอ (ข) `driver` (ไม่ติ๊กสิทธิ์) → ไม่มีเมนู และตั้ง `localStorage.ta_page='upcountry-summary'` แล้วโหลดใหม่ → toast ไม่เปิดหน้า (ค) `manager`/`md` → เห็นทุกคนเหมือนเดิม (ง) superadmin พรีวิว `user` → เห็นของตัวเอง · ผ่านเมื่อทั้ง 4 เป็นตามนี้ และ 320px ไม่ล้นจอ ทั้งสองธีม · ถ้าเครื่องมือจำลองอินพุตตายเงียบ ให้ใช้วิธีชี้ขาดใน memory ไม่ใช้คลิกสังเคราะห์

- [ ] **Step 7: ปิดงานใน `docs/STATUS_CLOSED.md`** — เพิ่มบรรทัดสารบัญ + รายละเอียด (วันที่ 2026-12-17, เจ้าของสั่ง, ยามที่เกี่ยวข้อง `tests/upcountry-summary.test.js`, สิ่งที่ตรวจด้วย Playwright และสิ่งที่ไม่ได้ตรวจ) · รัน `npm run check` อีกครั้ง

- [ ] **Step 8: Commit** — `feat(upcountry): ผู้มีสิทธิ์เปิดหน้าสรุป Upcountry ดูของตัวเองได้` — **ยังไม่ merge เข้า main/push ถ้าไม่ได้รับคำสั่ง** (merge ทำตามลำดับใน AGENTS.md: ตรวจ `git merge-tree`, ff-only, นับรูปพนักงานก่อน/หลังต้องได้ 10 ไฟล์)
