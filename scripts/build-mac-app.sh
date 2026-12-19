#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_NAME="KataKlip Studio.app"
APP_PATH="$ROOT_DIR/$APP_NAME"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

# 1. Pastikan skrip launcher executable & bebas quarantine
chmod +x "$ROOT_DIR/Start-Mac-Local.command" "$ROOT_DIR/Start-Mac-Server.command" "$ROOT_DIR/scripts/mac-local.sh" "$ROOT_DIR/scripts/mac-tunnel.sh" 2>/dev/null || true
xattr -d com.apple.quarantine "$ROOT_DIR/Start-Mac-Local.command" "$ROOT_DIR/Start-Mac-Server.command" 2>/dev/null || true

# 2. Buat AppleScript launcher dengan menu interaktif
APPLESCRIPT_FILE="$TMP_DIR/launcher.applescript"
cat <<'EOF' > "$APPLESCRIPT_FILE"
on run
	set appPath to POSIX path of (path to me)
	set appBundle to text 1 thru -2 of appPath
	set appParentDir to do shell script "dirname " & quoted form of appBundle
	set resDir to appPath & "Contents/Resources/"
	set rootFile to resDir & "project_dir.txt"
	set projDir to ""

	-- Prioritaskan folder tempat .app berada jika scripts/mac-local.sh ada di sana (tahan pindah folder)
	try
		set hasLocalScript to do shell script "test -f " & quoted form of (appParentDir & "/scripts/mac-local.sh") & " && echo yes || echo no"
		if hasLocalScript is "yes" then
			set projDir to appParentDir
			try
				do shell script "printf %s " & quoted form of projDir & " > " & quoted form of rootFile
			end try
		end if
	end try

	if projDir is "" then
		try
			set projDir to do shell script "cat " & quoted form of rootFile & " | tr -d '\\n\\r'"
		end try
	end if
	if projDir is "" then
		set projDir to appParentDir
	end if

	set projValid to "no"
	try
		set projValid to do shell script "test -f " & quoted form of (projDir & "/scripts/mac-local.sh") & " && echo yes || echo no"
	end try
	if projValid is not "yes" then
		display alert "Folder Proyek Tidak Ditemukan" message ("Folder proyek KataKlip Studio tidak ditemukan di:" & return & projDir & return & return & "Jika folder aplikasi baru saja dipindahkan, silakan buka KataKlip Studio.app yang berada di dalam folder baru tersebut, lalu pilih 'Pasang ke Folder Applications'.") as critical
		return
	end if

	set isRunning to false
	try
		set healthOut to do shell script "curl -fsS --max-time 1 http://127.0.0.1:3000/api/health 2>/dev/null || true"
		if healthOut contains "ok" or healthOut contains "true" then
			set isRunning to true
		end if
	end try

	if isRunning then
		set statusLine to "Status: Server AKTIF di http://localhost:3000"
		set menuItems to {"Buka Jendela Aplikasi (App Mode)", "Matikan Server", "Restart Mode Web Lokal (FFmpeg + AI)", "Restart Mode Server + Tunnel HP", "Pasang ke Folder Applications"}
		set defaultChoice to {"Buka Jendela Aplikasi (App Mode)"}
	else
		set statusLine to "Status: Server belum aktif"
		set menuItems to {"Jalankan KataKlip Studio (App Mode)", "Jalankan Server + Tunnel HP (Cloudflare)", "Pasang ke Folder Applications", "Pasang Shortcut ke Desktop"}
		set defaultChoice to {"Jalankan KataKlip Studio (App Mode)"}
	end if

	set chosen to choose from list menuItems with title "KataKlip Studio" with prompt (statusLine & return & "Pilih aksi yang ingin dijalankan:") default items defaultChoice
	if chosen is false then return
	set choiceText to item 1 of chosen

	if choiceText is "Buka Jendela Aplikasi (App Mode)" then
		do shell script "bash -lc 'for b in \"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome\" \"/Applications/Brave Browser.app/Contents/MacOS/Brave Browser\" \"/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge\" \"/Applications/Chromium.app/Contents/MacOS/Chromium\"; do if [ -x \"$b\" ]; then nohup \"$b\" --app=http://localhost:3000 --new-window >/dev/null 2>&1 & exit 0; fi; done; open http://localhost:3000'"
		return
	end if

	if choiceText is "Matikan Server" then
		do shell script "pkill -f 'tsx.*server\\.ts' >/dev/null 2>&1 || true; pkill -f 'cloudflared.*localhost:3000' >/dev/null 2>&1 || true; lsof -ti :3000 | xargs kill -9 >/dev/null 2>&1 || true"
		display notification "Server KataKlip Studio telah dimatikan." with title "KataKlip Studio"
		return
	end if

	if choiceText is "Pasang ke Folder Applications" then
		set targetApp to "/Applications/KataKlip Studio.app"
		do shell script "rm -rf " & quoted form of targetApp & " && cp -R " & quoted form of appBundle & " " & quoted form of targetApp & " && printf %s " & quoted form of projDir & " > " & quoted form of (targetApp & "/Contents/Resources/project_dir.txt")
		display notification "KataKlip Studio.app berhasil dipasang di /Applications!" with title "KataKlip Studio"
		return
	end if

	if choiceText is "Pasang Shortcut ke Desktop" then
		set desktopApp to (POSIX path of (path to desktop folder)) & "KataKlip Studio.app"
		do shell script "rm -rf " & quoted form of desktopApp & " && cp -R " & quoted form of appBundle & " " & quoted form of desktopApp & " && printf %s " & quoted form of projDir & " > " & quoted form of (desktopApp & "/Contents/Resources/project_dir.txt")
		display notification "Shortcut berhasil dipasang di Desktop!" with title "KataKlip Studio"
		return
	end if

	if choiceText contains "Restart" then
		do shell script "pkill -f 'tsx.*server\\.ts' >/dev/null 2>&1 || true; pkill -f 'cloudflared.*localhost:3000' >/dev/null 2>&1 || true; lsof -ti :3000 | xargs kill -9 >/dev/null 2>&1 || true; sleep 1"
	end if

	if choiceText contains "Web Lokal" or choiceText contains "KataKlip Studio (App Mode)" then
		display notification "Menyalakan KataKlip Studio (App Mode · FFmpeg + AI)..." with title "KataKlip Studio"
		do shell script "nohup bash -lc 'export PATH=\"/opt/homebrew/bin:/usr/local/bin:$PATH\"; cd \"$1\" && bash scripts/mac-local.sh' _ " & quoted form of projDir & " >/tmp/kataklip_app_launch.log 2>&1 &"
	else
		display notification "Menyalakan Server + Cloudflare Tunnel di Terminal..." with title "KataKlip Studio"
		tell application "Terminal"
			activate
			do script "cd " & quoted form of projDir & " && bash scripts/mac-tunnel.sh"
		end tell
	end if
