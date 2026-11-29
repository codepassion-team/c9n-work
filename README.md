<p align="center">
  <img src="./assets/prod/t3-black-web-icon-192x192.png" width="80" height="80" alt="C9N Work logo" />
</p>

<h1 align="center">C9N Work</h1>

<p align="center">Code Passion's control plane for coding agents.</p>

> **Unofficial fork.** C9N Work is an unofficial fork based on the [T3 Code](https://github.com/pingdotgg/t3code) source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. "T3 Code" and its logos are trademarks of T3 Tools, Inc. (see [TRADEMARK.md](./TRADEMARK.md)).

C9N Work runs the coding agents on your machine and gives them one interface on desktop, web, and phone. It works with Claude Code, Codex, Cursor, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent.

## Run from source

There are no C9N Work installers yet. Install [Vite+](https://viteplus.dev/guide/) (`vp` provides the pinned Node version), then:

```bash
vp i
vp run dev           # server + web
vp run dev:desktop   # Electron
```

See [docs/operations/00_development.md](./docs/operations/00_development.md) for ports, seeding, and checks.

## How it differs from T3 Code

- Name, mark, and app icons are Code Passion's.
- Data lives in `~/.c9n-work` (T3 Code uses `~/.t3`), so both apps can run on one machine without sharing a database.
- Desktop and mobile identifiers are `co.codepassion.c9nwork*`, the Electron profile is `c9n-work`, and the macOS Keychain item is `c9n-work Safe Storage`.
- URL schemes are `c9n://` and `c9n-dev://`, so links never open T3 Code.
- The desktop app installs its CLI as `c9n` (`~/.c9n-work/bin/c9n`).
- Product analytics are off unless you set `T3CODE_TELEMETRY_ENABLED=1`.
- Bug-report, docs, release-notes and star links point to this repository.

Not changed yet:

- Hosted sign-in and the C9N Connect relay are upstream's (`*.t3.codes`). A local build leaves them off (no `.env`); they stay off until Code Passion runs its own. Do not `cp .env.example .env`: it holds upstream's keys.
- The CLI's installer, `c9n update`, the background service runtime and SSH hosts still download upstream's `t3` from upstream's releases, and copy about other machines still says `t3`.
- Release downloads and update checks still read upstream's GitHub releases unless the build sets `T3CODE_DESKTOP_UPDATE_REPOSITORY` (CI on this repository sets it through `GITHUB_REPOSITORY`).
- Internal package names (`@t3tools/*`), `T3CODE_*` environment variables, the `T3` workflow API global, and code identifiers keep upstream's names, so upstream merges stay clean.
- There is no C9N Work privacy policy yet; the app's privacy link points to this repository.

## Syncing with upstream

The rebrand is a script, not hand edits. After merging `upstream/main`, run `scripts/rebrand/sync.sh` (details in [scripts/rebrand/README.md](./scripts/rebrand/README.md)).

## License

The source code is MIT licensed (see [LICENSE](./LICENSE)); the copyright notice belongs to T3 Tools Inc. The MIT license does not cover T3 Tools' trademarks; see [TRADEMARK.md](./TRADEMARK.md).
