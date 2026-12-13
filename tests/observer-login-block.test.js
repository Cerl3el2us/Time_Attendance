// 2026-12-13 (เจ้าของสั่ง): ผู้สังเกตการณ์ที่ยังผ่านประตูอยู่ ต้องติ๊ก "ห้าม login" ได้
// โดยประตูยังเปิด และคนสถานะปกติไม่มีทางถูกล็อกจากช่องนี้
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const SRV = read('attendance-server/backend/server.js');
const APP = read('attendance/js/app.js');
const HTML = read('attendance/index.html');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { process.exitCode = 1; console.log('  FAIL', name, '\n      ', e.message); }
}
function load(name) {
  const m = SRV.match(new RegExp(`^function ${name}\\(u\\) \\{.*\\}$`, 'm'));
  assert.ok(m, `ไม่พบ ${name}()`);
  const ctx = { isSystemAccountUser: u => u.isSystemAccount === true };
  vm.runInNewContext(`${m[0]}; this.f = ${name};`, ctx);
  return ctx.f;
}

test('ติ๊กห้าม login แล้วเข้าไม่ได้ แต่ประตูยังเปิด', () => {
  const u = { active: false, isObserver: true, loginBlocked: true };
  assert.strictEqual(load('signInBlocked')(u), true);
  assert.strictEqual(load('canOpenDoor')(u), true);
});

test('คนอื่นได้ผลเหมือนเดิม', () => {
  const blocked = load('signInBlocked');
  assert.strictEqual(blocked({ active: false, isObserver: true }), false, 'ผู้สังเกตการณ์ที่ไม่ได้ติ๊ก');
  assert.strictEqual(blocked({ active: true, loginBlocked: true }), false, 'สถานะปกติไม่สนช่องนี้');
  assert.strictEqual(blocked({ loginBlocked: true }), false, 'ไม่มีคีย์ active = ปกติ');
  assert.strictEqual(blocked({ active: false }), true, 'ระงับ');
  assert.strictEqual(blocked({ active: false, isObserver: true, loginBlocked: true, isSystemAccount: true }), false, 'บัญชีระบบ');
});

test('ทุกด่านเข้าระบบใช้ signInBlocked (login, REST, WebSocket สองจุด)', () => {
  assert.ok((SRV.match(/signInBlocked\((u|live|liveUser)\)/g) || []).length >= 5);
  assert.ok(!/live(User)?\.active === false && live(User)?\.isObserver !== true/.test(SRV), 'ยังมีด่านเก่า');
});

test('หลังบ้านรับค่าเป็น true/false เท่านั้น และตัด session เดิมเมื่อเริ่มห้าม', () => {
  assert.ok(/updates\.loginBlocked = updates\.loginBlocked === true/.test(SRV));
  assert.ok(/!wasBlocked && signInBlocked\(users\[idx\]\)/.test(SRV));
});

test('หน้าแก้ไขพนักงานมีช่องติ๊ก และส่งค่าไปตอนบันทึก', () => {
  assert.ok(HTML.includes('id="emp-login-blocked"'));
  assert.ok(/loginBlocked:\s*newLoginBlocked/.test(APP));
});

console.log(`\nobserver-login-block: ${passed} passed`);
