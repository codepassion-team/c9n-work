<p align="center">
  <img src="./assets/prod/t3-black-web-icon-192x192.png" width="80" height="80" alt="C9N Work logo" />
</p>

<h1 align="center">C9N Work</h1>

<p align="center">Code Passion's control plane for coding agents.</p>

> **Unofficial fork.** C9N Work is an unofficial fork based on the [T3 Code](https://github.com/pingdotgg/t3code) source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. "T3 Code" and its logos are trademarks of T3 Tools, Inc. (see [TRADEMARK.md](./TRADEMARK.md)).

C9N Work runs the coding agents on your machine and gives them one interface on desktop and web. It works with Claude Code, Codex, Cursor, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent.

## Install

Download the installer for your computer from the [latest release](https://github.com/codepassion-team/c9n-work/releases/latest). The builds are not signed yet, so the first launch needs one extra click.

**macOS**

1. Download `C9N-Work-<version>-arm64.dmg` for an Apple chip (M1 or newer) or `C9N-Work-<version>-x64.dmg` for an Intel Mac. Open it and drag **C9N Work (Beta)** into **Applications**.
2. Open the app. When macOS says it can't verify the developer, go to **System Settings → Privacy & Security** and click **Open Anyway**.

**Windows (x64)**

1. Download `C9N-Work-<version>-x64.exe` and run it.
2. When Windows SmartScreen says it protected your PC, click **More info**, then **Run anyway**.

From Beta 3 on, the app tells you in the sidebar when a newer release is out; **Download** opens its release page. Install it the same way as above.

## Moving from T3 Code

- On first launch, C9N Work copies your T3 Code projects, threads, history and attachments from `~/.t3` (`%USERPROFILE%\.t3` on Windows). T3 Code itself is only read, so both apps can stay installed.
- This only happens when C9N Work has no data yet. If you already opened C9N Work, it keeps its own data.
- Connected accounts (for example GitHub sign-in) are not copied. Sign in again in Settings.
- The CLI (it was `t3`) runs through the team CLI ([codepassion-team/cli](https://github.com/codepassion-team/cli)) as `c9n work <command>`, with nothing else to install. To run it on its own as `c9n-work`, install it from **Settings → c9n-work command**.

## How it differs from T3 Code

- Name, mark, and app icons are Code Passion's.
- Data lives in `~/.c9n-work` (T3 Code uses `~/.t3`), so both apps can run on one machine without sharing a database.
- Desktop and mobile identifiers are `co.codepassion.c9nwork*`, the Electron profile is `c9n-work`, and the macOS Keychain item is `c9n-work Safe Storage`.
- URL schemes are `c9n://` and `c9n-dev://`, so links never open T3 Code.
- The desktop app installs its CLI as `c9n-work` (`~/.c9n-work/bin/c9n-work`); `c9n` stays free for the team CLI.
- No product analytics: nothing is sent unless you set your own `T3CODE_TELEMETRY_HOST` and `T3CODE_TELEMETRY_KEY`.
- Bug-report, docs, release-notes and star links point to this repository.

Not changed yet:

- Hosted sign-in and the C9N Connect relay are upstream's (`*.t3.codes`), so both stay off until Code Passion runs its own. `.env.example` ships them empty.
- The CLI's installer, `c9n update`, the background service runtime and SSH hosts still download upstream's `t3` from upstream's releases, and copy about other machines still says `t3`.
- Internal package names (`@t3tools/*`), `T3CODE_*` environment variables, the `T3` workflow API global, and code identifiers keep upstream's names, so upstream merges stay clean.
- There is no C9N Work privacy policy yet; the app's privacy link points to this repository.

## Run from source

Install [Vite+](https://viteplus.dev/guide/) (`vp` provides the pinned Node version), then:

```bash
vp i
vp run dev           # server + web
vp run dev:desktop   # Electron
```

See [docs/operations/00_development.md](./docs/operations/00_development.md) for ports, seeding, and checks, and [CONTRIBUTING.md](./CONTRIBUTING.md) for how we work and how releases are built.

## Syncing with upstream

The rebrand is a script, not hand edits. After merging `upstream/main`, run `scripts/rebrand/sync.sh` (details in [scripts/rebrand/README.md](./scripts/rebrand/README.md)).

## License

The source code is MIT licensed (see [LICENSE](./LICENSE)); the copyright notice belongs to T3 Tools Inc. The MIT license does not cover T3 Tools' trademarks; see [TRADEMARK.md](./TRADEMARK.md).
