#!/usr/bin/env bash
# ==============================================================================
# KataKlip Studio — Launcher Otomatis MacBook + Cloudflare Tunnel (HTTP/2)
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# Pastikan Homebrew & tool Apple Silicon (M1/M2/M3/M4) masuk PATH (penting saat dibuka lewat Finder)
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

PORT="${PORT:-3000}"
REBUILD_DIST=0
FRESH_START=0
PULL_REPO=0
for arg in "$@"; do
  if [ "$arg" = "--rebuild" ]; then
    REBUILD_DIST=1
  elif [ "$arg" = "--fresh" ]; then
    FRESH_START=1
  elif [ "$arg" = "--pull" ]; then
    PULL_REPO=1
  fi
done

if [ "$PULL_REPO" -eq 1 ] && [ -d "$ROOT_DIR/.git" ] && command -v git >/dev/null 2>&1; then
  if [ -z "$(git status --porcelain 2>/dev/null || true)" ]; then
    echo "[Git] Menarik pembaruan terbaru (git pull --ff-only)..."
    git pull --ff-only || true
    REBUILD_DIST=1
  else
    echo "[Git] Melewati git pull karena ada perubahan lokal yang belum di-commit."
  fi
fi

echo ""
echo "=================================================================="
echo "  KataKlip Studio — Server MacBook + Cloudflare Tunnel Otomatis"
echo "=================================================================="
echo ""

# 1. Cek Homebrew & instal paket wajib otomatis bila belum ada
ensure_brew_pkg() {
  local cmd_name="$1"
  local pkg_name="$2"
  if command -v "$cmd_name" >/dev/null 2>&1; then
    return 0
  fi
  echo "[Setup] '$cmd_name' belum terpasang. Memeriksa Homebrew..."
  if ! command -v brew >/dev/null 2>&1; then
    echo ""
    echo "[PERLU TINDAKAN SEKALI] Homebrew belum terpasang di Mac ini."
    echo "Salin & jalankan perintah ini di Terminal Mac, lalu buka ulang skrip ini:"
    echo '  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
    echo ""
    exit 1
  fi
  echo "[Setup] Memasang $pkg_name secara otomatis lewat Homebrew..."
  brew install "$pkg_name"
}

ensure_brew_pkg "node" "node"
ensure_brew_pkg "ffmpeg" "ffmpeg"
ensure_brew_pkg "cloudflared" "cloudflared"

# 2. Pasang atau perbarui dependensi Node bila belum ada / package.json berubah
NEEDS_NPM_INSTALL=0
if [ ! -d "$ROOT_DIR/node_modules" ] || [ ! -x "$ROOT_DIR/node_modules/.bin/tsx" ]; then
  NEEDS_NPM_INSTALL=1
elif [ -f "$ROOT_DIR/node_modules/.package-lock.json" ] && [ "$ROOT_DIR/package.json" -nt "$ROOT_DIR/node_modules/.package-lock.json" ]; then
  NEEDS_NPM_INSTALL=1
fi

if [ "$NEEDS_NPM_INSTALL" -eq 1 ]; then
  echo "[Setup] Memasang/memperbarui dependensi aplikasi (npm install)..."
  npm install
fi

# 3. Siapkan file .env otomatis bila belum ada
if [ ! -f "$ROOT_DIR/.env" ] && [ -f "$ROOT_DIR/.env.example" ]; then
  cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
  echo "[Setup] File .env dibuat otomatis dari .env.example."
fi

