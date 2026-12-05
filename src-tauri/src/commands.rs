use std::{
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

use serde::Serialize;
use tauri::{Emitter, State};
use ttops_core::{
    apps::scan_apps,
    cleaner::PreviewOptions,
    guard::Guard,
    model::{CleanupPreview, CleanupRun, ScanSession, Settings, StartupItem, VolumeSummary},
    rules::load_platform_catalog,
    scanner::{ProgressSink, scan_with_tools},
    settings, startup,
};

use crate::state::AppState;

fn error(message: impl ToString) -> String {
    message.to_string()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanStarted {
    scan_id: String,
}

fn cleanup_finished(run: &CleanupRun) -> serde_json::Value {
    let succeeded = run
        .results
        .iter()
        .filter(|result| matches!(result.outcome, ttops_core::model::Outcome::Succeeded))
        .count();
    serde_json::json!({
        "runId": run.id,
        "freedBytes": run.freed_bytes,
        "succeeded": succeeded,
        "skipped": run.results.len().saturating_sub(succeeded),
    })
}

struct TauriProgress {
    app: tauri::AppHandle,
    scan_id: String,
    last_sent: Mutex<Option<Instant>>,
}

impl ProgressSink for TauriProgress {
    fn step(&self, done: usize, total: usize, name: &str) {
        let _ = self.app.emit(
            "scan://step",
            serde_json::json!({"scanId": self.scan_id, "done": done, "total": total, "name": name}),
        );
    }
    fn progress(&self, current_rule: &str, items_found: usize, bytes_found: u64) {
        let mut last_sent = match self.last_sent.lock() {
            Ok(last_sent) => last_sent,
            Err(_) => return,
        };
        if last_sent.is_some_and(|last| last.elapsed() < Duration::from_millis(100)) {
            return;
        }
        *last_sent = Some(Instant::now());
        let _ = self.app.emit(
            "scan://progress",
            serde_json::json!({
                "scanId": self.scan_id,
                "currentRule": current_rule,
                "itemsFound": items_found,
                "bytesFound": bytes_found,
            }),
        );
    }
}

#[tauri::command]
pub fn get_volume_summary(state: State<'_, AppState>) -> Result<VolumeSummary, String> {
    state
        .platform
        .volume_summary()
        .ok_or_else(|| error("volume summary unavailable"))
}

#[tauri::command]
pub fn start_scan(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<ScanStarted, String> {
    let rules = load_platform_catalog(state.platform.as_ref()).map_err(error)?;
    let settings = settings::load(&state.settings_path).map_err(error)?;
    let (scan_id, cancel) = state.scans.begin()?;
    let platform = state.platform.clone();
    let container = state.container.clone();
    let tools = state.tools.clone();
    let scans = state.scans.clone();
    let app_for_scan = app.clone();
    let scan_id_for_thread = scan_id.clone();

    thread::spawn(move || {
        let progress = TauriProgress {
            app: app_for_scan.clone(),
            scan_id: scan_id_for_thread.clone(),
            last_sent: Mutex::new(None),
        };
        let session = scan_with_tools(
            scan_id_for_thread.clone(),
            platform.as_ref(),
            &rules,
            &settings,
            container.as_ref(),
            tools.as_ref(),
            cancel.as_ref(),
            &progress,
        );
        let status = session.status;
        let _ = scans.finish(session);
        let _ = app_for_scan.emit(
            "scan://finished",
            serde_json::json!({"scanId": scan_id_for_thread, "status": status}),
        );
    });

    Ok(ScanStarted { scan_id })
}

/// Opens the native folder picker. Async so the dialog does not block the UI thread.
#[tauri::command]
pub async fn pick_folder(
    state: State<'_, AppState>,
    prompt: String,
) -> Result<Option<String>, String> {
    Ok(state
        .platform
        .choose_folder(&prompt)
        .map(|path| path.to_string_lossy().into_owned()))
}

/// Existing common folders not chosen yet (Downloads, Workspace, ...).
#[tauri::command]
pub fn suggested_folders(
    state: State<'_, AppState>,
) -> Result<ttops_core::settings::SuggestedFolders, String> {
    let current = settings::load(&state.settings_path).map_err(error)?;
    Ok(ttops_core::settings::suggested_folders(
        state.platform.as_ref(),
        &current,
    ))
}

/// An installed app's icon as a `data:` URL (64 px PNG), or `None` when it has no
/// readable `.icns`. Async so rendering (which spawns `sips`) stays off the main thread.
#[tauri::command]
pub async fn get_app_icon(
    state: State<'_, AppState>,
    path: String,
) -> Result<Option<String>, String> {
    let png = ttops_core::apps::app_icon(state.platform.as_ref(), std::path::Path::new(&path), 64);
    Ok(png.map(|bytes| format!("data:image/png;base64,{}", base64(&bytes))))
}

fn base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (u32::from(chunk[0]) << 16)
            | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8)
            | u32::from(*chunk.get(2).unwrap_or(&0));
        for (index, shift) in [18, 12, 6, 0].into_iter().enumerate() {
            out.push(if index <= chunk.len() {
                TABLE[(n >> shift) as usize & 63] as char
            } else {
                '='
            });
        }
    }
    out
}

