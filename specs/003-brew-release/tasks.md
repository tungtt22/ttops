# Tasks: macOS build and release via Homebrew Cask

- [x] T001 Add `bundle.macOS` (`signingIdentity "-"`, `minimumSystemVersion "13.0"`) in
      `src-tauri/tauri.conf.json`.
- [x] T002 Add cask template `packaging/homebrew/ttops.rb.tmpl` (FR-006).
- [x] T003 Add `scripts/render-cask.sh` with input validation (semver version, 64-hex sha256).
- [x] T004 Add `scripts/check-release-version.sh` (tag vs tauri.conf.json vs crate versions, FR-002).
- [x] T005 Add `.github/workflows/release.yml` (FR-001..FR-005, FR-007).
- [x] T006 Local verification: render cask, `ruby -c`, `brew style`, version-check negative case,
      universal build, `lipo -archs`, `scripts/check.sh`.
- [x] T007 Docs: README install section and `docs/release.md` (cutting a release, secret setup).
- [ ] T008 Owner: add `HOMEBREW_TAP_TOKEN`, merge the PR, push the first tag; verify SC-001..SC-003.
