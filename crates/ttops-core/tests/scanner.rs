use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use ttops_core::{
    container::{ContainerImage, ContainerProvider},
    model::{Category, Rule, RuleKind, ScanStatus},
    platform::{Platform, TestPlatform},
    scanner::{NoopProgress, scan},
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

fn path_rule(kind: RuleKind, path: String) -> Rule {
    Rule {
        id: "cache".into(),
        name: "Cache".into(),
        category: Category::A,
        kind,
        paths: vec![path],
        regenerable: true,
        preselect: true,
        review_only: false,
        guidance: None,
        process_names: vec![],
        permanent_only: false,
        labels: vec![],
        outputs: vec![],
    }
}

#[test]
fn scans_children_read_only_and_skips_missing_paths() {
    let temp = tempfile::tempdir().unwrap();
    let platform = TestPlatform::new(temp.path(), "");
    let cache = platform.cache_dir().join("entries");
    std::fs::create_dir_all(cache.join("first")).unwrap();
    std::fs::write(cache.join("first/file"), b"abc").unwrap();
    std::fs::write(cache.join("second"), b"four").unwrap();
    let before = std::fs::read(cache.join("first/file")).unwrap();
    let cancel = AtomicBool::new(false);
    let session = scan(
        &platform,
        &[
            path_rule(RuleKind::Children, cache.to_string_lossy().into_owned()),
            path_rule(
                RuleKind::Dir,
                platform
                    .cache_dir()
                    .join("missing")
                    .to_string_lossy()
                    .into_owned(),
            ),
        ],
        &NoContainers,
        &cancel,
        &NoopProgress,
    );
    assert_eq!(session.status, ScanStatus::Complete);
    assert_eq!(session.items.len(), 2);
    assert_eq!(
        session
            .items
            .iter()
            .map(|item| item.size_bytes)
            .sum::<u64>(),
        7
    );
    assert!(session.items.iter().all(|item| item.preselected));
    assert_eq!(std::fs::read(cache.join("first/file")).unwrap(), before);
    assert!(session.unscanned.is_empty());
}

#[test]
fn honours_a_preexisting_cancellation_request() {
    let temp = tempfile::tempdir().unwrap();
    let platform = TestPlatform::new(temp.path(), "");
    let cancel = AtomicBool::new(true);
    let session = scan(&platform, &[], &NoContainers, &cancel, &NoopProgress);
    assert_eq!(session.status, ScanStatus::Cancelled);
    assert!(session.items.is_empty());
}

struct CancelAfterFirstProgress<'a>(&'a AtomicBool);
impl ttops_core::scanner::ProgressSink for CancelAfterFirstProgress<'_> {
    fn progress(&self, _: &str, _: usize, _: u64) {
        self.0.store(true, std::sync::atomic::Ordering::Relaxed);
    }
}

#[test]
fn cancellation_after_progress_retains_partial_read_only_results() {
    let temp = tempfile::tempdir().unwrap();
    let platform = TestPlatform::new(temp.path(), "");
    let cache = platform.cache_dir();
    std::fs::write(cache.join("first"), b"first").unwrap();
    std::fs::write(cache.join("second"), b"second").unwrap();
    let first_before = std::fs::read(cache.join("first")).unwrap();
    let second_before = std::fs::read(cache.join("second")).unwrap();
    let cancel = AtomicBool::new(false);
    let session = scan(
        &platform,
        &[
            path_rule(
                RuleKind::Dir,
                cache.join("first").to_string_lossy().into_owned(),
            ),
            path_rule(
                RuleKind::Dir,
                cache.join("second").to_string_lossy().into_owned(),
            ),
        ],
        &NoContainers,
        &cancel,
        &CancelAfterFirstProgress(&cancel),
    );

    assert_eq!(session.status, ScanStatus::Cancelled);
    assert_eq!(session.items.len(), 1);
    assert_eq!(session.items[0].size_bytes, 5);
    assert_eq!(std::fs::read(cache.join("first")).unwrap(), first_before);
    assert_eq!(std::fs::read(cache.join("second")).unwrap(), second_before);
}

