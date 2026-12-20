use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};

struct ServerPaths {
    node_bin: PathBuf,
    server_entry: PathBuf,
    server_pkg: PathBuf,
    dist_dir: PathBuf,
    sfx_assets_dir: PathBuf,
    ffmpeg_bin: PathBuf,
    ffprobe_bin: PathBuf,
    workspace_dir: PathBuf,
    output_dir: PathBuf,
    log_file: PathBuf,
}

#[derive(Default)]
struct ServerState {
    child: Option<Child>,
    port: u16,
    output_dir: PathBuf,
    paths: Option<ServerPaths>,
}

type SharedServerState = Arc<Mutex<ServerState>>;

fn pick_available_port(preferred: u16) -> u16 {
    if TcpListener::bind(("127.0.0.1", preferred)).is_ok() {
        return preferred;
    }
    if let Ok(listener) = TcpListener::bind(("127.0.0.1", 0)) {
        if let Ok(addr) = listener.local_addr() {
            return addr.port();
        }
    }
    preferred
}

fn find_preferred_binary(bundled: PathBuf, homebrew_candidates: &[&str]) -> PathBuf {
    for candidate in homebrew_candidates {
        let p = Path::new(candidate);
        if p.exists() {
            return p.to_path_buf();
        }
    }
    bundled
}

fn resolve_server_paths(app: &AppHandle) -> Result<ServerPaths, String> {
    let resource_root = app
        .path()
        .resource_dir()
        .map_err(|e| format!("Gagal menemukan resource_dir: {e}"))?
        .join("resources");

    let node_bin = resource_root.join("bin").join("node");
    let bundled_ffmpeg = resource_root.join("bin").join("ffmpeg");
    let bundled_ffprobe = resource_root.join("bin").join("ffprobe");

    let ffmpeg_bin = find_preferred_binary(
        bundled_ffmpeg,
        &["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"],
    );
    let ffprobe_bin = find_preferred_binary(
        bundled_ffprobe,
        &["/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe"],
    );

    let server_dir = resource_root.join("server");
    let server_entry = server_dir.join("server.mjs");
    let server_pkg = server_dir.join("package.json");
    let sfx_assets_dir = server_dir.join("assets");
    let dist_dir = resource_root.join("dist");

    let docs_dir = dirs::document_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir)
        .join("KataKlip Studio");

    let workspace_dir = docs_dir.join("02 Workspace Proyek");
    let output_dir = docs_dir.join("03 Video Siap Upload");
    let log_dir = docs_dir.join("logs");

    fs::create_dir_all(&workspace_dir).map_err(|e| e.to_string())?;
    fs::create_dir_all(&output_dir).map_err(|e| e.to_string())?;
    fs::create_dir_all(&log_dir).map_err(|e| e.to_string())?;

    Ok(ServerPaths {
        node_bin,
        server_entry,
        server_pkg,
        dist_dir,
        sfx_assets_dir,
        ffmpeg_bin,
        ffprobe_bin,
        workspace_dir,
        output_dir,
        log_file: log_dir.join("desktop-server.log"),
    })
}

fn spawn_local_server(paths: &ServerPaths, port: u16) -> Result<Child, String> {
    let log_out = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(&paths.log_file)
        .map_err(|e| format!("Gagal membuka file log server: {e}"))?;
    let log_err = log_out
        .try_clone()
        .map_err(|e| format!("Gagal menduplikasi handle log server: {e}"))?;

    let path_env = format!(
        "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:{}",
        std::env::var("PATH").unwrap_or_default()
    );

    let mut cmd = Command::new(&paths.node_bin);
    cmd.arg(&paths.server_entry)
        .env("NODE_ENV", "production")
        .env("PORT", port.to_string())
        .env("PATH", path_env)
        .env("EDITOR_WORKSPACE", &paths.workspace_dir)
        .env("EDITOR_OUTPUT_DIR", &paths.output_dir)
        .env("FFMPEG_PATH", &paths.ffmpeg_bin)
        .env("FFPROBE_PATH", &paths.ffprobe_bin)
        .env("KATAKLIP_DIST_DIR", &paths.dist_dir)
        .env("KATAKLIP_PACKAGE_JSON", &paths.server_pkg)
        .env("CLIPCUT_ASSETS_DIR", &paths.sfx_assets_dir)
        .current_dir(&paths.workspace_dir)
        .stdout(Stdio::from(log_out))
        .stderr(Stdio::from(log_err));

    cmd.spawn()
        .map_err(|e| format!("Gagal menjalankan server lokal KataKlip: {e}"))
}

