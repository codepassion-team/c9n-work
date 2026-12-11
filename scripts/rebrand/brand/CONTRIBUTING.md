# Contributing to C9N Work

C9N Work is Code Passion's fork of T3 Code. This guide is for the Code Passion team.

Fixes for problems that also exist in T3 Code belong upstream at [pingdotgg/t3code](https://github.com/pingdotgg/t3code); we get them back on the next sync. Change things here when they are specific to C9N Work.

## Setup

1. Install [Vite+](https://viteplus.dev/guide/). It provides the pinned Node version and pnpm (`packageManager` in `package.json`).
2. Run `vp i`, then `vp run dev` (server + web) or `vp run dev:desktop` (Electron).
3. More detail, ports and seeding: [docs/operations/00_development.md](./docs/operations/00_development.md).

Never `cp .env.example .env` expecting C9N Connect to work: its values are empty on purpose, and it stays off until we run our own sign-in and relay.

## Branches and commits

- Never commit to `main`. Branch from `main` as `feat/…`, `fix/…`, `docs/…` or `chore/…`.
- Use [Conventional Commits](https://www.conventionalcommits.org/): `fix(server): import attachments only once`.
- Open a pull request into `main` and fill in the template: the problem, the change, and how you checked it.
- One problem per pull request.
- Don't commit `.env*`, keys, or anything from `release/`.

## Show that it works

CI must be green. A green build is not proof on its own, so say in the pull request what you actually ran:

- App or UI change: open the app and walk through the flow you changed.
- CLI change: run the real `c9n-work` command (or `c9n work` through the team CLI).
- Database change: run it on a copy of a real database, not only an empty one.
- Add or update a test that fails without your change.

Useful checks before you push: `vp run typecheck`, `vp lint`, and the tests of the package you changed (`cd apps/server && vp test run src/...`).

## Branding: use the script, not hand edits

C9N Work stays close to T3 Code so upstream updates merge cleanly. Everything that makes it C9N Work lives in [`scripts/rebrand/`](./scripts/rebrand/):

- To change a name, link, default or workflow that differs from upstream, add an edit to `scripts/rebrand/c9n-work.mjs`. A hand edit is lost on the next upstream merge.
- `README.md` and this file are generated from `scripts/rebrand/brand/`. Edit them there.
- Files that must name T3 Code (such as the T3 Code import) go in the script's `EXCLUDED_FILES`.
- After merging `upstream/main`, run `scripts/rebrand/sync.sh`, then `node scripts/rebrand/c9n-work.mjs check`.

Keep upstream's identifiers (`@t3tools/*`, `T3CODE_*`, code names). Renaming them would conflict on every merge.

## Releasing an installer

Releases are published on [GitHub Releases](https://github.com/codepassion-team/c9n-work/releases), tagged `c9n-work-v<version>`, for example `c9n-work-v1.0.0-beta.6`. The repository is public, so anyone with the link can download them.

Every release needs a new version. Installed apps check the release marked **Latest** and show "update available" only when its version is newer than their own, then open its release page to download.

C9N Work numbers its releases on its own line, apart from T3 Code's: betas count up (`1.0.0-beta.6`, `1.0.0-beta.7`), then `1.0.0`, `1.1.0` and so on. The `package.json` versions stay upstream's so merges stay clean; write the T3 Code version a release is based on in its release notes. `node scripts/rebrand/c9n-work.mjs release-version <version>` checks a version and prints that base; `release-mac.sh` runs it and refuses a T3 Code-style `0.x` version.

1. Create the release (`gh release create c9n-work-v<version> --latest=false ...`), so the team keeps the previous one until every file is attached.
2. **macOS** (on a Mac with Apple silicon; Intel needs `rustup target add x86_64-apple-darwin` and Rosetta 2):

   ```bash
   scripts/rebrand/release-mac.sh <version>   # both .dmg, the .zip files and latest-mac.yml in release/
   ```

   Attach everything it lists.

3. **Windows**: set `RELEASE_TAG` in `.github/workflows/c9n-windows-installer.yml` and open a PR with it. Its run builds the `.exe` with the same version and attaches the `.exe`, its blockmap, `latest.yml` and the checksum.
4. Install a build on a real machine and open it once, then mark the release **Latest**.

**Signed and notarized macOS builds** open without the "Apple could not verify" warning. Without the Apple credentials below, `release-mac.sh` and the release workflow still build an unsigned DMG. The signing secrets are listed in [`scripts/rebrand/README.md`](scripts/rebrand/README.md#signing-the-mac-build).

One-time setup on the release Mac:

1. Install a **Developer ID Application** certificate in the login keychain (Xcode → Settings → Accounts → Manage Certificates → + → Developer ID Application). Only the team's Account Holder can create one. Check it with `security find-identity -v -p codesigning`.
2. Store notarization credentials in the keychain. Use an app-specific password from [account.apple.com](https://account.apple.com):
   ```bash
   xcrun notarytool store-credentials c9n-work-notary --apple-id <apple-id> --team-id <TEAMID>
   ```

Then build with signing on. electron-builder signs with the Developer ID, notarizes, and staples the ticket:

```bash
T3CODE_DESKTOP_SIGNED=true APPLE_KEYCHAIN=~/Library/Keychains/login.keychain-db \
  APPLE_KEYCHAIN_PROFILE=c9n-work-notary vp run dist:desktop:dmg:arm64
```

To check the result, run `codesign -dv --verbose=4` on the app (it names the Code Passion Developer ID), then open the `.dmg` and run `spctl -a -vv "/Volumes/<volume>/C9N Work (Beta).app"`. It should report `source=Notarized Developer ID`.

Windows builds are not signed yet. That needs a code-signing certificate, so until then Windows users confirm the first launch by hand.

## Security

Report vulnerabilities privately to the Code Passion team, not in a public issue. Don't add secrets to this public repository's settings until the workflows that use them have been reviewed.
