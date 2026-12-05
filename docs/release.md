# Releasing TTops (macOS, Homebrew Cask)

Spec: `specs/003-brew-release/spec.md`. Workflow: `.github/workflows/release.yml`.

## One-time setup

1. Create a fine-grained personal access token with **Repository access: only
   `tungtt22/homebrew-tap`** and **Contents: Read and write**.
2. Add it to this repository as an Actions secret named `HOMEBREW_TAP_TOKEN`
   (Settings → Secrets and variables → Actions). Never paste it anywhere else.

## Cutting a release

1. In a PR, bump the version to `X.Y.Z` in `Cargo.toml` (`[workspace.package]`),
   `src-tauri/tauri.conf.json` and `ui/package.json`. Check locally with
   `./scripts/check-release-version.sh X.Y.Z`.
2. After the PR is merged, tag `main` and push the tag: `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. The workflow then:
   - fails early if the tag and the manifests disagree;
   - runs `scripts/check.sh`;
   - builds `TTops_X.Y.Z_universal.dmg` (Apple Silicon + Intel, ad-hoc signed);
   - publishes the GitHub Release with the DMG and its `.sha256`;
   - renders `Casks/ttops.rb` from `packaging/homebrew/ttops.rb.tmpl` and commits it to
     `tungtt22/homebrew-tap`.
4. Verify: `brew update && brew install --cask tungtt22/tap/ttops` (or `brew upgrade --cask ttops`),
   then `open -a TTops`.

A manual **Run workflow** (workflow_dispatch) only builds the DMG as a workflow artefact; it never
publishes a release or touches the tap.

## Notes

- The app is not notarized (no Apple Developer ID). The cask removes the `com.apple.quarantine`
  attribute from `TTops.app` only, and says so in its caveats. Switch to notarization when a
  Developer ID is available.
- If the `tap` job fails (for example the secret is missing or expired), fix the secret and re-run
  only that job; the published release stays valid.
- Preview the cask for any version: `./scripts/render-cask.sh X.Y.Z <sha256>`.
