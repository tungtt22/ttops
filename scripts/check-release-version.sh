#!/usr/bin/env bash
# Fail unless every app version manifest equals the release version.
# Usage: scripts/check-release-version.sh <version>   (a leading "v" is accepted)
set -euo pipefail
cd "$(dirname "$0")/.."

want="${1:-}"
want="${want#v}"
if [[ ! "$want" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "check-release-version: version must be X.Y.Z or vX.Y.Z, got '${1:-}'" >&2
  exit 2
fi

tauri=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' src-tauri/tauri.conf.json | head -n1)
ui=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' ui/package.json | head -n1)
cargo=$(awk '/^\[workspace.package\]/{f=1;next} /^\[/{f=0} f && /^version *=/{gsub(/[" ]/,"");sub(/version=/,"");print;exit}' Cargo.toml)

status=0
for pair in "src-tauri/tauri.conf.json=$tauri" "ui/package.json=$ui" "Cargo.toml=$cargo"; do
  file="${pair%%=*}"
  got="${pair#*=}"
  if [[ "$got" != "$want" ]]; then
    echo "check-release-version: $file has '$got', release is '$want'" >&2
    status=1
  fi
done
[[ $status -eq 0 ]] && echo "check-release-version: all manifests at $want"
exit $status
