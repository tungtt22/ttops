# Implementation Plan: UI refresh, clearer scan results and permanent uninstall

**Branch**: `005-ui-refresh` | **Spec**: [spec.md](spec.md)

## Approach

Front end stays vanilla TypeScript: design tokens with light/dark themes in `styles.css`, DOM
helpers in `ui/src/ui.ts`, static SVG icons in `ui/src/icons.ts`. Backend changes are small,
additive and covered by tests in `crates/ttops-core/tests`. No new dependencies: icons use
`sips`, the folder picker and administrator removal use `osascript`, base64 is a 20-line helper.

## Constitution check (1.3.0)

| Principle | Status |
|---|---|
| I Safety-First Cleanup | Amended (owner-approved 2026-12-05): permanent uninstall behind per-uninstall preview + irreversible acknowledgement; app data opt-in; admin prompt for non-owned bundles decided up front; guard and audit unchanged. Scans additionally exclude VCS metadata and app databases (stricter). |
| II Cross-platform | New platform methods have safe defaults (`None` / Unsupported); macOS implementations only. Windows gap noted. |
| III Modular core | OS calls live behind `Platform` (`render_icon_png`, `choose_folder`, `remove_with_admin_rights`); UI has no OS logic. |
| IV Test-first | New tests: labels, label validation, VCS/DB exclusion, step reporting, folder suggestions, app icon resolution and traversal, permanent uninstall with ack, keep app data, App Store Apple apps, base64, bytes(), Trash grouping, uninstall dialog. |
| V Lightweight, private, public-safe | No telemetry or network; `check-hardcode.sh` passes (an `@2x` icon name was dropped because it matched the email pattern). |

## Security notes

- `osascript` scripts never embed user data: paths and prompts are passed as `argv` and quoted
  with `quoted form of`.
- `get_app_icon` and administrator removal accept only bundles that pass the app-folder checks.
