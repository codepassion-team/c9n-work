# C9N Work rebrand

C9N Work is an unofficial fork of T3 Code. The rebrand lives in `c9n-work.mjs` so it can be re-applied after every upstream merge instead of resolving the same conflicts by hand.

## After merging upstream

```bash
git merge upstream/main          # take upstream's side of conflicting brand strings
scripts/rebrand/sync.sh          # apply, i18n regenerate + remap, icons, format, check, i18n-audit
```

`sync.sh` runs `c9n-work.mjs apply`, `vp run i18n:generate` in web/mobile/desktop, `c9n-work.mjs i18n-remap <upstream ref>` (carries translations to the re-hashed keys, from the previous catalogs and then from upstream's), `vp run icons:export` and `icons:export:android` (needs Xcode's Icon Composer), `c9n-work.mjs mac-icons`, `vp fmt` on the changed files, then `check` and `i18n-audit`.

`i18n-audit` covers strings whose English only changed by the rename. Copy that `applyTargetedEdits` rewords (the guest-links description) starts untranslated; it needs a translator.

`apply` fails loudly when an exact edit no longer matches: upstream moved that code, so update the edit in `applyTargetedEdits`.

## What it changes

- "T3 Code", "T3 Connect", and product-shorthand "T3" in copy, prompts, tests, and docs.
- Bundle ids (`co.codepassion.*`), Electron profile and data home (`~/.c9n-work`).
- Bug-report and docs links in `REPOSITORY_LINK_FILES`.
- URL schemes (`t3code://` -> `c9n://`, `SCHEME_EDITS`), the packaged app name and Keychain item (`c9n-work`), and the app-control socket directory.
- The desktop app's own CLI command (`t3` -> `c9n-work`, `CLI` and `COMMAND_FILES`): its launcher, detection, help name and the copy about it. `c9n` is the team CLI ([codepassion-team/cli](https://github.com/codepassion-team/cli)), which runs it as `c9n work <args>`.
- Upstream-only CI (macOS and Expo previews, relay cleanup, PR limits, PR size, PR vouch) runs only in `pingdotgg/t3code`: a `github.repository` guard on its entry jobs, and no `pull_request_target` trigger, whose runs here all end in `startup_failure`.
- Product analytics default off, and the onboarding and Settings notices say so.
- The mark (`brand/mark.svg`, the Code Passion submark) in the web and mobile wordmarks, the DMG backgrounds, the iOS widget, and the Icon Composer layers.

## What it leaves alone, on purpose

- `LICENSE`, `TRADEMARK.md`, `CONTRIBUTING.md`, the root `AGENTS.md`/`CLAUDE.md`, any line mentioning trademarks, `apps/marketing` (T3's website and legal pages), and `packaging/aur`.
- "T3 Chat" and "T3 Tools" (other products and the copyright holder).
- Internal names: `@t3tools/*`, `T3CODE_*`, code identifiers.
- The `t3` npm package, release archives, background service runtime and SSH host runtime (all fetched from upstream), and copy about running `t3` on other machines.
- `*.t3.codes` service endpoints and every other `github.com/pingdotgg/t3code` reference (release downloads, update feeds, API calls, test fixtures).

## Icons

`mac-icons` composites the macOS pre-Tahoe safe area from Icon Composer's iOS render. It approximates the manual export in `assets/README.md`; use that export when the shadow has to match Icon Composer exactly.