# Muat .env jika ada
if [ -f "$ROOT_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT_DIR/.env" || true
  set +a
fi

# 4. Siapkan folder penyimpanan permanen & log di Documents MacBook
MAC_STUDIO_DIR="${HOME}/Documents/Gagaklip Studio"
LOG_DIR="${MAC_STUDIO_DIR}/logs"
if [ -z "${EDITOR_WORKSPACE:-}" ]; then
  export EDITOR_WORKSPACE="${MAC_STUDIO_DIR}/02 Workspace Proyek"
fi
if [ -z "${EDITOR_OUTPUT_DIR:-}" ]; then
  export EDITOR_OUTPUT_DIR="${MAC_STUDIO_DIR}/03 Video Siap Upload"
fi
mkdir -p "$EDITOR_WORKSPACE" "$EDITOR_OUTPUT_DIR" "$LOG_DIR"
echo "[Storage] Folder hasil video permanen: $EDITOR_OUTPUT_DIR"

if [ "$FRESH_START" -eq 1 ] && [ -n "${EDITOR_WORKSPACE:-}" ] && [ -d "$EDITOR_WORKSPACE" ]; then
  echo "[Fresh] Membersihkan workspace server lama ($EDITOR_WORKSPACE)..."
  rm -rf \
    "${EDITOR_WORKSPACE}/_campaigns" \
    "${EDITOR_WORKSPACE}/_arsip" \
    "${EDITOR_WORKSPACE}/_templates" \
    "${EDITOR_WORKSPACE}/_custom_presets" \
    "${EDITOR_WORKSPACE}/_staging" \
    "${EDITOR_WORKSPACE}/_tmp" \
    "${EDITOR_WORKSPACE}/_session.json" \
    "${EDITOR_WORKSPACE}/_queue.json"
  mkdir -p "${EDITOR_WORKSPACE}/_campaigns" "${EDITOR_WORKSPACE}/_arsip"
fi

# 5. Build frontend produksi bila belum ada, diminta --rebuild, atau kode berubah
if [ "$REBUILD_DIST" -ne 1 ]; then
  if [ ! -f "$ROOT_DIR/dist/index.html" ]; then
    REBUILD_DIST=1
  else
    CHECK_TARGETS=()
    [ -d "$ROOT_DIR/src" ] && CHECK_TARGETS+=("$ROOT_DIR/src")
    [ -d "$ROOT_DIR/shared" ] && CHECK_TARGETS+=("$ROOT_DIR/shared")
    [ -d "$ROOT_DIR/server" ] && CHECK_TARGETS+=("$ROOT_DIR/server")
    [ -d "$ROOT_DIR/public" ] && CHECK_TARGETS+=("$ROOT_DIR/public")
    [ -f "$ROOT_DIR/server.ts" ] && CHECK_TARGETS+=("$ROOT_DIR/server.ts")
    [ -f "$ROOT_DIR/index.html" ] && CHECK_TARGETS+=("$ROOT_DIR/index.html")
    [ -f "$ROOT_DIR/package.json" ] && CHECK_TARGETS+=("$ROOT_DIR/package.json")
    [ -f "$ROOT_DIR/vite.config.ts" ] && CHECK_TARGETS+=("$ROOT_DIR/vite.config.ts")
    if [ "${#CHECK_TARGETS[@]}" -gt 0 ]; then
      if find "${CHECK_TARGETS[@]}" -newer "$ROOT_DIR/dist/index.html" -print -quit 2>/dev/null | grep -q .; then
        echo "[Build] Terdeteksi pembaruan kode aplikasi, membangun ulang dist/..."
        REBUILD_DIST=1
      fi
    fi
  fi
fi

if [ "$REBUILD_DIST" -eq 1 ]; then
  echo "[Build] Membangun tampilan web produksi (npm run build)..."
  npm run build
fi

# Hentikan proses lama yang mungkin masih memakai port target
if command -v lsof >/dev/null 2>&1; then
  OLD_PIDS="$(lsof -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true)"
  if [ -n "$OLD_PIDS" ]; then
    echo "[Info] Menghentikan server lama di port $PORT..."
    # shellcheck disable=SC2086
    kill $OLD_PIDS >/dev/null 2>&1 || true
    sleep 1
  fi
fi

SERVER_PID=""
TUNNEL_PID=""
CAFFEINATE_PID=""
TUNNEL_LOG="${LOG_DIR}/tunnel.log"
SERVER_LOG="${LOG_DIR}/tunnel-server.log"
: > "$TUNNEL_LOG"
: > "$SERVER_LOG"

cleanup() {
  echo ""
  echo "[Stop] Mematikan Cloudflare Tunnel & Server MacBook..."
  [ -n "$TUNNEL_PID" ] && kill "$TUNNEL_PID" >/dev/null 2>&1 || true
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" >/dev/null 2>&1 || true
  [ -n "$CAFFEINATE_PID" ] && kill "$CAFFEINATE_PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

# 6. Jaga MacBook tetap bangun saat proses antrean berjalan (mencegah idle/disk sleep)
if command -v caffeinate >/dev/null 2>&1; then
  caffeinate -dims -w "$$" >/dev/null 2>&1 &
  CAFFEINATE_PID="$!"
  echo "[Power] Anti-Sleep Mac (caffeinate) aktif."
fi

# 7. Jalankan server Express + FFmpeg Hardware VideoToolbox di port 3000
TSX_BIN="$ROOT_DIR/node_modules/.bin/tsx"
echo "[Server] Menyalakan Server Video & Antrean di http://127.0.0.1:$PORT ..."
if [ -x "$TSX_BIN" ]; then
  NODE_ENV=production PORT="$PORT" "$TSX_BIN" "$ROOT_DIR/server.ts" >"$SERVER_LOG" 2>&1 &
else
  NODE_ENV=production PORT="$PORT" npx tsx "$ROOT_DIR/server.ts" >"$SERVER_LOG" 2>&1 &
fi
SERVER_PID="$!"

# Tunggu sampai /api/health merespons 200
SERVER_READY=0
HEALTH_JSON=""
for _ in $(seq 1 40); do
  if ! kill -0 "$SERVER_PID" >/dev/null 2>&1; then
    echo "[Error] Server berhenti tak terduga. Log terakhir ($SERVER_LOG):"
    tail -n 30 "$SERVER_LOG" || true
    exit 1
  fi
  if HEALTH_JSON="$(curl -fsS "http://127.0.0.1:${PORT}/api/health" 2>/dev/null)"; then
    SERVER_READY=1
    break
  fi
  sleep 0.5
done

if [ "$SERVER_READY" -ne 1 ]; then
  echo "[Error] Server gagal siap dalam 20 detik. Log ($SERVER_LOG):"
  tail -n 30 "$SERVER_LOG" || true
  exit 1
fi

LAN_IP=""
if command -v ipconfig >/dev/null 2>&1; then
  LAN_IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
fi

BUILD_GIT_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo 'local')"
echo "[Server] Siap! Commit: $BUILD_GIT_SHA · Health: $HEALTH_JSON"

# 8. Nyalakan Cloudflare Tunnel Otomatis dengan --protocol http2 (menghindari blokir UDP/QUIC ISP)
if [ -n "${CLOUDFLARE_TUNNEL_TOKEN:-}" ]; then
  echo "[Tunnel] Menyalakan Named Cloudflare Tunnel (HTTP/2, URL Permanen)..."
  cloudflared tunnel --no-autoupdate --protocol http2 run --token "$CLOUDFLARE_TUNNEL_TOKEN" >"$TUNNEL_LOG" 2>&1 &
  TUNNEL_PID="$!"
  echo ""
  echo "=================================================================="
  echo "  SERVER & TUNNEL PERMANEN SUDAH AKTIF!"
  echo "  URL Lokal MacBook : http://localhost:${PORT}"
  if [ -n "$LAN_IP" ]; then
    echo "  URL Wi-Fi Lokal   : http://${LAN_IP}:${PORT}"
  fi
  echo "  Log Tunnel        : $TUNNEL_LOG"
  echo "  Buka domain tunnel permanen Anda di browser HP / APK Android."
  echo "=================================================================="
  echo ""
else
  echo "[Tunnel] Membuat URL publik HTTPS otomatis via Cloudflare Quick Tunnel (HTTP/2)..."
  cloudflared tunnel --no-autoupdate --protocol http2 --url "http://127.0.0.1:${PORT}" >"$TUNNEL_LOG" 2>&1 &
  TUNNEL_PID="$!"

  TUNNEL_URL=""
  for _ in $(seq 1 50); do
    if ! kill -0 "$TUNNEL_PID" >/dev/null 2>&1; then
      echo "[Error] Cloudflare Tunnel berhenti. Log ($TUNNEL_LOG):"
      cat "$TUNNEL_LOG" || true
      exit 1
    fi
    TUNNEL_URL="$(grep -Eo 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" | head -n 1 || true)"
    if [ -n "$TUNNEL_URL" ]; then
      break
    fi
    sleep 0.5
  done

  if [ -n "$TUNNEL_URL" ]; then
    echo "[Tunnel] Memverifikasi koneksi HTTPS publik ke ${TUNNEL_URL}/api/health ..."
    TUNNEL_VERIFIED=0
    for _ in $(seq 1 20); do
      if curl -fsS --max-time 4 "${TUNNEL_URL}/api/health" >/dev/null 2>&1; then
        TUNNEL_VERIFIED=1
        break
      fi
      sleep 1
    done

    if command -v pbcopy >/dev/null 2>&1; then
      printf "%s" "$TUNNEL_URL" | pbcopy
      COPIED_NOTE="(URL sudah otomatis disalin ke Clipboard Mac!)"
    else
      COPIED_NOTE=""
    fi

    echo ""
    echo "=================================================================="
    echo "  SIAP DIPAKAI! ${COPIED_NOTE}"
    echo ""
    echo "  URL Publik (Cloudflare): $TUNNEL_URL"
    echo "  URL Lokal MacBook      : http://localhost:${PORT}"
    if [ -n "$LAN_IP" ]; then
      echo "  URL Wi-Fi Lokal (HP)   : http://${LAN_IP}:${PORT}"
    fi
    echo "  Log Server & Tunnel    : $LOG_DIR"
    echo ""
    if [ "$TUNNEL_VERIFIED" -eq 1 ]; then
      echo "  [OK] Tunnel HTTPS aktif dan merespons dari internet."
    else
      echo "  [PERINGATAN] URL trycloudflare belum merespons dari jaringan ini."
      echo "  Jika diblokir ISP/DNS operator Indonesia:"
      echo "  - Aktifkan DNS 1.1.1.1 / WARP di HP & MacBook, ATAU"
      echo "  - Gunakan URL Wi-Fi Lokal (http://${LAN_IP:-IP_MAC}:${PORT}) jika HP & Mac satu Wi-Fi, ATAU"
      echo "  - Jalankan Start-Mac-Local.command untuk penggunaan penuh di MacBook."
    fi
    echo "=================================================================="
    echo ""
  else
    echo "[Info] URL trycloudflare belum muncul. Cek log tunnel di $TUNNEL_LOG:"
    cat "$TUNNEL_LOG" || true
  fi
fi

# Pantau agar script tetap berjalan sampai user menekan Ctrl+C atau menutup Terminal
while kill -0 "$SERVER_PID" >/dev/null 2>&1 && kill -0 "$TUNNEL_PID" >/dev/null 2>&1; do
  sleep 3
done

echo "[Info] Salah satu proses berhenti. Cek log di $LOG_DIR:"
tail -n 20 "$SERVER_LOG" || true
tail -n 20 "$TUNNEL_LOG" || true
