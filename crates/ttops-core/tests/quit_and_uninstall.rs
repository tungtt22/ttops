//! Open apps are quit (politely) before they are uninstalled.

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use ttops_core::{
    apps::scan_apps,
    audit::AuditLog,
    cleaner::{Cleaner, PreviewOptions},
    container::{ContainerImage, ContainerProvider},
    model::{Outcome, RefusalReason, SkipReason},
    platform::{Platform, TestPlatform},
};

struct NoContainers;
impl ContainerProvider for NoContainers {
    fn available(&self) -> bool {
        false
    }
    fn build_cache_bytes(&self) -> Result<u64, String> {
        Ok(0)
    }
    fn unused_images(&self) -> Result<Vec<ContainerImage>, String> {
        Ok(vec![])
    }
    fn prune_build_cache(&self) -> Result<(), String> {
        Ok(())
    }
    fn remove_image(&self, _: &str) -> Result<(), String> {
        Ok(())
    }
}

/// A test platform whose running apps can be quit (or refuse to quit).
struct Desktop {
    inner: TestPlatform,
    running: Mutex<Vec<String>>,
    quits: Mutex<Vec<String>>,
    obeys_quit: bool,
}
impl Platform for Desktop {
    fn home(&self) -> PathBuf {
        self.inner.home()
    }
    fn cache_dir(&self) -> PathBuf {
        self.inner.cache_dir()
    }
    fn data_dir(&self) -> PathBuf {
        self.inner.data_dir()
    }
    fn local_data_dir(&self) -> PathBuf {
        self.inner.local_data_dir()
    }
    fn env_var(&self, name: &str) -> Option<String> {
        self.inner.env_var(name)
    }
    fn protected_roots(&self) -> Vec<PathBuf> {
        self.inner.protected_roots()
    }
    fn catalog_source(&self) -> &'static str {
        ""
    }
    fn move_to_trash(&self, paths: &[PathBuf]) -> Result<(), trash::Error> {
        self.inner.move_to_trash(paths)
    }
    fn running_processes(&self) -> Vec<String> {
        self.running.lock().unwrap().clone()
    }
    fn volume_summary(&self) -> Option<ttops_core::model::VolumeSummary> {
        None
    }
    fn app_dirs(&self) -> Vec<PathBuf> {
        self.inner.app_dirs()
    }
    fn library_dir(&self) -> Option<PathBuf> {
        self.inner.library_dir()
    }
    fn read_plist(&self, path: &Path) -> Option<serde_json::Value> {
        self.inner.read_plist(path)
    }
    fn quit_app(&self, bundle_id: &str) -> std::io::Result<()> {
        self.quits.lock().unwrap().push(bundle_id.to_owned());
        if self.obeys_quit {
            self.running.lock().unwrap().clear();
        }
        Ok(())
    }
}

fn setup(obeys_quit: bool) -> (tempfile::TempDir, Arc<Desktop>, PathBuf) {
    let temp = tempfile::tempdir().unwrap();
    let inner = TestPlatform::new(temp.path(), "");
    let app = inner.app_dirs()[0].join("Slack.app");
    std::fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
    std::fs::write(
        app.join("Contents/Info.plist"),
        r#"{"CFBundleIdentifier":"com.tinyspeck.slackmacgap","CFBundleName":"Slack","CFBundleExecutable":"Slack"}"#,
    )
    .unwrap();
    std::fs::write(app.join("Contents/MacOS/Slack"), [0; 8]).unwrap();
    let desktop = Arc::new(Desktop {
        inner,
        running: Mutex::new(vec!["slack".into()]),
        quits: Mutex::new(vec![]),
        obeys_quit,
    });
    (temp, desktop, app)
}

fn cleaner(desktop: &Arc<Desktop>, temp: &Path) -> Cleaner {
    Cleaner::new(
        desktop.clone(),
        Arc::new(NoContainers),
        AuditLog::new(temp.join("audit.jsonl")),
    )
    .with_quit_timeout(Duration::from_millis(200))
}

const QUIT: PreviewOptions = PreviewOptions {
    permanent: false,
    remove_app_data: false,
    quit_running: true,
};

#[test]
fn open_app_is_quit_then_uninstalled() {
    let (temp, desktop, app) = setup(true);
    let session = scan_apps(desktop.as_ref(), &AtomicBool::new(false));
    let mut cleaner = cleaner(&desktop, temp.path());
    let preview = cleaner.preview_with(&session, &[session.items[0].id.clone()], QUIT);
    assert_eq!(preview.items.len(), 1, "{:?}", preview.refused);
    let run = cleaner.run(&preview.id, true).unwrap();
    assert_eq!(
        *desktop.quits.lock().unwrap(),
        vec!["com.tinyspeck.slackmacgap".to_owned()]
    );
    assert!(
        run.results.iter().all(|r| r.outcome == Outcome::Succeeded),
        "{:?}",
        run.results
    );
    assert!(!app.exists());
}

#[test]
fn app_that_does_not_quit_is_left_alone() {
    let (temp, desktop, app) = setup(false);
    let session = scan_apps(desktop.as_ref(), &AtomicBool::new(false));
    let mut cleaner = cleaner(&desktop, temp.path());
    let preview = cleaner.preview_with(&session, &[session.items[0].id.clone()], QUIT);
    let run = cleaner.run(&preview.id, true).unwrap();
    assert_eq!(run.results[0].reason, Some(SkipReason::InUse));
    assert!(
        run.results[0]
            .message
            .as_deref()
            .unwrap_or("")
            .contains("did not quit")
    );
    assert!(app.exists());
}

#[test]
fn without_the_option_open_apps_are_still_refused() {
    let (temp, desktop, app) = setup(true);
    let session = scan_apps(desktop.as_ref(), &AtomicBool::new(false));
    let mut cleaner = cleaner(&desktop, temp.path());
    let preview = cleaner.preview_with(
        &session,
        &[session.items[0].id.clone()],
        PreviewOptions {
            quit_running: false,
            ..QUIT
        },
    );
    assert!(preview.items.is_empty());
    assert_eq!(preview.refused[0].reason, RefusalReason::AppNotRemovable);
    assert!(desktop.quits.lock().unwrap().is_empty());
    assert!(app.exists());
}
