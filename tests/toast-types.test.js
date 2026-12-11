// ชนิดที่ส่งให้ showToast() ต้องเป็นชนิดที่ตารางสีของมันเองรู้จัก (เจ้าของสั่งแก้เอง 2026-12-11)
//
// showToast(msg, type) วาดแถบสีด้านซ้ายด้วย `border-left:4px solid ${colors[type]}` โดย `colors`
// เป็นตารางเล็กๆ ที่อยู่ในตัวฟังก์ชันเอง ⇒ ชนิดที่ไม่มีในตารางให้ค่า undefined, เบราว์เซอร์ทิ้ง
// declaration นั้นทั้งบรรทัด และการแจ้งเตือน "ข้อผิดพลาด" ก็โผล่มาแบบ **ไม่มีขอบแดง** โดยไม่มีใคร
// รายงานอะไรเลย: โค้ดไม่ throw, lint ไม่ว่า, เทสต์ไม่แดง — ผู้ใช้เห็นแค่กล่องขาวๆ เหมือนข้อความทั่วไป
//
// ที่มา: 2026-12-08 วัดเจอว่ามีจุดเรียกส่งชนิด 'error' อยู่ 14 จุด ซึ่งไม่เคยมีในตารางสี (12 จุดมี ❌
// นำหน้าข้อความ ผู้ใช้จึงยังเดาได้จากตัวอักษร เหลือ 2 จุดที่ไม่มี ⇒ สองจุดนั้นหน้าตาเหมือนแจ้งเตือน
// ธรรมดาสนิท) · เจ้าของสั่งแก้เมื่อ 2026-12-11 ว่า "แก้ showToast 14 จุดเลย" และข้อที่บันทึกไว้ใน
// STATUS.md ระบุไว้ตั้งแต่ต้นว่าให้วางยามกันชนิดที่ไม่รู้จักกลับมาด้วย ⇒ ไฟล์นี้
//
// **ยามนี้ไม่ได้ grep หาคำว่า 'error' ด้วยเจตนา** — บทเรียน feedback_attendance_text_matching_is_not_coverage
// บอกสองเรื่อง: การจับข้อความไม่ใช่ความครบถ้วน และตัวยามเองก็ผิดได้ ⇒ ที่นี่จึง
//   1. อ่าน **ตารางสีจากตัว showToast() ในไฟล์จริง** มาเป็นรายการชนิดที่ถูกต้อง วันหลังใครเพิ่มชนิด
//      ใหม่ลงในตาราง ยามตามเอง ไม่ต้องแก้สองที่ และไม่มีรายการชนิดฉบับที่สองให้หลงยุค
//   2. เดินหาจุดเรียกด้วยตัวนับวงเล็บ + สถานะ quote/comment/regex (ไม่ใช่ regex ตัดลูกน้ำ เพราะ
//      อาร์กิวเมนต์แรกมักเป็น L('...','...') ที่มีลูกน้ำอยู่ข้างใน)
//   3. ตัดนิพจน์เรียกฟังก์ชันออกจากอาร์กิวเมนต์ที่สองก่อนดึงลิเทอรัล — จำเป็น เพราะสองจุดเขียนว่า
//      `r.message.startsWith('❌') ? 'danger' : 'warning'` ถ้าดึงลิเทอรัลดิบๆ จะได้ '❌' มาด้วย
//      แล้วยามจะฟ้องผิดจุด
//   4. มีด่านกันตัวเองอ่านพลาด 4 ข้อ (ดูหัวข้อ "ด่านกันยามอ่านพลาด" ข้างล่าง) ⇒ ถ้า parser พัง
//      ยามจะ **แดง** ไม่ใช่เงียบแล้วรายงานว่าผ่าน
//
// ตรวจซ้ำด้วยมือ:   node tests/toast-types.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const REL = 'attendance/js/app.js';
const SRC = fs.readFileSync(path.join(ROOT, REL), 'utf8');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok ', name); }
  catch (e) { process.exitCode = 1; console.log('  FAIL', name, '\n      ', e.message); }
}

