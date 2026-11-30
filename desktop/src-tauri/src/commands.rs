use base64::Engine as _;
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::state::{save_persisted_paths, ActiveRun, AppState, EnginePaths};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn configure_hidden(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

fn node_binary() -> String {
    std::env::var("COMPETE_NODE_BIN")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "node".to_string())
}

fn apply_engine_env(cmd: &mut Command, paths: &EnginePaths) {
    cmd.current_dir(&paths.engine_dir);
    cmd.env("FORCE_COLOR", "0");
    cmd.env("NO_COLOR", "1");
    if let Some(cfg) = &paths.config_path {
        if !cfg.trim().is_empty() {
            cmd.env("COMPETE_CONFIG", cfg.trim());
        }
    }
    if let Some(data_dir) = &paths.data_dir {
        if !data_dir.trim().is_empty() {
            cmd.env("COMPETE_DATA_DIR", data_dir.trim());
        }
    }
}

fn now_iso_approx() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{secs}")
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppContext {
    pub engine_dir: String,
    pub bridge_script: String,
    pub config_path: Option<String>,
    pub data_dir: Option<String>,
    pub engine_exists: bool,
    pub cli_built: bool,
    pub bridge_exists: bool,
    pub node_version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CliOutputEvent {
    run_id: String,
    stream: String,
    line: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CliExitEvent {
    run_id: String,
    code: i32,
    success: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePreview {
    pub path: String,
    pub kind: String,
    pub mime: String,
    pub size_bytes: u64,
    pub truncated: bool,
    pub content: Option<String>,
    pub data_url: Option<String>,
}

fn probe_node_version() -> Option<String> {
    let mut cmd = Command::new(node_binary());
    cmd.arg("-v");
    configure_hidden(&mut cmd);
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

fn build_context(paths: &EnginePaths) -> AppContext {
    let engine = Path::new(&paths.engine_dir);
    let bridge = Path::new(&paths.bridge_script);
    AppContext {
        engine_dir: paths.engine_dir.clone(),
        bridge_script: paths.bridge_script.clone(),
        config_path: paths.config_path.clone(),
        data_dir: paths.data_dir.clone(),
        engine_exists: engine.join("package.json").is_file(),
        cli_built: engine.join("dist").join("cli.js").is_file(),
        bridge_exists: bridge.is_file(),
        node_version: probe_node_version(),
    }
}

#[tauri::command]
pub fn get_app_context(state: State<'_, AppState>) -> Result<AppContext, String> {
    let paths = state
        .paths
        .lock()
        .map_err(|_| "状态锁异常".to_string())?
        .clone();
    Ok(build_context(&paths))
}

#[tauri::command]
pub fn set_engine_paths(
    app: AppHandle,
    state: State<'_, AppState>,
    engine_dir: String,
    config_path: Option<String>,
    data_dir: Option<String>,
) -> Result<AppContext, String> {
    let clean_engine = engine_dir.trim().to_string();
    if clean_engine.is_empty() {
        return Err("引擎项目目录不能为空".to_string());
    }
    if !Path::new(&clean_engine).is_dir() {
        return Err(format!("找不到目录：{clean_engine}"));
    }

    let updated = {
        let mut guard = state.paths.lock().map_err(|_| "状态锁异常".to_string())?;
        guard.engine_dir = clean_engine;
        guard.config_path = config_path.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        guard.data_dir = data_dir.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        guard.clone()
    };

    if let Ok(dir) = app.path().app_config_dir() {
        let _ = save_persisted_paths(&dir, &updated);
    }
    Ok(build_context(&updated))
}

#[tauri::command]
pub async fn bridge_call(
    state: State<'_, AppState>,
    action: String,
    payload: Option<Value>,
) -> Result<Value, String> {
    let paths = state
        .paths
        .lock()
        .map_err(|_| "状态锁异常".to_string())?
        .clone();

    if !Path::new(&paths.engine_dir).is_dir() {
        return Err(format!("引擎目录不存在：{}", paths.engine_dir));
    }
    if !Path::new(&paths.bridge_script).is_file() {
        return Err(format!("桥接脚本不存在：{}", paths.bridge_script));
    }

    let body = serde_json::to_string(&payload.unwrap_or(Value::Null))
        .map_err(|e| format!("序列化请求失败：{e}"))?;

    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = Command::new(node_binary());
        cmd.arg(&paths.bridge_script)
            .arg(&action)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        apply_engine_env(&mut cmd, &paths);
        configure_hidden(&mut cmd);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("无法启动 Node 桥接进程：{e}"))?;

        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(body.as_bytes());
        }

        let output = child
            .wait_with_output()
            .map_err(|e| format!("等待桥接进程失败：{e}"))?;

        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();

        if let Ok(parsed) = serde_json::from_str::<Value>(&stdout) {
            if parsed.get("ok").and_then(|v| v.as_bool()) == Some(true) {
                return Ok(parsed.get("data").cloned().unwrap_or(Value::Null));
            }
            if let Some(err_msg) = parsed.get("error").and_then(|v| v.as_str()) {
                return Err(err_msg.to_string());
            }
        }

        if !output.status.success() {
            let detail = if !stderr.is_empty() {
                stderr
            } else if !stdout.is_empty() {
                stdout
            } else {
                format!("退出码 {}", output.status.code().unwrap_or(-1))
            };
            return Err(format!("桥接调用 [{action}] 失败：{detail}"));
        }

        serde_json::from_str::<Value>(&stdout)
            .map_err(|e| format!("桥接返回了非 JSON 内容：{e} | 原始输出：{stdout}"))
    })
    .await
    .map_err(|e| format!("后台任务执行中断：{e}"))?
}

