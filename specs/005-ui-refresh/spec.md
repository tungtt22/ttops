# Feature Specification: UI refresh, clearer scan results and permanent uninstall

**Feature Branch**: `005-ui-refresh`
**Created**: 2026-12-05
**Status**: Implemented, awaiting review
**Input**: Owner feedback while using v0.1.0 on macOS: "UI tệ quá", wording unclear, "49 bnB",
no visible Clean button, duplicated "Local AI models" rows, no way to tell why some apps cannot
be selected, wanted app icons, permanent uninstall with an app-data option, easier scan folder
selection and scan progress.

## Owner decisions (2026-12-05)

1. Uninstall deletes for good; the user confirms every uninstall and chooses whether to also
   delete the app's data (default: keep it). Supersedes the "Trash only" uninstall of spec 002.
2. Apple apps installed from the App Store (have `Contents/_MASReceipt/receipt`) may be
   uninstalled; built-in Apple apps (no receipt, e.g. Safari) stay blocked.
3. Large-file and duplicate scans must never offer version-control metadata or app databases.
4. Trash is shown as a single "Empty Trash" row.
5. Open apps are quit before they are uninstalled (owner request, 2026-12-05): the confirmation
   names them, TTops sends the normal Quit request (never force-kills) and skips an app that has
   not quit within 15 seconds, for example because it is waiting for the user to save.
6. Constitution amended to 1.3.0 for decisions 1, 2 and 5.

## User Scenarios & Testing

### US1 — Understand and act on scan results (P1)
1. Before the first scan, Storage shows a three-step guide and a "Scan disk now" button.
2. During a scan, a progress card shows the current step ("Checking npm cache…"), "Step n of N",
   a progress bar and what was found so far.
3. Results show sizes in decimal units ("49 GB"), one icon per kind of item, distinct names for
   items of multi-folder rules ("Local AI models · Ollama"), and Trash as one row.
4. A sticky bar always shows the selection and the Remove button.

### US2 — Choose what to scan (P1)
1. "What to scan" lists chosen folders as removable chips, offers existing common folders as
   one-click suggestions, opens the native folder picker, and still accepts a typed path.

### US3 — Uninstall apps (P1)
1. Each app shows its real icon; an app that cannot be removed shows a badge and the reason.
2. Uninstall opens a confirmation; the button stays disabled until the irreversible
   acknowledgement is ticked; "Also delete app data" is off by default.
3. Apps the user does not own are removed through the macOS administrator prompt.

## Requirements

- **FR-001** `bytes()` renders decimal units without locale compact suffixes.
- **FR-002** Rules accept optional `labels` (one per path, validated); items are named
  "<rule> · <label>"; children are named "<rule> · <file name>".
- **FR-003** Large-file and duplicate scans skip `.git`, `.hg`, `.svn` and files ending in
  `.db`, `.sqlite`, `.sqlite3`, `.db3`, `.realm` (plus `-wal`, `-shm`, `-journal`).
- **FR-004** The scanner reports each step (index, total, rule name) as `scan://step`.
- **FR-005** `suggested_folders` returns existing common folders not already chosen;
  `pick_folder` opens the OS folder picker (prompt passed as an argument).
- **FR-006** `get_app_icon` returns a 64 px PNG data URL only for bundles directly in an app
  folder whose icon name is a plain file in `Contents/Resources`.
- **FR-007** Uninstall previews are `Permanent` and require the acknowledgement;
  `preview_cleanup.removeAppData` (default false) controls leftovers.
- **FR-008** `is_builtin_apple` = Apple bundle id and no App Store receipt; only those are refused.
- **FR-009** Permanent removal of a bundle not fully owned by the user uses the OS administrator
  prompt (`osascript … with administrator privileges`, path passed as an argument), decided
  before any file is touched.
- **FR-011** `preview_cleanup.quitRunning` (Apps sends true) lets an uninstall quit an open app via
  `Platform::quit_app` (Apple Events, bundle id as an argument, responses ignored) and wait for
  its process to exit; on timeout the item is skipped as `inUse` with an explanation.
- **FR-012** The UI uses the exact serialised enum values (`permanent`, `skipped`, `cancelled`,
  `appNotRemovable`, ...), pinned by a Rust contract test; cleanup shows progress and a
  completion notification, and removed items leave the list.
- **FR-010** The app ships a real icon (`src-tauri/icons/source/icon.svg` → generated set).

## Success Criteria

- **SC-001** On the owner's Mac a scan lists no duplicated item names and no `.git`/database files.
- **SC-002** 30 of 31 installed apps show their real icon (the remaining app has no `.icns`).
- **SC-003** `scripts/check.sh` passes; each behaviour change has a test that failed first.

## Out of scope

Localising the UI to Vietnamese; Windows implementations of the folder picker, icons and
administrator removal (trait defaults return "unsupported").