end run
EOF

rm -rf "$APP_PATH"
osacompile -o "$APP_PATH" "$APPLESCRIPT_FILE"

# 3. Simpan path proyek agar .app tetap jalan walau dipindah ke Desktop / Applications / Dock
mkdir -p "$APP_PATH/Contents/Resources"
printf "%s" "$ROOT_DIR" > "$APP_PATH/Contents/Resources/project_dir.txt"

# 4. Pasang ikon aplikasi dari logo kustom scripts/assets/kataklip-app-icon.png (fallback public/icon-512.png)
ICON_SRC="$ROOT_DIR/scripts/assets/kataklip-app-icon.png"
if [ ! -f "$ICON_SRC" ]; then
  ICON_SRC="$ROOT_DIR/public/icon-512.png"
fi
if [ -f "$ICON_SRC" ] && command -v sips >/dev/null 2>&1 && command -v node >/dev/null 2>&1; then
  sips -s format png -z 256 256   "$ICON_SRC" --out "$TMP_DIR/ic_256.png" >/dev/null 2>&1 || true
  sips -s format png -z 512 512   "$ICON_SRC" --out "$TMP_DIR/ic_512.png" >/dev/null 2>&1 || true
  sips -s format png -z 1024 1024 "$ICON_SRC" --out "$TMP_DIR/ic_1024.png" >/dev/null 2>&1 || true
  node -e '
    const fs = require("fs");
    const chunks = [];
    for (const [tag, file] of [["ic08", process.argv[1]], ["ic09", process.argv[2]], ["ic10", process.argv[3]]]) {
      if (!fs.existsSync(file)) continue;
      const data = fs.readFileSync(file);
      const hdr = Buffer.alloc(8);
      hdr.write(tag, 0, 4, "ascii");
      hdr.writeUInt32BE(data.length + 8, 4);
      chunks.push(hdr, data);
    }
    if (chunks.length > 0) {
      const body = Buffer.concat(chunks);
      const top = Buffer.alloc(8);
      top.write("icns", 0, 4, "ascii");
      top.writeUInt32BE(body.length + 8, 4);
      fs.writeFileSync(process.argv[4], Buffer.concat([top, body]));
    }
  ' "$TMP_DIR/ic_256.png" "$TMP_DIR/ic_512.png" "$TMP_DIR/ic_1024.png" "$APP_PATH/Contents/Resources/applet.icns"
  rm -f "$APP_PATH/Contents/Resources/Assets.car"
  touch "$APP_PATH"
fi

echo "Selesai: $APP_PATH berhasil dibuat."
