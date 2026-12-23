// เจ้าของ 2026-12-23: "หน้าสรุปวันลา สรุป upcountry สรุปวันทำงาน (รายงาน) เปิดให้พนักงานทุกคนเห็น · เห็นทุกอย่างแค่ไม่เห็นจำนวนเงิน"
// ยามชุดนี้จับที่ตัวโค้ดหน้าเว็บ (ฝั่งเซิร์ฟเวอร์ดู tests/colleague-projection.test.js)
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const APP = fs.readFileSync(path.join(__dirname, '..', 'attendance/js/app.js'), 'utf8');
let n = 0;
function test(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; } }
const fnBody = name => { const m = new RegExp(`^function ${name}\\([\\s\\S]*?^}`, 'm').exec(APP); assert.ok(m, name + ' not found'); return m[0]; };

test('navigateTo: พนักงาน/คนขับ/การตลาดเข้า reports และ leave-summary ได้ · หน้าอื่นของผู้บริหารยังปิด', () => {
  const g = /isStaffRole && \[([^\]]*)\]\.includes\(page\)/.exec(APP);
  assert.ok(g, 'ไม่พบด่าน isStaffRole');
  assert.ok(!g[1].includes("'reports'") && !g[1].includes("'leave-summary'"), 'ยังปิด reports/leave-summary กับพนักงานอยู่');
  ['employees', 'holidays', 'approval', 'payroll-history'].forEach(p => assert.ok(g[1].includes(`'${p}'`), `${p} ต้องยังปิด`));
});
test('ผู้จัดการเข้าสรุปวันลาได้ แต่ holidays/payroll-history ยังปิด', () => {
  const m = /viewRole === 'manager' && \(([^)]*)\)/.exec(APP);
  assert.ok(m && !m[1].includes('leave-summary') && m[1].includes('holidays') && m[1].includes('payroll-history'));
});
test('เมนู reports + leave-summary ไม่ถูกซ่อนของพนักงาน และเมนูการเงินยังซ่อน', () => {
  assert.ok(/\['reports', 'leave-summary'\]\.forEach\(pg => document\.querySelectorAll\(`\.nav-item\[data-page="\$\{pg\}"\]`\)/.test(APP));
  assert.ok(!/nav-item\[data-page="leave-summary"\]'\)\.forEach\(el => el\.style\.display = 'none'\)/.test(APP), 'เมนูสรุปวันลายังถูกซ่อนของผู้จัดการ');
});
test('หน้าสรุปวันลา: ตัวเรนเดอร์และ modal รายละเอียดไม่ตรวจ MD/บัญชีอีก', () => {
  assert.ok(!/isMdAccountingView\(\)/.test(fnBody('renderLeaveSummary')));
  assert.ok(!/isMdAccountingView\(\)/.test(fnBody('showLeaveSummaryDetail')));
});
test('สรุป Upcountry: ไม่กรองเฉพาะของตัวเอง ไม่ขอให้เลือกคน', () => {
  const b = fnBody('renderUpcountrySummary');
  assert.ok(!/onlyOwn/.test(b) && !/summaryNeedsPersonPicked/.test(b));
  assert.ok(/upcountrySummaryGroups\(.*query, null\)/.test(b));
});
test('รายงาน: ปุ่มดูใบเงินเดือนยังเป็นของบัญชี และไม่มียอดเงินในหน้ารายงานรายเดือน/รายปี', () => {
  ['renderReportsMonthly', 'renderReportsYearly'].forEach(f => {
    const b = fnBody(f);
    assert.ok(/showPayslipBtn = isAccountingView\(\)/.test(b), f);
    assert.ok(!/฿/.test(b), f + ' มี ฿');
  });
});
test('หน้าสรุปวันลา/Upcountry ไม่มียอดเงิน', () => {
  [fnBody('renderLeaveSummary'), fnBody('showLeaveSummaryDetail'), fnBody('renderUpcountrySummary'), fnBody('upcountrySummaryHtml')]
    .forEach((b, i) => assert.ok(!/฿/.test(b), 'ชิ้นที่ ' + i + ' มี ฿'));
});
console.log(n + ' passed');