#[tauri::command]
pub fn start_cli_run(
    app: AppHandle,
    state: State<'_, AppState>,
    run_id: String,
    label: String,
    args: Vec<String>,
    verbose: Option<bool>,
) -> Result<ActiveRun, String> {
    let paths = state
        .paths
        .lock()
        .map_err(|_| "状态锁异常".to_string())?
        .clone();

    let cli_entry = Path::new(&paths.engine_dir).join("dist").join("cli.js");
    if !cli_entry.is_file() {
        return Err(format!(
            "未找到构建后的 CLI 入口：{}（请确认核心项目已执行 npm run build）",
            cli_entry.display()
        ));
    }

    let mut cmd = Command::new(node_binary());
    cmd.arg(&cli_entry);
    if let Some(cfg) = &paths.config_path {
        if !cfg.trim().is_empty() {
            cmd.arg("--config").arg(cfg.trim());
        }
    }
    for arg in &args {
        cmd.arg(arg);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    apply_engine_env(&mut cmd, &paths);
    if verbose.unwrap_or(false) {
        cmd.env("COMPETE_VERBOSE", "1");
    }
    configure_hidden(&mut cmd);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 CLI 任务失败：{e}"))?;

    let pid = child.id();
    let run = ActiveRun {
        run_id: run_id.clone(),
        label,
        command: format!("compete {}", args.join(" ")),
        pid,
        started_at: now_iso_approx(),
    };

    {
        let mut runs = state.runs.lock().map_err(|_| "状态锁异常".to_string())?;
        runs.insert(run_id.clone(), run.clone());
    }

    if let Some(stdout) = child.stdout.take() {
        let app_clone = app.clone();
        let rid = run_id.clone();
        thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            let mut buf = Vec::new();
            while let Ok(n) = reader.read_until(b'\n', &mut buf) {
                if n == 0 {
                    break;
                }
                let line = String::from_utf8_lossy(&buf)
                    .trim_end_matches(&['\r', '\n'][..])
                    .to_string();
                let _ = app_clone.emit(
                    "cli:output",
                    CliOutputEvent {
                        run_id: rid.clone(),
                        stream: "stdout".to_string(),
                        line,
                    },
                );
                buf.clear();
            }
        });
    }

    if let Some(stderr) = child.stderr.take() {
        let app_clone = app.clone();
        let rid = run_id.clone();
        thread::spawn(move || {
            let mut reader = BufReader::new(stderr);
            let mut buf = Vec::new();
            while let Ok(n) = reader.read_until(b'\n', &mut buf) {
                if n == 0 {
                    break;
                }
                let line = String::from_utf8_lossy(&buf)
                    .trim_end_matches(&['\r', '\n'][..])
                    .to_string();
                let _ = app_clone.emit(
                    "cli:output",
                    CliOutputEvent {
                        run_id: rid.clone(),
                        stream: "stderr".to_string(),
                        line,
                    },
                );
                buf.clear();
            }
        });
    }

    let app_wait = app.clone();
    let rid_wait = run_id.clone();
    thread::spawn(move || {
        let status = child.wait();
        let code = status.ok().and_then(|s| s.code()).unwrap_or(-1);
        let state_ref = app_wait.state::<AppState>();
        if let Ok(mut runs) = state_ref.runs.lock() {
            runs.remove(&rid_wait);
        };
        let _ = app_wait.emit(
            "cli:exit",
            CliExitEvent {
                run_id: rid_wait,
                code,
                success: code == 0,
            },
        );
    });

    Ok(run)
}

#[tauri::command]
pub fn stop_cli_run(state: State<'_, AppState>, run_id: String) -> Result<bool, String> {
    let pid = {
        let runs = state.runs.lock().map_err(|_| "状态锁异常".to_string())?;
        runs.get(&run_id).map(|r| r.pid)
    };

    let Some(pid) = pid else {
        return Ok(false);
    };

    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("taskkill");
        cmd.args(["/PID", &pid.to_string(), "/T", "/F"]);
        configure_hidden(&mut cmd);
        let _ = cmd.output();
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .output();
    }

    Ok(true)
}

