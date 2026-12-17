// 2026-12-17 (เจ้าของแจ้ง): พิมพ์ตารางเวลาทำงานแล้วได้ 2 แผ่น ทั้งที่แผ่นแรกมีครบทุกอย่าง
// สาเหตุ (วัดในเบราว์เซอร์ ไม่ใช่เดา): A4 กว้างเนื้อหา ~718px < จุดตัดจอมือถือ ⇒ ตอนพิมพ์ใช้กฎมือถือ
// `.page-content { padding-bottom: 72–78px }` ซึ่งเว้นที่ให้แถบเมนูล่าง (.bottom-nav) ที่ถูกซ่อนตอนพิมพ์อยู่แล้ว
// ⇒ พื้นที่ว่างนี้ยังถูกนับ ถ้าตารางเต็มเกือบทั้งหน้า (เหลือน้อยกว่า ~72px) ก็ล้นไปเป็นแผ่นที่ 2 ว่างเปล่า
// ทดลองควบคุม: ตารางสูง 1030px จาก 1062px ได้ 2 แผ่น · ตัด padding นี้ตอนพิมพ์ได้ 1 แผ่น
// ไฟล์นี้เป็นยามจับข้อความ (ไม่ได้พิสูจน์จำนวนแผ่น) — การพิสูจน์จริงทำด้วย PDF ในเบราว์เซอร์ ดู STATUS_CLOSED
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const CSS = fs.readFileSync(path.join(__dirname, '..', 'attendance', 'css', 'style.css'), 'utf8').replace(/\r\n/g, '\n');

// ดึงเนื้อบล็อก @media print ทุกบล็อก (นับวงเล็บปีกกา ไม่ใช่หาตัวปิดตัวแรก)
function printBlocks(css) {
  const out = [];
  const re = /@media\s+print\s*\{/g;
  let m;
  while ((m = re.exec(css))) {
    let depth = 1, i = re.lastIndex;
    while (i < css.length && depth > 0) { if (css[i] === '{') depth++; else if (css[i] === '}') depth--; i++; }
    out.push(css.slice(re.lastIndex, i - 1));
  }
  return out;
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { process.exitCode = 1; console.log('  FAIL', name, '\n      ', e.message); }
}

test('ตอนพิมพ์ .page-content ไม่เว้นที่ท้ายหน้าให้เมนูล่างที่ถูกซ่อน (กันแผ่นที่ 2 ว่าง)', () => {
  const blocks = printBlocks(CSS);
  assert.ok(blocks.length > 0, 'ไม่พบ @media print');
  const ok = blocks.some(b => /\.page-content\s*\{[^}]*padding-bottom:\s*0(px)?\s*!important/.test(b));
  assert.ok(ok, '@media print ไม่ตัด padding-bottom ของ .page-content');
});

test('เมนูล่างถูกซ่อนตอนพิมพ์จริง (เหตุผลที่ตัด padding ได้อย่างปลอดภัย)', () => {
  const ok = printBlocks(CSS).some(b => /\.bottom-nav[^{]*\{[^}]*display:\s*none\s*!important/.test(b)
    || /\.bottom-nav[\s\S]{0,80}display:\s*none\s*!important/.test(b));
  assert.ok(ok, '.bottom-nav ไม่ถูกซ่อนใน @media print');
});

test('แถวตารางพิมพ์ไม่บวมกลับ: td line-height <= 1.25 และ padding แนวตั้ง <= 2px (รอบ 31 วันต้องเหลือที่ว่างพอ)', () => {
  const m = /\.att-print-table td\s*\{([^}]*)\}/.exec(CSS);
  assert.ok(m, 'ไม่พบกฎ .att-print-table td');
  const lh = /line-height:\s*([\d.]+)/.exec(m[1]);
  const pad = /padding:\s*([\d.]+)px/.exec(m[1]);
  assert.ok(lh && Number(lh[1]) <= 1.25, 'line-height ของแถวสูงเกิน: ' + (lh && lh[1]));
  assert.ok(pad && Number(pad[1]) <= 2, 'padding แนวตั้งของแถวสูงเกิน: ' + (pad && pad[1]));
});

console.log(`\nprint-trailing-space: ${passed} passed`);
