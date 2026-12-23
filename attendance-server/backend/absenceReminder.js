'use strict';
// อีเมลเตือนขาดงาน (เจ้าของสั่ง 2026-12-23) -- ส่วนที่ไม่แตะดิสก์/อีเมล เพื่อให้ทดสอบได้ตรงๆ
// (tests/absence-reminder.test.js) · ส่วนที่อ่านข้อมูลและส่งจริงอยู่ใน server.js runAbsenceReminders()
//
// กฎที่เจ้าของตัดสิน:
//  - ส่งให้เจ้าตัวคนเดียว (ไม่ cc หัวหน้า/MD/บัญชี) ให้ทุกคนที่มีอีเมลและยังมีชั่วโมงขาดค้าง (ไม่ดู emailNotifyOnResult)
//  - ส่ง 08:30 ของวันทำงาน ไม่ส่งเสาร์-อาทิตย์ · เตือนวันเว้นวัน วันละไม่เกิน 1 ฉบับ ไม่จำกัดจำนวนฉบับ
//  - เส้นตายที่แท้จริงคือวันที่ MD อนุมัติเงินเดือนของคนนั้น (งวดถูกแช่แข็งตอนนั้น) ไม่ใช่วันที่ 20 -- ห้ามเขียนวันที่ตายตัว
//  - ขาดแล้วต้องยื่นลา (พักร้อน/ป่วย/กิจ -- MD เป็นผู้สั่ง) ไม่มีวันลาพักร้อนเหลือ = ขาดงานจริง = ถูกหักเงินเดือน