const lineOf = (s, i) => s.slice(0, i).split('\n').length;

// ---------------------------------------------------------------------------
// ตัวเดินไฟล์: ข้ามคอมเมนต์ สตริง เทมเพลต และ regex literal
// ---------------------------------------------------------------------------

// จุดจบของสตริง/เทมเพลตที่เริ่มที่ s[i] (คืน index ถัดจากเครื่องหมายปิด)
// เทมเพลตถูกข้ามทั้งก้อนรวม ${...} ด้วย ซึ่งปลอดภัยกว่าการพยายามไล่ข้างใน
function endOfString(s, i) {
  const q = s[i];
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === q) return j + 1;
  }
  return s.length;
}

// จุดจบของ regex literal ที่เริ่มที่ s[i] ('/') — ข้ามคลาส [...] เพราะข้างในมี '/' ได้
function endOfRegex(s, i) {
  let inClass = false;
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === '\n') return j;
    if (inClass) { if (s[j] === ']') inClass = false; continue; }
    if (s[j] === '[') { inClass = true; continue; }
    if (s[j] === '/') return j + 1;
  }
  return s.length;
}

// '/' ที่ตามหลังอักขระพวกนี้คือ regex ไม่ใช่การหาร (ฮิวริสติกมาตรฐาน)
const BEFORE_REGEX = new Set(['=', '(', ',', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '~', '^', '<', '>', 'return', '']);

function prevCodeChar(s, i) {
  for (let j = i - 1; j >= 0; j--) if (!/\s/.test(s[j])) return s[j];
  return '';
}

// ตำแหน่งของทุก `showToast(` ที่อยู่ในโค้ดจริง พร้อมธงว่าเป็นตัวนิยามฟังก์ชันหรือไม่
function findCallSites(s) {
  const hits = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '/') { const n = s.indexOf('\n', i); i = n === -1 ? s.length : n; continue; }
    if (c === '/' && s[i + 1] === '*') { const n = s.indexOf('*/', i); i = n === -1 ? s.length : n + 2; continue; }
    if (c === '\'' || c === '"' || c === '`') { i = endOfString(s, i); continue; }
    if (c === '/' && BEFORE_REGEX.has(prevCodeChar(s, i))) { i = endOfRegex(s, i); continue; }
    if (s.startsWith('showToast(', i) && !/[A-Za-z0-9_$]/.test(s[i - 1] || ' ')) {
      const isDef = /\bfunction\s*$/.test(s.slice(Math.max(0, i - 40), i));
      hits.push({ open: i + 'showToast'.length, isDef });
      i += 'showToast('.length;
      continue;
    }
    i++;
  }
  return hits;
}

// ตัดอาร์กิวเมนต์ระดับบนสุดของวงเล็บที่เปิดที่ s[open] ('(') — คืน null ถ้าวงเล็บไม่ปิด
function topLevelArgs(s, open) {
  let depth = 0, start = open + 1;
  const out = [];
  let i = open;
  while (i < s.length) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '/') { const n = s.indexOf('\n', i); i = n === -1 ? s.length : n; continue; }
    if (c === '/' && s[i + 1] === '*') { const n = s.indexOf('*/', i); i = n === -1 ? s.length : n + 2; continue; }
    if (c === '\'' || c === '"' || c === '`') { i = endOfString(s, i); continue; }
    if (c === '/' && depth > 0 && BEFORE_REGEX.has(prevCodeChar(s, i))) { i = endOfRegex(s, i); continue; }
    if (c === '(' || c === '[' || c === '{') { depth++; i++; continue; }
    if (c === ')' || c === ']' || c === '}') {
      depth--;
      if (depth === 0) { out.push(s.slice(start, i)); return out; }
      i++; continue;
    }
    if (c === ',' && depth === 1) { out.push(s.slice(start, i)); start = i + 1; i++; continue; }
    i++;
  }
  return null;
}