fn check_health(port: u16) -> bool {
    let addr = match format!("127.0.0.1:{port}").parse() {
        Ok(a) => a,
        Err(_) => return false,
    };
    let mut stream = match TcpStream::connect_timeout(&addr, Duration::from_millis(500)) {
        Ok(s) => s,
        Err(_) => return false,
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
    let req = format!(
        "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = [0u8; 256];
    match stream.read(&mut buf) {
        Ok(n) if n > 0 => {
            let head = String::from_utf8_lossy(&buf[..n]);
            head.starts_with("HTTP/1.1 200") || head.starts_with("HTTP/1.0 200")
        }
        _ => false,
    }
}

fn wait_for_server_ready(port: u16, timeout: Duration) -> bool {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if check_health(port) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    false
}

fn stop_server(state: &SharedServerState) {
    if let Ok(mut guard) = state.lock() {
        if let Some(mut child) = guard.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn start_and_navigate(app: AppHandle, state: SharedServerState) {
    std::thread::spawn(move || {
        let paths = match resolve_server_paths(&app) {
            Ok(p) => p,
            Err(err) => {
                eprintln!("[KataKlip Tauri] {err}");
                return;
            }
        };

        let port = pick_available_port(3000);
        let child = match spawn_local_server(&paths, port) {
            Ok(c) => c,
            Err(err) => {
                eprintln!("[KataKlip Tauri] {err}");
                return;
            }
        };

        if let Ok(mut guard) = state.lock() {
            guard.port = port;
            guard.output_dir = paths.output_dir.clone();
            guard.paths = Some(paths);
            guard.child = Some(child);
        }

        if wait_for_server_ready(port, Duration::from_secs(30)) {
            if let Some(window) = app.get_webview_window("main") {
                if let Ok(target_url) = tauri::Url::parse(&format!("http://127.0.0.1:{port}/")) {
                    let _ = window.navigate(target_url);
                }
            }
        } else {
            eprintln!("[KataKlip Tauri] Server lokal gagal merespons /api/health dalam 30 detik.");
        }
    });
}

fn restart_server(app: &AppHandle, state: &SharedServerState) {
    let app_clone = app.clone();
    let state_clone = Arc::clone(state);
    std::thread::spawn(move || {
        stop_server(&state_clone);
        std::thread::sleep(Duration::from_millis(400));

        let (paths_opt, port) = match state_clone.lock() {
            Ok(guard) => (
                guard.paths.as_ref().map(|p| ServerPaths {
                    node_bin: p.node_bin.clone(),
                    server_entry: p.server_entry.clone(),
                    server_pkg: p.server_pkg.clone(),
                    dist_dir: p.dist_dir.clone(),
                    sfx_assets_dir: p.sfx_assets_dir.clone(),
                    ffmpeg_bin: p.ffmpeg_bin.clone(),
                    ffprobe_bin: p.ffprobe_bin.clone(),
                    workspace_dir: p.workspace_dir.clone(),
                    output_dir: p.output_dir.clone(),
                    log_file: p.log_file.clone(),
                }),
                if guard.port > 0 {
                    pick_available_port(guard.port)
                } else {
                    pick_available_port(3000)
                },
            ),
            Err(_) => return,
        };

        let Some(paths) = paths_opt else {
            start_and_navigate(app_clone, state_clone);
            return;
        };

        if let Ok(child) = spawn_local_server(&paths, port) {
            if let Ok(mut guard) = state_clone.lock() {
                guard.port = port;
                guard.child = Some(child);
            }
            if wait_for_server_ready(port, Duration::from_secs(30)) {
                if let Some(window) = app_clone.get_webview_window("main") {
                    if let Ok(url) = tauri::Url::parse(&format!("http://127.0.0.1:{port}/")) {
                        let _ = window.navigate(url);
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                }
            }
        }
    });
}

fn open_directory_in_os(dir: &Path) {
    #[cfg(target_os = "macos")]
    {
        let _ = Command::new("open").arg(dir).spawn();
    }
    #[cfg(target_os = "linux")]
    {
        let _ = Command::new("xdg-open").arg(dir).spawn();
    }
    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("explorer").arg(dir).spawn();
    }
}

pub fn run() {
    let server_state: SharedServerState = Arc::new(Mutex::new(ServerState::default()));
    let state_for_setup = Arc::clone(&server_state);
    let state_for_events = Arc::clone(&server_state);

    let app = tauri::Builder::default()
        .setup(move |app| {
            let show_item =
                MenuItem::with_id(app, "show", "Buka KataKlip Studio", true, None::<&str>)?;
            let open_videos_item =
                MenuItem::with_id(app, "open_videos", "Buka Folder Video", true, None::<&str>)?;
            let restart_item =
                MenuItem::with_id(app, "restart", "Restart Server Lokal", true, None::<&str>)?;
            let quit_item =
                MenuItem::with_id(app, "quit", "Keluar KataKlip Studio", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[&show_item, &open_videos_item, &restart_item, &quit_item],
            )?;

            let state_for_menu = Arc::clone(&state_for_setup);
            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("KataKlip Studio")
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "open_videos" => {
                        if let Ok(guard) = state_for_menu.lock() {
                            if !guard.output_dir.as_os_str().is_empty() {
                                open_directory_in_os(&guard.output_dir);
                            }
                        }
                    }
                    "restart" => {
                        restart_server(app, &state_for_menu);
                    }
                    "quit" => {
                        stop_server(&state_for_menu);
                        app.exit(0);
                    }
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _tray = tray_builder.build(app)?;

            start_and_navigate(app.handle().clone(), Arc::clone(&state_for_setup));
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(target_os = "macos")]
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Keep the background render server alive when closing the window on macOS;
                // users can reopen from the Dock or quit cleanly from the menu bar icon.
                api.prevent_close();
                let _ = window.hide();
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (window, event);
        })
        .build(tauri::generate_context!())
        .expect("Gagal menjalankan KataKlip Studio");

    app.run(move |app_handle, event| match event {
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            if let Some(window) = app_handle.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }
        RunEvent::Exit => {
            stop_server(&state_for_events);
        }
        _ => {
            let _ = app_handle;
        }
    });
}
