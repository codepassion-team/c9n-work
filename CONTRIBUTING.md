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
- CLI change: run the real `c9n` command.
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

Releases are published on [GitHub Releases](https://github.com/codepassion-team/c9n-work/releases), tagged `c9n-work-v<version>-beta.<n>`. The repository is public, so anyone with the link can download them.

**macOS** (on a Mac with Apple silicon):

```bash
vp run dist:desktop:dmg:arm64   # writes release/C9N-Work-<version>-arm64.dmg
vp run dist:desktop:dmg:x64     # Intel; needs `rustup target add x86_64-apple-darwin` and Rosetta 2
```

**Windows**: run the **C9N Windows installer** workflow (`gh workflow run c9n-windows-installer.yml --ref <branch>`), then download the `c9n-work-windows-x64` artifact from the run.

Before publishing, install the build on a real machine and open it once. Attach the installers and a SHA-256 checksum to the release, and copy the install steps from the README.

**Signed and notarized macOS builds** open without the "Apple could not verify" warning. One-time setup on the release Mac:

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

To check the result, open the `.dmg` and run `spctl -a -vv "/Volumes/<volume>/C9N Work (Beta).app"`. It should report `source=Notarized Developer ID`.

Windows builds are not signed yet. That needs a code-signing certificate, so until then Windows users confirm the first launch by hand.

## Security

Report vulnerabilities privately to the Code Passion team, not in a public issue. Don't add secrets to this public repository's settings until the workflows that use them have been reviewed.
