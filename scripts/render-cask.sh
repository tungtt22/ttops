#!/usr/bin/env bash
# Render the Homebrew cask for a release to stdout.
# Usage: scripts/render-cask.sh <version> <sha256>
set -euo pipefail
cd "$(dirname "$0")/.."

version="${1:-}"
sha256="${2:-}"

if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "render-cask: version must be X.Y.Z, got '$version'" >&2
  exit 2
fi
if [[ ! "$sha256" =~ ^[0-9a-f]{64}$ ]]; then
  echo "render-cask: sha256 must be 64 lowercase hex characters" >&2
  exit 2
fi

sed -e "s/@VERSION@/$version/" -e "s/@SHA256@/$sha256/" packaging/homebrew/ttops.rb.tmpl
