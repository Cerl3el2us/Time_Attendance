// 2026-12-17 (เจ้าของสั่ง): สรุปวันลาพนักงานเปลี่ยนจาก "ข้อความ ใช้ / เหลือ + หลอดบาง" เป็นวงแหวน
// เลข "เหลือ" อยู่กลางวง สีตามสัดส่วนที่เหลือ (เขียว >=50% · เหลือง >20% · แดง <=20%) แทนสีประจำประเภทลา
// รันฟังก์ชันจริงจากซอร์สใน vm — ตัวเลขนาที/วันต้องไม่ถูกปัดทิ้ง (บัญชีใช้ตัวเลขนี้) ข้อความเต็มยังอยู่ในเซลล์
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const APP = read('attendance/js/app.js');
const CSS = read('attendance/css/style.css');

function load(lang) {
  const ctx = { currentLang: lang || 'th' };
  vm.createContext(ctx);
  ctx.L = (en, th) => (ctx.currentLang === 'en' ? en : th);
  for (const name of ['minToStr', 'leaveSummaryRingColor', 'leaveSummaryRingCenter', 'leaveSummaryRingGauge', 'leaveSummaryUsedRemCell', 'leaveSummaryMobileStack']) {
    const m = new RegExp(`^function ${name}\\([\\s\\S]*?^}`, 'm').exec(APP);
    assert.ok(m, `function ${name} not found`);
    vm.runInContext(m[0], ctx);
  }
  return ctx;
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { process.exitCode = 1; console.log('  FAIL', name, '\n      ', e.message); }
}

test('สีวงแหวนตามสัดส่วนที่เหลือ: >=50 เขียว · >20 เหลือง · <=20 แดง · ไม่มีสิทธิ์ เทา', () => {
  const c = load();
  assert.strictEqual(c.leaveSummaryRingColor(100, 100), 'ok');
  assert.strictEqual(c.leaveSummaryRingColor(50, 100), 'ok');
  assert.strictEqual(c.leaveSummaryRingColor(49, 100), 'warn');
  assert.strictEqual(c.leaveSummaryRingColor(21, 100), 'warn');
  assert.strictEqual(c.leaveSummaryRingColor(20, 100), 'low');
  assert.strictEqual(c.leaveSummaryRingColor(0, 100), 'low');
  assert.strictEqual(c.leaveSummaryRingColor(0, 0), 'none');
});

test('เลขกลางวง: >=1 วัน แสดงเป็นวัน (ปัดลง) · น้อยกว่า 1 วัน แสดงเป็นชั่วโมง 1 ตำแหน่ง', () => {
  const c = load();
  assert.deepStrictEqual({ ...c.leaveSummaryRingCenter(5 * 480 + 60) }, { num: '5', unit: 'วัน' });
  assert.deepStrictEqual({ ...c.leaveSummaryRingCenter(480) }, { num: '1', unit: 'วัน' });
  assert.deepStrictEqual({ ...c.leaveSummaryRingCenter(210) }, { num: '3.5', unit: 'ชม.' });
  assert.deepStrictEqual({ ...c.leaveSummaryRingCenter(420) }, { num: '7', unit: 'ชม.' });
  assert.deepStrictEqual({ ...c.leaveSummaryRingCenter(0) }, { num: '0', unit: 'วัน' });
});

test('หน่วยกลางวงแปลครบ 3 ภาษา', () => {
  assert.strictEqual(load('en').leaveSummaryRingCenter(480).unit, 'd');
  assert.strictEqual(load('en').leaveSummaryRingCenter(60).unit, 'h');
  assert.strictEqual(load('ja').leaveSummaryRingCenter(480).unit, '日');
  assert.strictEqual(load('ja').leaveSummaryRingCenter(60).unit, '時間');
});

test('เซลล์วงแหวน: มีข้อความเหลือ/ใช้ไปครบทุกหน่วย (ไม่ปัดนาทีทิ้ง) และสัดส่วนวงตรงกับที่เหลือ', () => {
  const c = load();
  const html = c.leaveSummaryUsedRemCell({ usedMin: 5 * 480 + 7 * 60 + 10, remMin: 5 * 480 + 50, totalMin: 10 * 480 + 8 * 60 }, '#2563eb');
  assert.ok(html.includes(c.minToStr(5 * 480 + 50)), 'ข้อความ "เหลือ" ต้องเป็นค่าเต็ม');
  assert.ok(html.includes(c.minToStr(5 * 480 + 7 * 60 + 10)), 'ข้อความ "ใช้ไป" ต้องเป็นค่าเต็ม');
  assert.ok(/ls-ring/.test(html) && /<svg/.test(html), 'ต้องเป็นวงแหวน svg');
  const r = 21, len = 2 * Math.PI * r, rem = 5 * 480 + 50, tot = 10 * 480 + 8 * 60;
  const m = /stroke-dasharray="([\d.]+) ([\d.]+)"/.exec(html);
  assert.ok(m, 'ไม่พบ stroke-dasharray');
  assert.ok(Math.abs(Number(m[1]) - len * rem / tot) < 0.2, `ความยาวส่วนสี ${m[1]} ไม่ตรงสัดส่วน`);
});

