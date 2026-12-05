# Implementation Plan: macOS build and release via Homebrew Cask

**Branch**: `003-brew-release` | **Spec**: [spec.md](spec.md)

## Summary

A tag-triggered GitHub Actions workflow on a macOS runner builds a universal, ad-hoc signed DMG
with the Tauri CLI, publishes a GitHub Release, then renders `Casks/ttops.rb` from a template in
this repo and commits it to `tungtt22/homebrew-tap`. This reuses the tap-update mechanism the owner
already runs for WorkTimeReminder (`HOMEBREW_TAP_TOKEN`, bot commit to the tap's `main`).

## Technical context

- Tauri 2.12. `tauri build --target universal-apple-darwin --bundles dmg` needs the Rust targets
  `aarch64-apple-darwin` and `x86_64-apple-darwin`.
- `bundle.macOS.signingIdentity = "-"` gives an ad-hoc signature (arm64 binaries must be signed to
  launch). `bundle.macOS.minimumSystemVersion = "13.0"` matches the constitution (macOS 13+).

## Constitution check

| Principle | Status |
|---|---|
| I Safety | Unaffected — packaging only. |
| II Cross-platform | Gap noted: this release path is macOS-only; Windows `.msi` stays out of scope ("Releases may ship macOS first"). |
| III Modular core | Unaffected. |
| IV Test-first | CI runs `scripts/check.sh` before building; cask rendering and version check are scripts testable locally. |
| V Lightweight, private, public-safe | No telemetry; the token lives only in an Actions secret; `check-hardcode.sh` runs in the gate. |

## Design

1. `release.yml` jobs: `build` (version check → `scripts/check.sh` → universal DMG → sha256 →
   artefact) → `publish` (tag only: GitHub Release) → `tap` (tag only: render cask, commit to tap).
2. `scripts/check-release-version.sh <version>` enforces FR-002.
3. `scripts/render-cask.sh <version> <sha256>` renders the template to stdout with input validation.
4. Quarantine: postflight removes `com.apple.quarantine` from `#{appdir}/TTops.app` only, plus
   caveats. Trade-off: Gatekeeper's first-launch check is skipped for this one unsigned app, which
   the user opts into by installing from the owner's tap. Replace with notarization once a
   Developer ID exists.

## Risks

- `HOMEBREW_TAP_TOKEN` missing → the `tap` job fails after the release is published; add the
  secret and re-run that job (the release stays valid).
- Tap commit goes straight to the tap's `main` by the Actions bot, as in the existing
  WorkTimeReminder flow; no agent pushes to `main`.
