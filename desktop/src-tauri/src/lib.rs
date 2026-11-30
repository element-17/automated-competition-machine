mod commands;
mod state;

use state::{load_initial_paths, AppState};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let config_dir = app.path().app_config_dir().ok();
            let initial_paths = load_initial_paths(config_dir);
            app.manage(AppState {
                paths: Mutex::new(initial_paths),
                runs: Mutex::new(HashMap::new()),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_context,
            commands::set_engine_paths,
            commands::bridge_call,
            commands::start_cli_run,
            commands::stop_cli_run,
            commands::list_active_runs,
            commands::open_path_in_shell,
            commands::reveal_in_explorer,
            commands::open_external_url,
            commands::read_local_file_preview,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
