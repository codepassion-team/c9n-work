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
- Desktop and mobile identifiers are `co.codepassion.c9nwork*`, and the Electron profile is `c9n-work`.
- Bug-report and in-app docs links point to this repository.

Not changed yet:

- The CLI is still called `t3`, and its installer, update, and npm packaging still follow upstream's release channel.
- Hosted services (sign-in, C9N Connect relay, the hosted web app) still point at upstream's `*.t3.codes` endpoints. They need Code Passion infrastructure or need to be turned off before any public build.
- URL schemes are still `t3code://` (desktop sign-in redirects to them through upstream's hosted sign-in), so links can open T3 Code when both apps are installed.
- Release downloads and update checks still read upstream's GitHub releases.
- Internal package names (`@t3tools/*`), `T3CODE_*` environment variables, the `T3` workflow API global, and code identifiers keep upstream's names, so upstream merges stay clean.

## Syncing with upstream

The rebrand is a script, not hand edits. After merging `upstream/main`, run `scripts/rebrand/sync.sh` (details in [scripts/rebrand/README.md](./scripts/rebrand/README.md)).

## License

The source code is MIT licensed (see [LICENSE](./LICENSE)); the copyright notice belongs to T3 Tools Inc. The MIT license does not cover T3 Tools' trademarks; see [TRADEMARK.md](./TRADEMARK.md).
