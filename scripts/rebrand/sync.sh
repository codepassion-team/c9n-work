#!/usr/bin/env bash
# Re-applies the C9N Work rebrand after an upstream merge. Needs vp and Xcode's Icon Composer.
set -euo pipefail
cd "$(dirname "$0")/../.."

node scripts/rebrand/c9n-work.mjs apply
for app in web mobile desktop; do (cd "apps/$app" && vp run i18n:generate); done
node scripts/rebrand/c9n-work.mjs i18n-remap "${1:-upstream/main}"
# The mobile apps' year in review is a built bundle that holds the web app's texts and catalogs.
node scripts/generate-mobile-wrapped.ts
vp run icons:export
vp run icons:export:android
node scripts/rebrand/c9n-work.mjs mac-icons
node scripts/rebrand/c9n-work.mjs context-budget
git diff --name-only --diff-filter=AMR -z -- '*.ts' '*.tsx' '*.js' '*.mjs' '*.cjs' '*.json' '*.md' '*.css' '*.yml' '*.yaml' \
  | xargs -0 vp fmt --no-error-on-unmatched-pattern
# Longer names can push Rust lines past rustfmt's width.
git diff --name-only --diff-filter=AMR -z -- '*.rs' | xargs -0 -r rustfmt --edition 2024
node scripts/rebrand/c9n-work.mjs check
node scripts/rebrand/c9n-work.mjs i18n-audit "${1:-upstream/main}"
# Texts only this fork has are not in upstream's catalogs.
node scripts/rebrand/c9n-work.mjs i18n-audit origin/main "${1:-upstream/main}"
