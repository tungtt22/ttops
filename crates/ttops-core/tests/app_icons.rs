//! App icons: resolved from the bundle's Info.plist, only for apps in an app folder.

use std::path::Path;

use ttops_core::{
    apps::app_icon,
    platform::{Platform, TestPlatform},
};

fn write(path: &Path, bytes: &[u8]) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, bytes).unwrap();
}

fn app_with_icon(dir: &Path, name: &str, plist: &str, icns: &str) -> std::path::PathBuf {
    let app = dir.join(name);
    write(&app.join("Contents/Info.plist"), plist.as_bytes());
    write(&app.join("Contents/Resources").join(icns), b"ICNS");
    app
}

#[test]
fn resolves_icon_file_with_or_without_extension() {
    let temp = tempfile::tempdir().unwrap();
    let platform = TestPlatform::new(temp.path(), "");
    let apps = &platform.app_dirs()[0];
    let plain = app_with_icon(
        apps,
        "Plain.app",
        r#"{"CFBundleIconFile":"AppIcon"}"#,
        "AppIcon.icns",
    );
    let named = app_with_icon(
        apps,
        "Named.app",
        r#"{"CFBundleIconName":"Icon.icns"}"#,
        "Icon.icns",
    );
    // The test platform "renders" by returning the .icns bytes unchanged.
    assert_eq!(
        app_icon(&platform, &plain, 64).as_deref(),
        Some(&b"ICNS"[..])
    );
    assert_eq!(
        app_icon(&platform, &named, 64).as_deref(),
        Some(&b"ICNS"[..])
    );
}

#[test]
fn refuses_paths_outside_app_folders_and_traversal() {
    let temp = tempfile::tempdir().unwrap();
    let platform = TestPlatform::new(temp.path(), "");
    let elsewhere = app_with_icon(
        temp.path(),
        "Other.app",
        r#"{"CFBundleIconFile":"AppIcon"}"#,
        "AppIcon.icns",
    );
    assert_eq!(app_icon(&platform, &elsewhere, 64), None);

    let apps = &platform.app_dirs()[0];
    let sneaky = app_with_icon(
        apps,
        "Sneaky.app",
        r#"{"CFBundleIconFile":"../../Secret"}"#,
        "x.icns",
    );
    assert_eq!(app_icon(&platform, &sneaky, 64), None);
    assert_eq!(app_icon(&platform, &apps.join("Missing.app"), 64), None);
    assert_eq!(app_icon(&platform, &apps.join("../Plain.app"), 64), None);
}