#[tauri::command]
pub fn list_active_runs(state: State<'_, AppState>) -> Result<Vec<ActiveRun>, String> {
    let runs = state.runs.lock().map_err(|_| "状态锁异常".to_string())?;
    Ok(runs.values().cloned().collect())
}

#[tauri::command]
pub fn open_path_in_shell(path: String) -> Result<(), String> {
    let p = Path::new(path.trim());
    if !p.exists() {
        return Err(format!("路径不存在：{path}"));
    }

    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("explorer.exe");
        cmd.arg(p);
        cmd.spawn().map_err(|e| format!("打开路径失败：{e}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(p)
            .spawn()
            .map_err(|e| format!("打开路径失败：{e}"))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(p)
            .spawn()
            .map_err(|e| format!("打开路径失败：{e}"))?;
    }

    Ok(())
}

#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    let p = Path::new(path.trim());
    if !p.exists() {
        return Err(format!("文件或目录不存在：{path}"));
    }

    #[cfg(target_os = "windows")]
    {
        let normalized = p.to_string_lossy().replace('/', "\\");
        let mut cmd = Command::new("explorer.exe");
        if p.is_file() {
            cmd.arg(format!("/select,{normalized}"));
        } else {
            cmd.arg(&normalized);
        }
        cmd.spawn()
            .map_err(|e| format!("打开资源管理器失败：{e}"))?;
    }

    #[cfg(not(target_os = "windows"))]
    {
        let target = if p.is_file() {
            p.parent().unwrap_or(p)
        } else {
            p
        };
        open_path_in_shell(target.to_string_lossy().to_string())?;
    }

    Ok(())
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("仅允许打开 http:// 或 https:// 网址".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("rundll32.exe");
        cmd.args(["url.dll,FileProtocolHandler", trimmed]);
        cmd.spawn().map_err(|e| format!("打开链接失败：{e}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("打开链接失败：{e}"))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("打开链接失败：{e}"))?;
    }

    Ok(())
}

#[tauri::command]
pub fn read_local_file_preview(
    path: String,
    max_bytes: Option<usize>,
) -> Result<FilePreview, String> {
    let p = Path::new(path.trim());
    if !p.is_file() {
        return Err(format!("文件不存在：{path}"));
    }
    let meta = fs::metadata(p).map_err(|e| format!("读取文件信息失败：{e}"))?;
    let size_bytes = meta.len();
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let image_mime = match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    };

    if let Some(mime) = image_mime {
        if size_bytes > 10 * 1024 * 1024 {
            return Ok(FilePreview {
                path,
                kind: "binary".to_string(),
                mime: mime.to_string(),
                size_bytes,
                truncated: true,
                content: None,
                data_url: None,
            });
        }
        let bytes = fs::read(p).map_err(|e| format!("读取图片失败：{e}"))?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        return Ok(FilePreview {
            path,
            kind: "image".to_string(),
            mime: mime.to_string(),
            size_bytes,
            truncated: false,
            content: None,
            data_url: Some(format!("data:{mime};base64,{b64}")),
        });
    }

    let text_mime = match ext.as_str() {
        "md" | "markdown" => Some("text/markdown"),
        "txt" | "log" | "csv" | "eml" | "env" => Some("text/plain"),
        "json" | "jsonl" => Some("application/json"),
        "html" | "htm" => Some("text/html"),
        "css" => Some("text/css"),
        "js" | "mjs" | "ts" | "tsx" | "py" | "rs" | "xml" | "yaml" | "yml" => {
            Some("text/plain")
        }
        _ => None,
    };

    if let Some(mime) = text_mime {
        let limit = max_bytes.unwrap_or(200_000).min(2_000_000);
        let mut file = fs::File::open(p).map_err(|e| format!("打开文本文件失败：{e}"))?;
        let mut buf = vec![0u8; (size_bytes as usize).min(limit)];
        let read_len = file
            .read(&mut buf)
            .map_err(|e| format!("读取文本失败：{e}"))?;
        buf.truncate(read_len);
        let content = String::from_utf8_lossy(&buf).to_string();
        return Ok(FilePreview {
            path,
            kind: "text".to_string(),
            mime: mime.to_string(),
            size_bytes,
            truncated: (size_bytes as usize) > read_len,
            content: Some(content),
            data_url: None,
        });
    }

    Ok(FilePreview {
        path,
        kind: "binary".to_string(),
        mime: "application/octet-stream".to_string(),
        size_bytes,
        truncated: false,
        content: None,
        data_url: None,
    })
}
