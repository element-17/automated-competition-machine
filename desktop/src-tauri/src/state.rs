use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnginePaths {
    pub engine_dir: String,
    pub bridge_script: String,
    pub config_path: Option<String>,
    pub data_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedPaths {
    pub engine_dir: Option<String>,
    pub config_path: Option<String>,
    pub data_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveRun {
    pub run_id: String,
    pub label: String,
    pub command: String,
    pub pid: u32,
    pub started_at: String,
}

pub struct AppState {
    pub paths: Mutex<EnginePaths>,
    pub runs: Mutex<HashMap<String, ActiveRun>>,
}

fn find_upwards<F>(start: &Path, check: F) -> Option<PathBuf>
where
    F: Fn(&Path) -> Option<PathBuf>,
{
    let mut current = Some(start);
    let mut depth = 0;
    while let Some(dir) = current {
        if let Some(found) = check(dir) {
            return Some(found);
        }
        current = dir.parent();
        depth += 1;
        if depth > 6 {
            break;
        }
    }
    None
}

fn detect_default_paths() -> EnginePaths {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));

    let mut roots = vec![cwd.clone()];
    if let Some(ed) = exe_dir {
        roots.push(ed);
    }

    let engine_dir = roots
        .iter()
        .find_map(|root| {
            find_upwards(root, |dir| {
                // Layout A: desktop/ lives inside the core repository (e.g. `desktop` branch)
                if dir.join("package.json").is_file() && dir.join("src").join("cli.ts").is_file() {
                    return Some(dir.to_path_buf());
                }
                // Layout B: desktop/ lives alongside `automated-competition-machine/`
                let sibling = dir.join("automated-competition-machine");
                if sibling.join("package.json").is_file() {
                    return Some(sibling);
                }
                None
            })
        })
        .unwrap_or_else(|| cwd.join(".."));

    let bridge_script = roots
        .iter()
        .find_map(|root| {
            find_upwards(root, |dir| {
                let direct = dir.join("bridge").join("engine-bridge.mjs");
                if direct.is_file() {
                    return Some(direct);
                }
                let nested = dir
                    .join("desktop")
                    .join("bridge")
                    .join("engine-bridge.mjs");
                if nested.is_file() {
                    return Some(nested);
                }
                None
            })
        })
        .unwrap_or_else(|| cwd.join("bridge").join("engine-bridge.mjs"));

    EnginePaths {
        engine_dir: engine_dir.to_string_lossy().to_string(),
        bridge_script: bridge_script.to_string_lossy().to_string(),
        config_path: std::env::var("COMPETE_CONFIG").ok().filter(|v| !v.trim().is_empty()),
        data_dir: std::env::var("COMPETE_DATA_DIR").ok().filter(|v| !v.trim().is_empty()),
    }
}

pub fn load_initial_paths(config_dir: Option<PathBuf>) -> EnginePaths {
    let mut paths = detect_default_paths();
    if let Some(dir) = config_dir {
        let file = dir.join("desktop-paths.json");
        if let Ok(content) = fs::read_to_string(&file) {
            if let Ok(saved) = serde_json::from_str::<PersistedPaths>(&content) {
                if let Some(engine_dir) = saved.engine_dir.filter(|s| !s.trim().is_empty()) {
                    if Path::new(&engine_dir).exists() {
                        paths.engine_dir = engine_dir;
                    }
                }
                if saved.config_path.is_some() {
                    paths.config_path = saved.config_path.filter(|s| !s.trim().is_empty());
                }
                if saved.data_dir.is_some() {
                    paths.data_dir = saved.data_dir.filter(|s| !s.trim().is_empty());
                }
            }
        }
    }
    paths
}

pub fn save_persisted_paths(config_dir: &Path, paths: &EnginePaths) -> Result<(), String> {
    fs::create_dir_all(config_dir).map_err(|e| format!("无法创建配置目录: {e}"))?;
    let payload = PersistedPaths {
        engine_dir: Some(paths.engine_dir.clone()),
        config_path: paths.config_path.clone(),
        data_dir: paths.data_dir.clone(),
    };
    let text = serde_json::to_string_pretty(&payload)
        .map_err(|e| format!("序列化路径配置失败: {e}"))?;
    fs::write(config_dir.join("desktop-paths.json"), text)
        .map_err(|e| format!("保存路径配置失败: {e}"))
}