// ตัดนิพจน์เรียกฟังก์ชัน `foo(...)` / `a.b(...)` ออกจากข้อความ ไล่จากวงเล็บชั้นในสุดออกมา
// เพื่อให้เหลือเฉพาะลิเทอรัลที่อยู่ใน "ตำแหน่งค่า" จริงๆ
// จำเป็นเพราะสองจุดเขียนว่า `r.message.startsWith('❌') ? 'danger' : 'warning'`
function stripCalls(text) {
  let out = text, prev = null;
  while (out !== prev) { prev = out; out = out.replace(/[A-Za-z0-9_$\].]\s*\([^()]*\)/g, ''); }
  return out;
}

// ตัดลิเทอรัลที่เป็น "ตัวถูกเปรียบเทียบ" ไม่ใช่ชนิดที่จะส่งเข้า showToast()
// จำเป็นเพราะสามจุดเขียนเงื่อนไขไว้ในอาร์กิวเมนต์เดียวกัน เช่น
//   outcome === 'accepted' ? 'success' : 'info'
// ถ้าไม่ตัด ยามจะฟ้อง 'accepted' / 'deny' / 'approved' ว่าเป็นชนิดผิด ซึ่งผิดเอง
// (เจอตอนรันยามรอบแรก 2026-12-11 ก่อนแก้โค้ดจริง — เป็นเหตุผลที่ต้องดูยามแดงก่อนเชื่อมัน)
function stripComparisons(text) {
  const lit = '(?:\'(?:\\\\.|[^\'\\\\])*\'|"(?:\\\\.|[^"\\\\])*")';
  let out = text, prev = null;
  while (out !== prev) {
    prev = out;
    out = out.replace(new RegExp(`(?:===?|!==?)\\s*${lit}`, 'g'), '')
             .replace(new RegExp(`${lit}\\s*(?:===?|!==?)`, 'g'), '');
  }
  return out;
}

