# Feature Specification: macOS build and release via Homebrew Cask

**Feature Branch**: `003-brew-release`
**Created**: 2026-12-05
**Status**: Draft
**Input**: Owner request: "implement build và release qua brew cask của tôi" — build TTops in CI
and publish it through the owner's tap `tungtt22/homebrew-tap`.

## Owner decisions (2026-12-05)

- Cask lives in the existing public tap `tungtt22/homebrew-tap` (`Casks/ttops.rb`).
- No Apple Developer ID: the app is ad-hoc signed, not notarized.
- One universal (Apple Silicon + Intel) DMG.
- A release is triggered by pushing a tag `vX.Y.Z`.

## User Scenarios & Testing

### User Story 1 - Install TTops with Homebrew (Priority: P1)

A macOS user runs `brew install --cask tungtt22/tap/ttops` and gets a working `TTops.app` in
`/Applications`, on Apple Silicon or Intel.

**Acceptance Scenarios**:

1. **Given** a published release `vX.Y.Z`, **When** the user installs the cask, **Then** Homebrew
   downloads `TTops_X.Y.Z_universal.dmg`, verifies its SHA-256 and installs `TTops.app`.
2. **Given** the installed app, **When** the user opens it, **Then** it launches without the
   "app is damaged" Gatekeeper block (quarantine handled as stated in FR-006).
3. **Given** an installed older version, **When** a newer release is published and the user runs
   `brew upgrade --cask ttops`, **Then** the new version is installed.

### User Story 2 - Release by pushing a tag (Priority: P1)

The owner pushes `vX.Y.Z`; CI builds, publishes the GitHub Release, and updates the cask.

**Acceptance Scenarios**:

1. **Given** tag `vX.Y.Z` matching the app version, **When** pushed, **Then** CI runs
   `scripts/check.sh`, builds the universal DMG, publishes a GitHub Release with the DMG and its
   `.sha256`, and commits the updated `Casks/ttops.rb` to the tap.
2. **Given** a tag that does not match the app version, **When** pushed, **Then** CI fails before
   building and publishes nothing.
3. **Given** a failing quality gate, **Then** no release and no cask change are made.

## Requirements

- **FR-001**: Workflow `.github/workflows/release.yml` publishes only on tags `v*.*.*`; a manual
  `workflow_dispatch` run builds the DMG as an artefact but never publishes.
- **FR-002**: The tag version MUST equal the `version` in `src-tauri/tauri.conf.json` and in every
  workspace crate manifest; a mismatch fails the run before the build.
- **FR-003**: The quality gate `scripts/check.sh` MUST pass before the build.
- **FR-004**: The build MUST produce one `universal-apple-darwin` DMG, ad-hoc signed
  (`signingIdentity: "-"`), published as `TTops_<version>_universal.dmg`.
- **FR-005**: The GitHub Release MUST attach the DMG and `TTops_<version>_universal.dmg.sha256`.
- **FR-006**: The cask MUST pin `version` and `sha256`, require macOS 13 or later, declare a
  `livecheck`, `zap` the app's data directories, remove the `com.apple.quarantine` attribute from
  the installed `TTops.app` only (postflight), and show `caveats` stating the app is not notarized.
- **FR-007**: The cask is rendered from `packaging/homebrew/ttops.rb.tmpl` and committed to the tap
  with the `HOMEBREW_TAP_TOKEN` secret (fine-grained token, Contents read/write on the tap only),
  only after the GitHub Release is published.
- **FR-008**: No secret, personal path or email is hard-coded (constitution V,
  `scripts/check-hardcode.sh`).

## Success Criteria

- **SC-001**: `brew install --cask tungtt22/tap/ttops` then `open -a TTops` works on Apple Silicon.
- **SC-002**: `brew audit --cask tungtt22/tap/ttops` reports no errors.
- **SC-003**: `lipo -archs` on the bundled binary reports both `x86_64` and `arm64`.

## Out of scope

Windows `.msi`/winget, notarization, in-app auto-update, submission to `homebrew/cask`.
