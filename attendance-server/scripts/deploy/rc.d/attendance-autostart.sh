#!/bin/sh
NODE=/volume1/@appstore/Node.js_v22/usr/local/bin/node
BASE_DIR="/volume1/web/Time_Attendance/attendance-server"
BACKEND_DIR="$BASE_DIR/backend"
CF_DIR="$BASE_DIR/cloudflared"
WATCHDOG_LOG="$BASE_DIR/watchdog.log"
# SECURITY FIX 2026-08-13 (Opus audit, MEDIUM): used to live at $BASE_DIR/watchdog.pid, inside
# the world-writable `web` share -- anyone who could write there could overwrite this file's
# CONTENT (this is a file-content write, doesn't need the directory-level write the sticky bit
# above blocks) with an arbitrary pid, so the next time an admin runs `stop` (as root, via this
# same rc.d mechanism), `kill "$(cat watchdog.pid)"` would kill that attacker-chosen pid with root
# privileges. Moved next to the script itself, in the root-only-writable rc.d directory.
WATCHDOG_PIDFILE="/usr/local/etc/rc.d/attendance-watchdog.pid"

# SECURITY FIX 2026-08-13 (Opus audit, CRITICAL): the Cloudflare tunnel token used to be
# hardcoded directly in THIS file, which was Teerawat:users 755 -- world-readable, so any local
# account (or anything that got write access to the world-writable `web` share this file's
# sibling directories live under) could read it and hijack the tunnel. Moved to a separate
# credentials file that is root:root 600 -- only root (which is who runs this rc.d script) can
# read it. This script itself no longer contains the secret at all.
CF_TOKEN_FILE="$(dirname "$0")/attendance-cf-token.env"
[ -f "$CF_TOKEN_FILE" ] && . "$CF_TOKEN_FILE"

is_running() {
  ps aux | grep -F "$1" | grep -v grep > /dev/null 2>&1
}

start_backend() {
  cd "$BACKEND_DIR" && HOME="$BASE_DIR" nohup "$NODE" server.js < /dev/null >> server.log 2>&1 &
}

start_cloudflared() {
  # SECURITY FIX 2026-08-13 (Opus audit, CRITICAL): the tunnel token used to be passed via
  # --token on the command line, which is visible to any local user via `ps aux` (confirmed live
  # -- the previous version of this script leaked it that way). cloudflared reads the same value
  # from the TUNNEL_TOKEN environment variable instead, which does not appear in `ps aux` output.
  TUNNEL_TOKEN="$CF_TUNNEL_TOKEN" nohup "$CF_DIR/cloudflared" tunnel run < /dev/null >> "$CF_DIR/tunnel.log" 2>&1 &
}

# BUG FIX 2026-12-04 (เจ้าของสั่งแก้ หลังเว็บนอกออฟฟิศดับ ~6 ชม.): ของเดิมคือ
#   [ -f "$WATCHDOG_PIDFILE" ] && kill -0 "$(cat "$WATCHDOG_PIDFILE")" 2>/dev/null
# ซึ่งเชื่อ "เลข pid" อย่างเดียว ไม่ได้ถามว่าโปรเซสนั้นคือใคร ⇒ ตอบผิดได้ทั้งสองทาง:
#
#   1) ตอบ "ยังอยู่" ทั้งที่ตายแล้ว -- เลข pid ถูกระบบแจกให้โปรเซสอื่นหลังรีบูต
#      เกิดจริง 2026-11-26: DSM อัปเดตตัวเองแล้วรีบูต ไฟล์ pid ยังค้างค่าจาก 2026-10-29
#      ⇒ `start` ตอนบูตข้ามการสตาร์ต watchdog ⇒ ระบบเดินต่อ 8 วันโดยไม่มีตัวเฝ้า
#      ⇒ 2026-12-04 04:03 cloudflared อัปเดตตัวเองแล้วปิดตัวเอง ไม่มีใครกู้ ⇒ Error 1033
#      (ยืนยันด้วยการรันจริงบนสำเนาใน /tmp: ชี้ pid file ไปที่ `sleep` ได้คำตอบ ALIVE)
#
#   2) ตอบ "ตายแล้ว" ทั้งที่ยังอยู่ -- `kill -0` ล้มด้วย EPERM เมื่อผู้เรียกไม่ใช่เจ้าของ
#      โปรเซส · watchdog รันเป็น root ⇒ ใครก็ตามที่เรียกสคริปต์นี้โดยไม่ใช่ root จะได้
#      คำตอบว่าตาย แล้วสตาร์ต watchdog ซ้อนขึ้นมาอีกตัว (วัดได้จริงในการทดสอบเดียวกัน)
#
# ตัวใหม่ถาม `ps` ว่า pid นั้นมีจริงไหม **และ** ใช่ watchdog-loop ไหม ซึ่งตอบถูกทั้งสองกรณี
# และไม่ขึ้นกับสิทธิ์ของผู้เรียก · จงใจจับคำว่า watchdog-loop ไม่ใช่แค่ชื่อสคริปต์ เพราะตอน
# `start` ทำงาน โปรเซสของ `start` เองก็มีชื่อสคริปต์อยู่ใน argv เหมือนกัน
watchdog_alive() {
  [ -f "$WATCHDOG_PIDFILE" ] || return 1
  _wd_pid=$(cat "$WATCHDOG_PIDFILE" 2>/dev/null)
  case "$_wd_pid" in
    ''|*[!0-9]*) return 1 ;;
  esac
  ps -o args= -p "$_wd_pid" 2>/dev/null | grep -q 'watchdog-loop'
}

watchdog_loop() {
  while true; do
    if ! is_running "node server.js"; then
      echo "[$(date '+%Y-%m-%d %H:%M:%S')] backend down, restarting" >> "$WATCHDOG_LOG"
      start_backend
      sleep 5
    fi
    if ! is_running "cloudflared"; then
      echo "[$(date '+%Y-%m-%d %H:%M:%S')] cloudflared down, restarting" >> "$WATCHDOG_LOG"
      start_cloudflared
      sleep 5
    fi
    sleep 300
  done
}

case "$1" in
  start)
    is_running "node server.js" || start_backend
    sleep 3
    is_running "cloudflared" || start_cloudflared
    sleep 2
    if ! watchdog_alive; then
      nohup "$0" watchdog-loop < /dev/null >> "$WATCHDOG_LOG" 2>&1 &
      echo $! > "$WATCHDOG_PIDFILE"
    fi
    ;;
  watchdog-loop)
    watchdog_loop
    ;;
  stop)
    if watchdog_alive; then
      kill "$(cat "$WATCHDOG_PIDFILE")" 2>/dev/null
    fi
    rm -f "$WATCHDOG_PIDFILE"
    ;;
  status)
    is_running "node server.js" && echo "node: running" || echo "node: stopped"
    is_running "cloudflared" && echo "cloudflared: running" || echo "cloudflared: stopped"
    if watchdog_alive; then
      echo "watchdog: running (pid $(cat "$WATCHDOG_PIDFILE"))"
    else
      echo "watchdog: stopped"
    fi
    ;;
esac
exit 0