function stringLiterals(text) {
  const out = [];
  const re = /(['"])((?:\\.|(?!\1)[^\\])*)\1/g;
  let m;
  while ((m = re.exec(text)) !== null) out.push(m[2]);
  return out;
}

// ---------------------------------------------------------------------------
// ตารางสีและค่าตั้งต้น อ่านจาก showToast() เอง
// ---------------------------------------------------------------------------
const defIdx = SRC.search(/function\s+showToast\s*\(/);
const bodyAfterDef = defIdx === -1 ? '' : SRC.slice(defIdx, defIdx + 2000);
const colorsBlock = /const\s+colors\s*=\s*\{([^}]*)\}/.exec(bodyAfterDef);
const KNOWN = colorsBlock ? (colorsBlock[1].match(/([A-Za-z_$][\w$]*)\s*:/g) || []).map(k => k.replace(/\s*:$/, '')) : [];
const defaultType = (/function\s+showToast\s*\([^,)]*,\s*[A-Za-z_$][\w$]*\s*=\s*'([^']*)'/.exec(bodyAfterDef) || [])[1];

// ---------------------------------------------------------------------------
// เดินเก็บจุดเรียกทั้งไฟล์
// ---------------------------------------------------------------------------
const sites = findCallSites(SRC);
const calls = [];          // จุดเรียกจริง (ไม่นับตัวนิยาม)
const unreadable = [];     // อาร์กิวเมนต์ที่สองที่ดึงลิเทอรัลออกไม่ได้เลย
const offenders = [];      // ชนิดที่ไม่มีในตารางสี

sites.forEach(({ open, isDef }) => {
  if (isDef) return;
  const line = lineOf(SRC, open);
  const args = topLevelArgs(SRC, open);
  if (args === null) { unreadable.push(`${REL}:${line} (วงเล็บไม่ปิด)`); return; }
  calls.push(line);
  if (args.length < 2) return;                       // ใช้ค่าตั้งต้น ตรวจแยกข้างล่าง
  const expr = args[1].trim();
  if (expr === '') return;
  const lits = stringLiterals(stripComparisons(stripCalls(expr)));
  if (lits.length === 0) { unreadable.push(`${REL}:${line} -> ${expr.slice(0, 70)}`); return; }
  lits.forEach(t => { if (!KNOWN.includes(t)) offenders.push(`${REL}:${line} -> '${t}'`); });
});

console.log('showToast() — ชนิดต้องอยู่ในตารางสีของมันเอง');
console.log(`  (ตารางสี: ${KNOWN.join(', ') || '<parse ไม่ได้>'} · ค่าตั้งต้น: ${defaultType || '<parse ไม่ได้>'} · จุดเรียก ${calls.length} จุด)`);

// --- ด่านกันยามอ่านพลาด (ห้ามตัดออก: ถ้า parser พัง ต้องแดง ไม่ใช่เงียบ) ---------------

test('ตารางสีใน showToast() parse ได้ และมีชนิดครบอย่างน้อย 4 รวมทั้ง info', () => {
  assert.ok(colorsBlock, `หาบล็อก const colors = { ... } ใน showToast() ไม่เจอ — ยามนี้อ่านรายการชนิดจากที่นั่น ถ้าโครงเปลี่ยนให้แก้ยามให้ตามโครงใหม่ ไม่ใช่ปล่อยผ่าน (${REL})`);
  assert.ok(KNOWN.length >= 4, `ตารางสีควรมีอย่างน้อย 4 ชนิด แต่ parse ได้ ${KNOWN.length}: ${KNOWN.join(', ')}`);
  assert.ok(KNOWN.includes('info'), `ตารางสีต้องมี 'info' เพราะเป็นค่าตั้งต้นของพารามิเตอร์ แต่ได้: ${KNOWN.join(', ')}`);
});

test('ค่าตั้งต้นของพารามิเตอร์ type อยู่ในตารางสี', () => {
  assert.ok(defaultType, `อ่านค่าตั้งต้นของพารามิเตอร์ที่สองของ showToast() ไม่ได้ (${REL})`);
  assert.ok(KNOWN.includes(defaultType), `ค่าตั้งต้น '${defaultType}' ไม่มีในตารางสี ⇒ จุดเรียกที่ไม่ส่งชนิดจะไม่มีแถบสีเลย`);
});

test('ยามเดินเจอจุดเรียก showToast อย่างน้อย 300 จุด', () => {
  // ของจริงวัดได้ 360 จุดเมื่อ 2026-12-11 · ด่านนี้มีเพื่อให้ parser ที่พังทำให้เทสต์แดง
  // แทนที่จะรายงานว่า "ไม่เจอชนิดผิดเลย" เพราะมันไม่เจออะไรทั้งนั้น
  assert.ok(calls.length >= 300, `เดินเจอแค่ ${calls.length} จุด — ของจริงมีราว 360 ⇒ ตัวเดินไฟล์ของยามนี้น่าจะพัง ไม่ใช่โค้ดสะอาด`);
});

test('อาร์กิวเมนต์ที่สองทุกจุดอ่านชนิดออกได้', () => {
  assert.strictEqual(unreadable.length, 0,
    `มีจุดเรียกที่ยามอ่านชนิดไม่ออก ⇒ ยามจะเงียบกับจุดเหล่านี้ ให้แก้ยามให้อ่านได้ หรือเขียนจุดนั้นให้ชัด\n       ${unreadable.join('\n       ')}`);
});

// --- ข้อหลัก -------------------------------------------------------------------------

test('ไม่มีจุดเรียก showToast ที่ส่งชนิดนอกตารางสี', () => {
  assert.strictEqual(offenders.length, 0,
    `ชนิดที่ไม่มีในตารางสี (${KNOWN.join(', ')}) ทำให้ colors[type] เป็น undefined ⇒ แจ้งเตือนไม่มีแถบสี\n`
    + `       สีแดงของตารางนี้คือ 'danger' ⇒ แจ้งเตือนข้อผิดพลาดต้องใช้ 'danger'\n       `
    + offenders.join('\n       '));
});

console.log(`\n${passed} passed`);