#[test]
fn cancellation_interrupts_a_large_tree_within_two_seconds() {
    let temp = tempfile::tempdir().unwrap();
    let platform = TestPlatform::new(temp.path(), "");
    let tree = platform.cache_dir().join("large-tree");
    for directory in 0..160 {
        let directory = tree.join(format!("directory-{directory}"));
        std::fs::create_dir_all(&directory).unwrap();
        for file in 0..160 {
            std::fs::write(directory.join(format!("file-{file}")), b"x").unwrap();
        }
    }
    let cancel = Arc::new(AtomicBool::new(false));
    let cancel_for_thread = cancel.clone();
    let start = Instant::now();
    let worker = std::thread::spawn(move || {
        scan(
            &platform,
            &[path_rule(
                RuleKind::Dir,
                tree.to_string_lossy().into_owned(),
            )],
            &NoContainers,
            cancel_for_thread.as_ref(),
            &NoopProgress,
        )
    });
    std::thread::sleep(Duration::from_millis(5));
    cancel.store(true, Ordering::Relaxed);
    let session = worker.join().unwrap();
    assert_eq!(session.status, ScanStatus::Cancelled);
    assert!(start.elapsed() < Duration::from_secs(2));
}

#[test]
fn items_from_multi_path_and_children_rules_have_distinct_labels() {
    let temp = tempfile::tempdir().unwrap();
    let platform = TestPlatform::new(temp.path(), "");
    let ollama = platform.cache_dir().join("ollama");
    let studio = platform.cache_dir().join("studio");
    let trash = platform.cache_dir().join("bin");
    for dir in [&ollama, &studio, &trash] {
        std::fs::create_dir_all(dir).unwrap();
    }
    std::fs::write(ollama.join("m"), b"a").unwrap();
    std::fs::write(studio.join("m"), b"b").unwrap();
    std::fs::write(trash.join("old.dmg"), b"c").unwrap();
    std::fs::write(trash.join("notes.pdf"), b"d").unwrap();

    let mut models = path_rule(RuleKind::Dir, ollama.to_string_lossy().into_owned());
    models.id = "models".into();
    models.name = "Local AI models".into();
    models.paths.push(studio.to_string_lossy().into_owned());
    models.labels = vec!["Ollama".into(), "LM Studio".into()];
    let mut bin = path_rule(RuleKind::Children, trash.to_string_lossy().into_owned());
    bin.id = "bin".into();
    bin.name = "Trash".into();

    let session = scan(
        &platform,
        &[models, bin],
        &NoContainers,
        &AtomicBool::new(false),
        &NoopProgress,
    );
    let mut labels: Vec<_> = session
        .items
        .iter()
        .map(|item| item.label.as_str())
        .collect();
    labels.sort();
    assert_eq!(
        labels,
        [
            "Local AI models · LM Studio",
            "Local AI models · Ollama",
            "Trash · notes.pdf",
            "Trash · old.dmg"
        ]
    );
}

#[test]
fn single_path_rules_keep_the_plain_rule_name() {
    let temp = tempfile::tempdir().unwrap();
    let platform = TestPlatform::new(temp.path(), "");
    let dir = platform.cache_dir().join("npm");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("x"), b"a").unwrap();
    let session = scan(
        &platform,
        &[path_rule(RuleKind::Dir, dir.to_string_lossy().into_owned())],
        &NoContainers,
        &AtomicBool::new(false),
        &NoopProgress,
    );
    assert_eq!(session.items[0].label, "Cache");
}

#[derive(Default)]
struct Steps(std::sync::Mutex<Vec<(usize, usize, String)>>);
impl ttops_core::scanner::ProgressSink for Steps {
    fn progress(&self, _: &str, _: usize, _: u64) {}
    fn step(&self, done: usize, total: usize, name: &str) {
        self.0.lock().unwrap().push((done, total, name.to_owned()));
    }
}

#[test]
fn reports_each_step_with_its_position_and_name() {
    let temp = tempfile::tempdir().unwrap();
    let platform = TestPlatform::new(temp.path(), "");
    let mut first = path_rule(RuleKind::Dir, "~/a".into());
    first.name = "First cache".into();
    let mut second = path_rule(RuleKind::Dir, "~/b".into());
    second.id = "second".into();
    second.name = "Second cache".into();
    let steps = Steps::default();
    scan(
        &platform,
        &[first, second],
        &NoContainers,
        &AtomicBool::new(false),
        &steps,
    );
    assert_eq!(
        *steps.0.lock().unwrap(),
        vec![
            (0, 2, "First cache".to_owned()),
            (1, 2, "Second cache".to_owned())
        ]
    );
}