#[cfg(test)]
mod base64_tests {
    #[test]
    fn base64_matches_rfc_4648_vectors() {
        for (input, expected) in [
            ("", ""),
            ("f", "Zg=="),
            ("fo", "Zm8="),
            ("foo", "Zm9v"),
            ("foob", "Zm9vYg=="),
            ("fooba", "Zm9vYmE="),
            ("foobar", "Zm9vYmFy"),
        ] {
            assert_eq!(super::base64(input.as_bytes()), expected);
        }
    }
}

/// Scans installed apps and leftovers in the background; emits `scan://finished`.
#[tauri::command]
pub fn start_app_scan(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<ScanStarted, String> {
    let (scan_id, cancel) = state.scans.begin()?;
    let platform = state.platform.clone();
    let scans = state.scans.clone();
    let id = scan_id.clone();
    thread::spawn(move || {
        let mut session = scan_apps(platform.as_ref(), cancel.as_ref());
        session.id = id.clone();
        let status = session.status;
        let _ = scans.finish(session);
        let _ = app.emit(
            "scan://finished",
            serde_json::json!({"scanId": id, "status": status}),
        );
    });
    Ok(ScanStarted { scan_id })
}

#[tauri::command]
pub fn list_startup_items(state: State<'_, AppState>) -> Vec<StartupItem> {
    startup::list_items(state.platform.as_ref(), state.launch.as_ref())
}

#[tauri::command]
pub fn set_startup_item_enabled(
    label: String,
    enabled: bool,
    acknowledged: bool,
    state: State<'_, AppState>,
) -> Result<StartupItem, String> {
    startup::set_enabled(
        state.platform.as_ref(),
        state.launch.as_ref(),
        &state.audit,
        &label,
        enabled,
        acknowledged,
    )
    .map_err(error)
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<Settings, String> {
    settings::load(&state.settings_path).map_err(error)
}

#[tauri::command]
pub fn set_settings(settings: Settings, state: State<'_, AppState>) -> Result<Settings, String> {
    let _lock = state.settings_lock.lock().map_err(error)?;
    let validated = settings::validate(settings, &Guard::new(state.platform.as_ref()))?;
    settings::save(&state.settings_path, &validated).map_err(error)?;
    Ok(validated)
}

#[tauri::command]
pub fn cancel_scan(scan_id: String, state: State<'_, AppState>) -> Result<(), String> {
    state.scans.cancel(&scan_id)
}

#[tauri::command]
pub fn get_scan(scan_id: String, state: State<'_, AppState>) -> Result<ScanSession, String> {
    state.scans.get(&scan_id)
}

#[tauri::command]
pub fn preview_cleanup(
    scan_id: String,
    item_ids: Vec<String>,
    permanent: bool,
    remove_app_data: Option<bool>,
    quit_running: Option<bool>,
    state: State<'_, AppState>,
) -> Result<CleanupPreview, String> {
    let scan = state.scans.get(&scan_id)?;
    Ok(state.cleaner.lock().map_err(error)?.preview_with(
        &scan,
        &item_ids,
        PreviewOptions {
            permanent,
            // Uninstalls keep app data unless the user ticks the option.
            remove_app_data: remove_app_data.unwrap_or(false),
            quit_running: quit_running.unwrap_or(false),
        },
    ))
}

#[tauri::command]
pub fn run_cleanup(
    app: tauri::AppHandle,
    preview_id: String,
    acknowledge_irreversible: bool,
    state: State<'_, AppState>,
) -> Result<CleanupRun, String> {
    let run = state
        .cleaner
        .lock()
        .map_err(error)?
        .run_with_progress(&preview_id, acknowledge_irreversible, |run_id, done, total, current| {
            let _ = app.emit(
                "cleanup://progress",
                serde_json::json!({"runId": run_id, "done": done, "total": total, "current": current}),
            );
        })
        .map_err(error)?;
    app.emit("cleanup://finished", cleanup_finished(&run))
        .map_err(error)?;
    Ok(run)
}

#[cfg(test)]
mod tests {
    use super::cleanup_finished;
    use ttops_core::model::{Action, CleanupRun, ItemResult, Outcome, RunStatus, SkipReason};

    #[test]
    fn cleanup_finished_summarizes_freed_succeeded_and_skipped_results() {
        let run = CleanupRun {
            id: "run-1".into(),
            preview_id: "preview-1".into(),
            started_at: 0,
            finished_at: Some(1),
            mode: Action::Trash,
            status: RunStatus::Completed,
            items: vec![],
            results: vec![
                ItemResult {
                    item_id: "safe".into(),
                    label: "safe".into(),
                    size_bytes: 12,
                    outcome: Outcome::Succeeded,
                    reason: None,
                    message: None,
                },
                ItemResult {
                    item_id: "protected".into(),
                    label: "protected".into(),
                    size_bytes: 7,
                    outcome: Outcome::Skipped,
                    reason: Some(SkipReason::Protected),
                    message: None,
                },
            ],
            freed_bytes: 12,
        };

        let finished = cleanup_finished(&run);

        assert_eq!(finished["runId"], "run-1");
        assert_eq!(finished["freedBytes"], 12);
        assert_eq!(finished["succeeded"], 1);
        assert_eq!(finished["skipped"], 1);
    }
}
