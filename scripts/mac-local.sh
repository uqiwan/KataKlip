#!/usr/bin/env bash
# ==============================================================================
# KataKlip Studio — Web Lokal MacBook (Tanpa Cloudflare / Internet Tunnel)
# Menjalankan server penuh + FFmpeg VideoToolbox langsung di MacBook
# dan membuka aplikasi otomatis di browser MacBook (http://localhost:3000).
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# Pastikan Homebrew & tool Apple Silicon (M1/M2/M3/M4) masuk PATH (penting saat dibuka lewat Finder)
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

PORT="${PORT:-3000}"
REBUILD_DIST=0
NO_OPEN=0
FRESH_START=0
PULL_REPO=0
for arg in "$@"; do
  if [ "$arg" = "--rebuild" ]; then
    REBUILD_DIST=1
  elif [ "$arg" = "--no-open" ]; then
    NO_OPEN=1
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
echo "  KataKlip Studio — Mode Web Lokal MacBook"
echo "=================================================================="
echo ""

# 1. Cek Homebrew & instal Node.js + FFmpeg bila belum ada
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

# 2. Pasang atau perbarui dependensi Node bila package.json berubah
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
CAFFEINATE_PID=""
SERVER_LOG="${LOG_DIR}/local-server.log"
: > "$SERVER_LOG"

cleanup() {
  echo ""
  echo "[Stop] Mematikan Server Web Lokal MacBook..."
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" >/dev/null 2>&1 || true
  [ -n "$CAFFEINATE_PID" ] && kill "$CAFFEINATE_PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

# 6. Jaga MacBook tetap bangun saat proses render berjalan
if command -v caffeinate >/dev/null 2>&1; then
  caffeinate -dims -w "$$" >/dev/null 2>&1 &
  CAFFEINATE_PID="$!"
  echo "[Power] Anti-Sleep Mac (caffeinate) aktif."
fi

# 7. Jalankan server Express + FFmpeg VideoToolbox di 0.0.0.0:$PORT
TSX_BIN="$ROOT_DIR/node_modules/.bin/tsx"
echo "[Server] Menyalakan Server Web Lokal di http://localhost:$PORT ..."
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
    tail -n 35 "$SERVER_LOG" || true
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
  tail -n 35 "$SERVER_LOG" || true
  exit 1
fi

# Deteksi IP Wi-Fi lokal MacBook (opsional untuk akses HP satu Wi-Fi)
LAN_IP=""
if command -v ipconfig >/dev/null 2>&1; then
  LAN_IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
fi

open_app_window() {
  local target_url="$1"
  local bin_candidates=(
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
    "/Applications/Chromium.app/Contents/MacOS/Chromium"
    "$HOME/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    "$HOME/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
  )
  for bin in "${bin_candidates[@]}"; do
    if [ -x "$bin" ]; then
      nohup "$bin" --app="$target_url" --new-window >/dev/null 2>&1 &
      return 0
    fi
  done
  if command -v open >/dev/null 2>&1; then
    open "$target_url" >/dev/null 2>&1 || true
  fi
}

LOCAL_URL="http://localhost:${PORT}"
if [ "$FRESH_START" -eq 1 ]; then
  LOCAL_URL="${LOCAL_URL}/?fresh=1"
fi
if [ "$NO_OPEN" -eq 0 ]; then
  open_app_window "$LOCAL_URL"
fi

BUILD_GIT_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo 'local')"

echo ""
echo "=================================================================="
echo "  WEB LOKAL MACBOOK SUDAH AKTIF!"
echo ""
echo "  Buka di MacBook : $LOCAL_URL"
if [ -n "$LAN_IP" ]; then
  echo "  Akses Wi-Fi HP  : http://${LAN_IP}:${PORT}"
fi
echo "  Folder Video    : $EDITOR_OUTPUT_DIR"
echo "  Log Server      : $SERVER_LOG"
echo "  Commit Build    : $BUILD_GIT_SHA"
echo "  Status Health   : $HEALTH_JSON"
echo ""
echo "  Jendela Terminal ini HARUS tetap terbuka selama memakai aplikasi."
echo "  Tekan Ctrl+C untuk mematikan server lokal."
echo "=================================================================="
echo ""

# Pantau agar script tetap berjalan sampai user menekan Ctrl+C atau menutup Terminal
while kill -0 "$SERVER_PID" >/dev/null 2>&1; do
  sleep 3
done

echo "[Info] Server lokal berhenti. Cek log di $SERVER_LOG:"
tail -n 25 "$SERVER_LOG" || true