const p2 = n => String(n).padStart(2, '0');
function nextDay(str) {
  const d = new Date(str + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
}
function isWorkingDay(str, isHoliday) {
  const dow = new Date(str + 'T12:00:00Z').getUTCDay();
  return dow !== 0 && dow !== 6 && !(isHoliday && isHoliday(str));
}

// จำนวนวันทำงานในช่วง (fromStr, toStr] -- เสาร์-อาทิตย์และวันหยุดไม่นับ · ช่วงกลับด้านได้ 0
function countWorkingDaysAfter(fromStr, toStr, isHoliday) {
  let n = 0;
  for (let d = nextDay(fromStr), guard = 0; d <= toStr && guard < 400; d = nextDay(d), guard++) {
    if (isWorkingDay(d, isHoliday)) n++;
  }
  return n;
}

// วันนี้ควรส่งให้คนนี้ไหม · lastSent = วันที่ส่งฉบับล่าสุดของคนนี้ ('YYYY-MM-DD' หรือ undefined)
// ฉบับแรกส่งได้ในวันทำงานแรกที่มีชั่วโมงขาดค้าง · หลังจากนั้นต้องผ่านไปอย่างน้อย 2 วันทำงาน (วันเว้นวัน)
function absenceReminderDue({ today, lastSent, hasOutstanding, isHoliday }) {
  if (!hasOutstanding) return false;
  if (!isWorkingDay(today, isHoliday)) return false;
  if (!lastSent) return true;
  if (lastSent >= today) return false;
  return countWorkingDaysAfter(lastSent, today, isHoliday) >= 2;
}

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const hoursText = mins => String(Math.round((Number(mins) || 0) / 60 * 100) / 100);
const money = n => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TEXT = {
  th: {
    title: 'แจ้งเตือน: มีชั่วโมงขาดงานที่ยังไม่มีใบลาครอบ',
    subject: 'แจ้งเตือน: มีเวลาขาดงานที่ต้องยื่นลาเพิ่ม',
    hello: name => `เรียน คุณ${name}`,
    intro: 'ระบบพบเวลาที่คุณไม่ได้มาทำงานและยังไม่มีใบลาครอบ ดังนี้',
    row: (date, h) => `${date} — ขาด ${h} ชม.`,
    est: amt => `ยอดที่จะถูกหักเงินเดือนโดยประมาณ: ${amt} บาท`,
    how: 'วิธีแก้: ยื่นใบลาเพิ่มให้ครอบเวลาที่ขาด (ลาพักร้อน ลาป่วย หรือลากิจ — MD เป็นผู้พิจารณาประเภท) โดยต้องยื่นและได้รับอนุมัติก่อนที่ MD จะอนุมัติเงินเดือนของคุณ เพราะหลังจากนั้นระบบจะไม่รับใบลาย้อนหลังของงวดนั้น',
    warn: 'หากไม่มีวันลาพักร้อนเหลือให้ใช้ครอบ เวลานั้นจะนับเป็นการขาดงานจริงและถูกหักเงินเดือน (เงินเดือนฐาน ÷ 30 ÷ 8 ต่อชั่วโมง)',
    foot: 'อีเมลนี้ส่งอัตโนมัติถึงคุณคนเดียว ระบบจะเตือนซ้ำวันเว้นวันจนกว่าจะยื่นลาครอบหรือ MD อนุมัติเงินเดือนแล้ว',
  },
  en: {
    title: 'Reminder: absent hours with no leave covering them',
    subject: 'Reminder: absence that needs additional leave',
    hello: name => `Dear ${name}`,
    intro: 'The system found time when you were not at work and no leave covers it:',
    row: (date, h) => `${date} — absent ${h} h`,
    est: amt => `Estimated salary deduction: ${amt} THB`,
    how: 'What to do: file additional leave to cover the missing time (annual, sick or business — the MD decides which). It must be filed and approved before the MD approves your payroll, because after that the period is frozen and back-dated leave for it is refused.',
    warn: 'If you have no annual leave left to cover it, the time counts as real absence and is deducted from your salary (base salary ÷ 30 ÷ 8 per hour).',
    foot: 'This automatic email goes to you only. It repeats every other working day until leave covers the time or the MD approves your payroll.',
  },
  ja: {
    title: 'リマインダー：休暇でカバーされていない欠勤時間があります',
    subject: 'リマインダー：追加の休暇申請が必要な欠勤があります',
    hello: name => `${name} 様`,
    intro: '勤務しておらず、休暇でもカバーされていない時間が見つかりました：',
    row: (date, h) => `${date} — 欠勤 ${h} 時間`,
    est: amt => `給与からの控除見込み額：${amt} バーツ`,
    how: '対応：欠勤した時間をカバーする休暇（年次・病気・私用。種別はMDが判断）を追加で申請してください。MDがあなたの給与を承認する前に申請・承認される必要があります。承認後はその期間が確定し、さかのぼっての休暇申請は受け付けられません。',
    warn: 'カバーできる年次有給休暇が残っていない場合、その時間は実際の欠勤となり給与から控除されます（基本給÷30÷8の時間単価）。',
    foot: 'このメールは自動でご本人のみに送信されます。休暇でカバーされるか、MDが給与を承認するまで、1営業日おきにお知らせします。',
  },
};

// periods = [{ days: [{ date 'YYYY-MM-DD', minutes }], deduction }] · fmtDate(dateStr) -> ข้อความวันที่ในภาษานั้น
// คืน { title, subject, bodyHtml } -- ผู้เรียกเอา bodyHtml ไปใส่ emailShell เอง
function buildAbsenceReminderContent(lang, name, periods, fmtDate) {
  const t = TEXT[lang] || TEXT.th;
  const days = [];
  let deduction = 0;
  (periods || []).forEach(p => { (p.days || []).forEach(d => days.push(d)); deduction += Number(p.deduction) || 0; });
  // escape ครั้งเดียวที่ข้อความทั้งบรรทัด (ชื่อ/วันที่มาจากข้อมูลผู้ใช้ ห้ามปล่อย HTML ผ่าน)
  const rows = days.map(d => `<li style="margin:3px 0">${esc(t.row(fmtDate(d.date), hoursText(d.minutes)))}</li>`).join('');
  const bodyHtml = `<div style="font-size:14px;line-height:1.7;color:#1f2937">
  <p style="margin:0 0 10px">${esc(t.hello(name))}</p>
  <p style="margin:0 0 6px">${esc(t.intro)}</p>
  <ul style="margin:0 0 10px;padding-left:20px">${rows}</ul>
  <p style="margin:0 0 10px;font-weight:700">${esc(t.est(money(deduction)))}</p>
  <p style="margin:0 0 10px">${esc(t.how)}</p>
  <p style="margin:0;color:#b45309">${esc(t.warn)}</p>
</div>`;
  return { title: t.title, subject: t.subject, bodyHtml, footerText: t.foot };
}

module.exports = { absenceReminderDue, countWorkingDaysAfter, buildAbsenceReminderContent };
