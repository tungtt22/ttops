use std::path::{Path, PathBuf};

use super::{Platform, running_processes_sysinfo, volume_for};
use crate::model::{StartupScope, VolumeSummary};

pub struct MacOs {
    home: PathBuf,
}

impl MacOs {
    pub fn new() -> Option<Self> {
        Some(Self {
            home: dirs::home_dir()?,
        })
    }
}

impl Platform for MacOs {
    fn home(&self) -> PathBuf {
        self.home.clone()
    }
    fn cache_dir(&self) -> PathBuf {
        self.home.join("Library/Caches")
    }
    fn data_dir(&self) -> PathBuf {
        self.home.join("Library/Application Support")
    }
    fn local_data_dir(&self) -> PathBuf {
        self.data_dir()
    }
    fn env_var(&self, name: &str) -> Option<String> {
        std::env::var(name).ok()
    }
    fn protected_roots(&self) -> Vec<PathBuf> {
        let h = &self.home;
        let mut roots: Vec<PathBuf> = [
            "/System",
            "/bin",
            "/sbin",
            "/usr",
            "/etc",
            "/private/etc",
            "/var",
            "/private/var",
            "/Applications",
            "/Library",
        ]
        .iter()
        .map(PathBuf::from)
        .collect();
        roots.extend(
            [
                "Applications",
                "Library/Keychains",
                "Library/Mail",
                "Library/Messages",
                ".ssh",
                ".gnupg",
                ".aws",
                ".azure",
                ".kube",
                ".config/gcloud",
                ".docker/config.json",
            ]
            .iter()
            .map(|p| h.join(p)),
        );
        roots
    }
    fn catalog_source(&self) -> &'static str {
        include_str!("../../rules/macos.toml")
    }
    fn move_to_trash(&self, paths: &[PathBuf]) -> Result<(), trash::Error> {
        trash::delete_all(paths)
    }
    fn running_processes(&self) -> Vec<String> {
        running_processes_sysinfo()
    }
    fn app_dirs(&self) -> Vec<PathBuf> {
        vec![
            PathBuf::from("/Applications"),
            self.home.join("Applications"),
        ]
    }
    fn library_dir(&self) -> Option<PathBuf> {
        Some(self.home.join("Library"))
    }
    fn launch_dirs(&self) -> Vec<(PathBuf, StartupScope)> {
        vec![
            (
                self.home.join("Library/LaunchAgents"),
                StartupScope::UserAgent,
            ),
            (
                PathBuf::from("/Library/LaunchAgents"),
                StartupScope::SystemAgent,
            ),
            (
                PathBuf::from("/Library/LaunchDaemons"),
                StartupScope::SystemDaemon,
            ),
        ]
    }
    fn read_plist(&self, path: &Path) -> Option<serde_json::Value> {
        let output = std::process::Command::new("/usr/bin/plutil")
            .args(["-convert", "json", "-o", "-", "--"])
            .arg(path)
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        serde_json::from_slice(&output.stdout).ok()
    }
    /// Shows the standard macOS administrator prompt. The path is passed as an
    /// argument and quoted by AppleScript (`quoted form of`), never spliced into
    /// the script text.
    fn remove_with_admin_rights(&self, path: &Path) -> std::io::Result<()> {
        let output = std::process::Command::new("/usr/bin/osascript")
            .args([
                "-e",
                "on run argv",
                "-e",
                "do shell script \"/bin/rm -rf -- \" & quoted form of (item 1 of argv) with administrator privileges",
                "-e",
                "end run",
            ])
            .arg(path)
            .output()?;
        if output.status.success() && !path.exists() {
            return Ok(());
        }
        let message = String::from_utf8_lossy(&output.stderr).trim().to_owned();
        let kind = if message.contains("-128") {
            std::io::ErrorKind::Interrupted
        } else {
            std::io::ErrorKind::PermissionDenied
        };
        Err(std::io::Error::new(
            kind,
            if message.contains("-128") {
                "administrator password prompt was cancelled".to_owned()
            } else {
                message
            },
        ))
    }
    /// `quit` through Apple Events; the bundle id is passed as an argument. Responses
    /// are ignored so an app showing a "save changes?" sheet does not block TTops.
    fn quit_app(&self, bundle_id: &str) -> std::io::Result<()> {
        let status = std::process::Command::new("/usr/bin/osascript")
            .args([
                "-e",
                "on run argv",
                "-e",
                "ignoring application responses",
                "-e",
                "tell application id (item 1 of argv) to quit",
                "-e",
                "end ignoring",
                "-e",
                "end run",
                bundle_id,
            ])
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()?;
        if status.success() {
            Ok(())
        } else {
            Err(std::io::Error::other(
                "the app did not accept the quit request",
            ))
        }
    }
    /// Standard macOS "choose folder" sheet; the prompt is passed as an argument.
    fn choose_folder(&self, prompt: &str) -> Option<PathBuf> {
        let output = std::process::Command::new("/usr/bin/osascript")
            .args([
                "-e",
                "on run argv",
                "-e",
                "POSIX path of (choose folder with prompt (item 1 of argv))",
                "-e",
                "end run",
                prompt,
            ])
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        let text = String::from_utf8(output.stdout).ok()?;
        let path = text.trim_end_matches('\n').trim_end_matches('/');
        (!path.is_empty()).then(|| PathBuf::from(path))
    }
    fn render_icon_png(&self, icns: &Path, size: u32) -> Option<Vec<u8>> {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let out = std::env::temp_dir().join(format!(
            "ttops-icon-{}-{}.png",
            std::process::id(),
            NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        let status = std::process::Command::new("/usr/bin/sips")
            .args(["-s", "format", "png", "-Z", &size.to_string()])
            .arg(icns)
            .arg("--out")
            .arg(&out)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .ok()?;
        let png = status.success().then(|| std::fs::read(&out).ok()).flatten();
        let _ = std::fs::remove_file(&out);
        png
    }
    fn user_id(&self) -> Option<u32> {
        use std::os::unix::fs::MetadataExt;
        std::fs::metadata(&self.home).ok().map(|m| m.uid())
    }
    fn volume_summary(&self) -> Option<VolumeSummary> {
        volume_for(&self.home, Some(Path::new("/System/Volumes/Data")))
    }
}
