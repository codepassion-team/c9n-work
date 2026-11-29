#!/usr/bin/env bash
# Re-applies the C9N Work rebrand after an upstream merge. Needs vp and Xcode's Icon Composer.
set -euo pipefail
cd "$(dirname "$0")/../.."

node scripts/rebrand/c9n-work.mjs apply
for app in web mobile desktop; do (cd "apps/$app" && vp run i18n:generate); done
node scripts/rebrand/c9n-work.mjs i18n-remap
vp run icons:export
vp run icons:export:android
node scripts/rebrand/c9n-work.mjs mac-icons
node scripts/rebrand/c9n-work.mjs context-budget
git diff --name-only --diff-filter=AMR -z -- '*.ts' '*.tsx' '*.js' '*.mjs' '*.cjs' '*.json' '*.md' '*.css' '*.yml' '*.yaml' \
  | xargs -0 vp fmt --no-error-on-unmatched-pattern
node scripts/rebrand/c9n-work.mjs check
node scripts/rebrand/c9n-work.mjs i18n-audit "${1:-upstream/main}"