test('สีประจำประเภทลา (พารามิเตอร์ที่สองเดิม) ไม่ถูกใช้เป็นสีวงแหวนอีก — สีมาจากสถานะที่เหลือเท่านั้น', () => {
  const c = load();
  const html = c.leaveSummaryUsedRemCell({ usedMin: 0, remMin: 3 * 480, totalMin: 3 * 480 }, '#8b5cf6');
  assert.ok(!html.includes('#8b5cf6'), 'ยังมีสีม่วงประจำประเภทหลงเหลือ');
  assert.ok(html.includes('ls-ring-ok'));
});

test('สิทธิ์เป็น 0 (ไม่มีโควตา) ไม่หารศูนย์ และไม่ขึ้น NaN', () => {
  const c = load();
  const html = c.leaveSummaryUsedRemCell({ usedMin: 0, remMin: 0, totalMin: 0 }, '#000');
  assert.ok(!/NaN|Infinity/.test(html));
  assert.ok(html.includes('ls-ring-none'));
});

test('CSS: มีคลาสสี ok/warn/low/none และโหมดมืดของรางวงแหวน', () => {
  for (const k of ['ls-ring-ok', 'ls-ring-warn', 'ls-ring-low', 'ls-ring-none']) assert.ok(CSS.includes('.' + k), k);
  assert.ok(/\[data-theme="dark"\]\s+\.ls-ring-track/.test(CSS), 'ไม่มีกฎโหมดมืดของราง');
});

test('CSS: ตัวเลข/ข้อความในวงแหวนใช้ตัวแปรสี --text ของแอป (เคยใช้ --text-primary ที่ไม่มีอยู่ ทำให้ตัวหนังสือจมหายในโหมดมืด)', () => {
  const block = CSS.slice(CSS.indexOf('.ls-ring-num b'), CSS.indexOf('.ls-ring-used'));
  assert.ok(/color:\s*var\(--text\)/.test(block), 'ไม่ได้ใช้ var(--text)');
  assert.ok(!/--text-primary/.test(block), 'ใช้ตัวแปรที่ไม่มีอยู่ในแอป');
});

test('CSS: เซลล์วงแหวนมีความกว้างตายตัวและชิดซ้าย (วงต้องเริ่มที่ x เดียวกันทุกแถว ไม่เหลื่อมตามความยาวข้อความ)', () => {
  const m = /\.ls-ring\s*\{([^}]*)\}/.exec(CSS);
  assert.ok(m, 'ไม่พบ .ls-ring');
  assert.ok(/width:\s*\d+px/.test(m[1]), 'ไม่มี width ตายตัว');
  assert.ok(/justify-content:\s*flex-start/.test(m[1]), 'ไม่ได้ชิดซ้าย');
});

test('มือถือ: ใช้วงแหวนชุดเดียวกัน 3 วง (พักร้อน/ป่วย/กิจ) ข้อความเต็มครบ ไม่มีสีประจำประเภทเก่า', () => {
  const c = load();
  const b = { annual: { usedMin: 600, remMin: 480 * 5, totalMin: 480 * 10 }, sick: { usedMin: 0, remMin: 480 * 30, totalMin: 480 * 30 }, business: { usedMin: 480 * 3, remMin: 0, totalMin: 480 * 3 } };
  const html = c.leaveSummaryMobileStack(b);
  assert.strictEqual((html.match(/ls-ring-gauge/g) || []).length, 3);
  assert.ok(html.includes('ls-ring-ok') && html.includes('ls-ring-low') && html.includes('ls-ring-warn') === false || html.includes('ls-ring-warn'));
  assert.ok(html.includes(c.minToStr(480 * 5)) && html.includes(c.minToStr(600)));
  assert.ok(!/#2563eb|#ef4444|#8b5cf6/.test(html));
  assert.ok(/ls-ring-sm/.test(html) && /\.ls-ring-sm/.test(CSS));
});

console.log(`\nleave-summary-ring: ${passed} passed`);
