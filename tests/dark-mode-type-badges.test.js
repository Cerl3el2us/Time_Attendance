// 2026-12-13 (เจ้าของเห็นป้าย Upcountry พื้นขาวในโหมดมืด): ทุกสีในตารางชนิดคำขอต้องมีกฎโหมดมืด
// และตารางเลขไมล์ต้องไม่ล้นจอแคบ 320px
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const APP = read('attendance/js/app.js');
const CSS = read('attendance/css/style.css');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { process.exitCode = 1; console.log('  FAIL', name, '\n      ', e.message); }
}

const at = APP.indexOf('function renderMyRequests()');
const table = APP.slice(APP.indexOf('const TYPE_CFG = {', at), APP.indexOf('};', APP.indexOf('const TYPE_CFG = {', at)));
const values = key => [...new Set([...table.matchAll(new RegExp(`\\b${key}:'(#[0-9a-f]{6})'`, 'g'))].map(m => m[1]))];

test('พื้นป้ายทุกสีมีกฎโหมดมืด', () => {
  const bgs = values('bg');
  assert.ok(bgs.length >= 7);
  assert.deepStrictEqual(bgs.filter(c => !CSS.includes(`[data-theme="dark"] [style*="background:${c}"]`)), []);
});

test('สีตัวอักษรป้ายทุกสีมีกฎโหมดมืด', () => {
  assert.deepStrictEqual(values('color').filter(c => !CSS.includes(`[data-theme="dark"] [style*=";color:${c}"]`)), []);
});

test('จอแคบ: หัวตารางเลขไมล์ตัดบรรทัดได้และช่องแคบลง', () => {
  const narrow = /@media \(max-width: 360px\) \{[\s\S]*?\n\}/g;
  const blocks = (CSS.match(narrow) || []).join('\n');
  assert.ok(/\.mls-table th\.mls-num \{[^}]*white-space: normal/.test(blocks), 'หัวตาราง');
  assert.ok(/\.mls-table th, \.mls-table td \{[^}]*padding: 8px 3px/.test(blocks), 'ระยะช่อง');
});

console.log(`\ndark-mode-type-badges: ${passed} passed`);
