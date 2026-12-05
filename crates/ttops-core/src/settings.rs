//! Local settings persistence. Settings never contain machine-specific defaults.

use std::fs::{File, OpenOptions};
use std::io::{self, BufReader, Write};
use std::path::Path;

use crate::guard::Guard;
use crate::model::Settings;

/// Smallest accepted large-file threshold (1 MiB).
pub const MIN_THRESHOLD_BYTES: u64 = 1 << 20;

/// Validates user-supplied settings: every project and review root must be an
/// existing, non-protected, absolute directory; repeated roots are dropped.
pub fn validate(mut settings: Settings, guard: &Guard) -> Result<Settings, String> {
    if settings.large_file_threshold_bytes < MIN_THRESHOLD_BYTES {
        return Err("largeFileThresholdTooSmall".into());
    }
    if settings.duplicate_min_bytes == 0 {
        return Err("duplicateMinBytesTooSmall".into());
    }
    settings.project_roots = validate_roots(settings.project_roots, guard)?;
    settings.review_roots = validate_roots(settings.review_roots, guard)?;
    Ok(settings)
}

fn validate_roots(
    roots: Vec<std::path::PathBuf>,
    guard: &Guard,
) -> Result<Vec<std::path::PathBuf>, String> {
    let mut valid = Vec::new();
    for root in roots {
        if !root.is_absolute() || !root.is_dir() {
            return Err(format!("notADirectory: {}", root.display()));
        }
        guard
            .check(&root)
            .map_err(|_| format!("protected: {}", root.display()))?;
        if !valid.contains(&root) {
            valid.push(root);
        }
    }
    Ok(valid)
}

#[derive(Debug, thiserror::Error)]
pub enum SettingsError {
    #[error("I/O: {0}")]
    Io(#[from] io::Error),
    #[error("JSON: {0}")]
    Json(#[from] serde_json::Error),
}

pub fn load(path: &Path) -> Result<Settings, SettingsError> {
    let Ok(file) = File::open(path) else {
        return Ok(Settings::default());
    };
    Ok(serde_json::from_reader(BufReader::new(file))?)
}

pub fn save(path: &Path, settings: &Settings) -> Result<(), SettingsError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let temporary = path.with_extension("json.tmp");
    let mut file = OpenOptions::new()
        .create(true)
        .truncate(true)
        .write(true)
        .open(&temporary)?;
    serde_json::to_writer_pretty(&mut file, settings)?;
    file.write_all(b"\n")?;
    file.sync_all()?;
    std::fs::rename(temporary, path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_settings_use_one_gib_threshold() {
        let temporary = tempfile::tempdir().unwrap();
        let settings = load(&temporary.path().join("missing.json")).unwrap();
        assert_eq!(settings.large_file_threshold_bytes, 1 << 30);
    }
    #[test]
    fn saved_settings_round_trip() {
        let temporary = tempfile::tempdir().unwrap();
        let path = temporary.path().join("settings.json");
        let settings = Settings {
            project_roots: vec![temporary.path().join("project")],
            large_file_threshold_bytes: 42,
            ..Settings::default()
        };
        save(&path, &settings).unwrap();
        assert_eq!(load(&path).unwrap(), settings);
    }
}

/// Common folders that exist on this machine and are not chosen yet, offered
/// as one-click additions in the settings panel.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SuggestedFolders {
    pub project_roots: Vec<std::path::PathBuf>,
    pub review_roots: Vec<std::path::PathBuf>,
}

const PROJECT_FOLDERS: &[&str] = &[
    "Workspace",
    "Projects",
    "Developer",
    "Code",
    "code",
    "src",
    "repos",
    "git",
];
const REVIEW_FOLDERS: &[&str] = &[
    "Downloads",
    "Desktop",
    "Documents",
    "Pictures",
    "Movies",
    "Music",
];

pub fn suggested_folders(
    platform: &dyn crate::platform::Platform,
    settings: &Settings,
) -> SuggestedFolders {
    let home = platform.home();
    let pick = |names: &[&str], chosen: &[std::path::PathBuf]| {
        let mut found: Vec<std::path::PathBuf> = Vec::new();
        for name in names {
            let path = home.join(name);
            let is_dir = std::fs::symlink_metadata(&path).is_ok_and(|meta| meta.is_dir());
            // Case-insensitive file systems report "Code" and "code" as the same folder.
            let duplicate = found.iter().any(|other| {
                other
                    .to_string_lossy()
                    .eq_ignore_ascii_case(&path.to_string_lossy())
            });
            if is_dir && !duplicate && !chosen.contains(&path) {
                found.push(path);
            }
        }
        found
    };
    SuggestedFolders {
        project_roots: pick(PROJECT_FOLDERS, &settings.project_roots),
        review_roots: pick(REVIEW_FOLDERS, &settings.review_roots),
    }
}
