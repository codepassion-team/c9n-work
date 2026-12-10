#!/usr/bin/env node
// Re-applies the C9N Work rebrand on top of upstream t3code; idempotent.
// Commands: apply, i18n-remap, check, mac-icons, i18n-audit [ref], merge-latest-mac. Order: scripts/rebrand/README.md.

import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const ROOT = NodePath.resolve(import.meta.dirname, "../..");
const BRAND_DIR = NodePath.join(ROOT, "scripts/rebrand/brand");
const SIDECAR = NodePath.join(ROOT, "scripts/rebrand/.i18n-sidecar.json");

const PRODUCT = "C9N Work";

// Upstream's own text, legal text and T3's website are not ours to rename.
const EXCLUDED_PREFIXES = [
  ".repos/",
  "third-party-licenses/",
  "apps/marketing/",
  "packaging/aur/",
  // pnpm-lock.yaml pins each patch's hash; editing one breaks frozen installs.
  "patches/",
  "scripts/rebrand/",
];
const EXCLUDED_FILES = new Set([
  "LICENSE",
  "TRADEMARK.md",
  "AGENTS.md",
  "CLAUDE.md",
  "README.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  ".github/SECURITY.md",
  "pnpm-lock.yaml",
  // Imports T3 Code's data, so it names T3 Code.
  "apps/server/src/persistence/importT3Code.ts",
  "apps/server/src/persistence/importT3Code.test.ts",
  // Tests packaging/aur, which keeps upstream's asset names.
  "scripts/aur-release.test.ts",
]);
const EXCLUDED_EXTENSIONS = new Set();
// Search and speech tests use "T3 Code" as sample text against lowercase queries ("t3co").
const SAMPLE_TEXT_TESTS = new Set([
  "packages/shared/src/paletteSearch.test.ts",
  "packages/shared/src/speech.test.ts",
  "apps/server/src/speech/SpeechService.test.ts",
]);
// Lines about trademarks must keep naming T3 Code truthfully.
const PROTECTED_LINE = /trademark/i;

const TEXT_RULES = [
  // Wordmark split by markup: <b>T3</b> Code.
  [/\bT3(<\/[a-zA-Z]+>)(\s*)Code\b/g, "C9N$1$2Work"],
  [/T3 Code/g, PRODUCT],
  [/T3-Code/g, "C9N-Work"],
  [/T3 Connect/g, "C9N Connect"],
  [/com\.t3tools\.T3Code/g, "co.codepassion.C9NWork"],
  [/com\.t3tools\.t3code/g, "co.codepassion.c9nwork"],
  [/com\.t3tools\./g, "co.codepassion."],
  [/X-T3Code-/g, "X-C9NWork-"],
  // Encoded spaces in URLs and form bodies, and the bundle id inside test regexes.
  [/T3(\+|%20)Code/g, "C9N$1Work"],
  [/T3(\+|%20)Connect/g, "C9N$1Connect"],
  [/com\\\.t3tools\\\.t3code/g, "co\\.codepassion\\.c9nwork"],
  [/com\\\.t3tools\\\./g, "co\\.codepassion\\."],
  // Electron profile.
  [/\bt3code-v2\b/g, "c9n-work"],
  // Troubleshooting anchors follow the rebranded headings in docs/user/t3-connect-troubleshooting.md.
  [
    /the-tunnel-works-but-t3-code-does-not-answer/g,
    "the-tunnel-works-but-c9n-work-does-not-answer",
  ],
  [
    /the-t3-connect-address-does-not-resolve-or-answer/g,
    "the-c9n-connect-address-does-not-resolve-or-answer",
  ],
  [/this-device-cant-reach-t3-connect/g, "this-device-cant-reach-c9n-connect"],
  [/the-host-runs-an-older-t3-code/g, "the-host-runs-an-older-c9n-work"],
  [/\bt3-connect-returned-an-error/g, "c9n-connect-returned-an-error"],
  // Agents label tools with the MCP server's display name, now "C9N Work"; match both names.
  [/(?<!\(\?:)t3\[-_ \]\?code/g, "(?:t3[-_ ]?code|c9n[-_ ]?work)"],
];

// Where to report bugs and read docs. Release downloads, update feeds, API calls, fixtures and
// evals keep upstream's repository until C9N Work publishes its own releases.
const REPOSITORY_LINK_FILES = new Set([
  ".github/ISSUE_TEMPLATE/bug_report.yml",
  ".github/ISSUE_TEMPLATE/config.yml",
  ".github/scripts/test-delta.cjs",
  // triagePrompt.ts embeds this file and a test keeps the two byte-identical.
  ".github/triage/PLAYBOOK.md",
  "apps/desktop/gnome-extension/metadata.json",
  "apps/desktop/src/app/DesktopStartupRecovery.ts",
  "packages/contracts/src/environmentHttp.ts",
  "apps/desktop/resources/linux/com.t3tools.t3code.metainfo.xml",
  "apps/server/package.json",
  "apps/server/src/triage/TriageService.ts",
  "apps/server/src/triage/triagePrompt.ts",
  "apps/web/src/components/settings/MultipleAccountsNote.tsx",
  "apps/web/src/components/workflows/WorkflowRunsView.tsx",
  "apps/web/src/lib/bootError.ts",
]);
const REPOSITORY_LINK = /github\.com\/pingdotgg\/t3code/g;
const OWN_REPOSITORY = "github.com/codepassion-team/c9n-work";

// Code that names `T3` (the workflow API global, scenario types) is an identifier, not the product.
const IDENTIFIER_BEFORE =
  /(?:[{(,<=:|&!?]|\b(?:const|let|var|type|interface|class|extends|implements|import|export|typeof|keyof|as|new|namespace|declare|return))\s*$/;
const IDENTIFIER_AFTER = /^\s*[:,;)}=[\]]/;

// Bare "T3" as product shorthand ("a T3 thread", "T3 requests ..."). Skips identifiers, paths,
// file names, quoted monograms ("T3"), and other T3 products.
function replaceBareT3(line, nextLine) {
  return line.replace(/T3/g, (match, offset, whole) => {
    const prev = whole[offset - 1] ?? "";
    const next = whole[offset + 2] ?? "";
    const before = whole.slice(0, offset);
    const rest = whole.slice(offset + 2);
    if (/[\w@./\\[-]/.test(prev)) return match;
    if (/[\w./$-]/.test(next)) return match;
    if (/["'`]/.test(prev) && prev === next) return match;
    if (IDENTIFIER_BEFORE.test(before) || IDENTIFIER_AFTER.test(rest)) return match;
    if (/^ (Chat|Tools)\b/.test(rest)) return match;
    if (/^\s*$/.test(rest) && /^\s*(Chat|Tools)\b/.test(nextLine)) return match;
    return PRODUCT;
  });
}

// Wrapped JSX text splits phrases across lines ("through T3\n  Connect.").
const WRAPPED_PHRASES = [
  [/\bT3([ \t]*\n[ \t]*)Code\b/g, "C9N$1Work"],
  [/\bT3([ \t]*\n[ \t]*)Connect\b/g, "C9N$1Connect"],
];

function rebrandText(text) {
  let unwrapped = text;
  for (const [pattern, replacement] of WRAPPED_PHRASES)
    unwrapped = unwrapped.replace(pattern, replacement);
  const lines = unwrapped.split("\n");
  return lines
    .map((line, index) => {
      if (PROTECTED_LINE.test(line)) return line;
      let out = line;
      for (const [pattern, replacement] of TEXT_RULES) out = out.replace(pattern, replacement);
      return replaceBareT3(out, lines[index + 1] ?? "");
    })
    .join("\n");
}

function rebrandFile(file, text) {
  const next = rebrandText(text);
  return REPOSITORY_LINK_FILES.has(file) ? next.replace(REPOSITORY_LINK, OWN_REPOSITORY) : next;
}

function trackedFiles() {
  return NodeChildProcess.execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, maxBuffer: 1 << 28 })
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .filter((file) => !EXCLUDED_PREFIXES.some((prefix) => file.startsWith(prefix)))
    .filter((file) => !EXCLUDED_FILES.has(file))
    .filter((file) => !EXCLUDED_EXTENSIONS.has(NodePath.extname(file)))
    .filter((file) => !SAMPLE_TEXT_TESTS.has(file));
}

function readText(file) {
  const absolute = NodePath.join(ROOT, file);
  if (!NodeFS.existsSync(absolute) || NodeFS.lstatSync(absolute).isSymbolicLink()) return undefined;
  const buffer = NodeFS.readFileSync(absolute);
  if (buffer.includes(0)) return undefined;
  return buffer.toString("utf8");
}

function write(file, content) {
  NodeFS.mkdirSync(NodePath.dirname(NodePath.join(ROOT, file)), { recursive: true });
  NodeFS.writeFileSync(NodePath.join(ROOT, file), content);
}

// Exact edits fail loudly, so an upstream refactor that moves one cannot silently skip it.
// The "already applied" test ignores whitespace and commas before a closing bracket: vp fmt may
// reflow an edit after it lands. An insertion keeps `from` inside `to`, so `from` stays findable;
// it counts as applied once `to` is there, or every run would insert it again.
const squash = (text) => text.replace(/\s+/g, "").replace(/,(?=[)\]}]|$)/g, "");
function edit(file, edits) {
  let text = NodeFS.readFileSync(NodePath.join(ROOT, file), "utf8");
  for (const [from, to] of edits) {
    const applied = squash(text).includes(squash(to));
    if (applied && (!text.includes(from) || to.includes(from))) continue;
    if (!text.includes(from)) throw new Error(`${file}: expected to find ${JSON.stringify(from)}`);
    text = text.split(from).join(to);
  }
  write(file, text);
}

function gitMove(from, to) {
  if (!NodeFS.existsSync(NodePath.join(ROOT, from))) return;
  NodeChildProcess.execFileSync("git", ["mv", from, to], { cwd: ROOT });
}

const MARK_SVG = NodeFS.readFileSync(NodePath.join(BRAND_DIR, "mark.svg"), "utf8");
const MARK_PATHS = [...MARK_SVG.matchAll(/<path d="([^"]+)"\/>/g)].map((match) => match[1]);
if (MARK_PATHS.length !== 3) throw new Error("scripts/rebrand/brand/mark.svg must hold 3 paths");
const MARK_VIEWBOX = "80 80 480.27 480";
// The mark is 480 units wide; 80 of the icon layer's 128 units, centred.
const MARK_IN_128 = "translate(10.667 10.667) scale(0.16667)";
const MARK_BOUNDS_128 = { x: 24, y: 24, width: 80, height: 80 };
// The official Code Passion colours: one gradient per shape, in MARK_PATHS order (arc, P, dot).
// Source: codepassion-team/website src/assets/logos/CodePassion_Icon.svg.
const BRAND_STOPS = [
  ["0", "#F04D2D"],
  ["0.4893", "#EF3643"],
  ["0.5", "#EF3544"],
  ["1", "#ED1B5D"],
];
const BRAND_GRADIENTS = [
  ["121.6055", "181.8057", "538.7114", "422.6219"],
  ["173.7739", "294.4993", "415.5654", "434.0977"],
  ["287.8264", "301.4602", "353.5964", "339.4325"],
];
const BRAND_ID = "c9n-brand";

const markPaths = (attributes = "") =>
  MARK_PATHS.map((d) => `<path d="${d}"${attributes}/>`).join("");

const brandDefs = () =>
  `<defs>${BRAND_GRADIENTS.map(
    ([x1, y1, x2, y2], index) =>
      `<linearGradient id="${BRAND_ID}-${index}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" gradientUnits="userSpaceOnUse">${BRAND_STOPS.map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join("")}</linearGradient>`,
  ).join("")}</defs>`;

const brandPaths = () =>
  MARK_PATHS.map((d, index) => `<path d="${d}" fill="url(#${BRAND_ID}-${index})"/>`).join("");

// JSX for the brand gradients. `id` renders each gradient id; `tags` names the SVG components.
function brandJsx({ id, tags, indent }) {
  const pad = " ".repeat(indent);
  const gradients = BRAND_GRADIENTS.map(([x1, y1, x2, y2], index) =>
    [
      `${pad}  <${tags.gradient}`,
      `${pad}    id=${id(index)}`,
      `${pad}    x1="${x1}"`,
      `${pad}    y1="${y1}"`,
      `${pad}    x2="${x2}"`,
      `${pad}    y2="${y2}"`,
      `${pad}    gradientUnits="userSpaceOnUse"`,
      `${pad}  >`,
      ...BRAND_STOPS.map(
        ([offset, color]) => `${pad}    <${tags.stop} offset="${offset}" stopColor="${color}" />`,
      ),
      `${pad}  </${tags.gradient}>`,
    ].join("\n"),
  );
  const paths = MARK_PATHS.map(
    (d, index) => `${pad}<${tags.path} d="${d}" fill=${id(index, true)} />`,
  );
  return [`${pad}<${tags.defs}>`, ...gradients, `${pad}</${tags.defs}>`, ...paths].join("\n");
}

function iconLayer({ gradient }) {
  const defs = gradient ? `\n  ${brandDefs()}` : "";
  const paths = gradient ? brandPaths() : markPaths(` fill="white"`);
  return `<svg width="128" height="128" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg">${defs}\n  <g transform="${MARK_IN_128}">${paths}</g>\n</svg>\n`;
}

const DEV_ANNOTATIONS = `<svg width="128" height="128" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <marker id="arrowStart" markerWidth="5" markerHeight="5" refX="1.2" refY="2.5" orient="auto" markerUnits="strokeWidth">
      <path d="M4.5 0.6L1 2.5L4.5 4.4" fill="none" stroke="#DDF7FF" stroke-width="0.8" stroke-linecap="round"/>
    </marker>
    <marker id="arrowEnd" markerWidth="5" markerHeight="5" refX="3.8" refY="2.5" orient="auto" markerUnits="strokeWidth">
      <path d="M0.5 0.6L4 2.5L0.5 4.4" fill="none" stroke="#DDF7FF" stroke-width="0.8" stroke-linecap="round"/>
    </marker>
  </defs>
  <g stroke="#DDF7FF" stroke-linecap="round" stroke-linejoin="round" opacity="0.9" stroke-width="0.44">
    <path d="M24 20.5V15M104 20.5V15M20.5 24H15M20.5 104H15"/>
    <path d="M25.4 17.6H102.6" marker-start="url(#arrowStart)" marker-end="url(#arrowEnd)"/>
    <path d="M17.6 25.4V102.6" marker-start="url(#arrowStart)" marker-end="url(#arrowEnd)"/>
  </g>
</svg>
`;

function writeBrandMarks() {
  write("README.md", NodeFS.readFileSync(NodePath.join(BRAND_DIR, "README.md"), "utf8"));
  write(
    "CONTRIBUTING.md",
    NodeFS.readFileSync(NodePath.join(BRAND_DIR, "CONTRIBUTING.md"), "utf8"),
  );
  write(
    "apps/web/src/components/T3Wordmark.tsx",
    `import { useId, type SVGProps } from "react";

// C9N Work brand mark (Code Passion submark). Source: scripts/rebrand/brand/mark.svg.
// \`brand\` paints the official colours; otherwise the mark follows currentColor like any icon.
export function T3Wordmark({
  brand = false,
  ...props
}: SVGProps<SVGSVGElement> & { readonly brand?: boolean }) {
  // Gradient ids are document-global, so each instance needs its own.
  const id = useId().replace(/[^\\w-]/g, "");
  return (
    <svg {...props} viewBox="${MARK_VIEWBOX}" xmlns="http://www.w3.org/2000/svg">
      {brand ? (
        <>
${brandJsx({
  indent: 10,
  tags: { defs: "defs", gradient: "linearGradient", stop: "stop", path: "path" },
  id: (index, url) => (url ? "{`url(#${id}-" + index + ")`}" : "{`${id}-" + index + "`}"),
})}
        </>
      ) : (
        <>
${MARK_PATHS.map((d) => `          <path d="${d}" fill="currentColor" />`).join("\n")}
        </>
      )}
    </svg>
  );
}
`,
  );
  write(
    "apps/mobile/src/components/T3Wordmark.tsx",
    `import type { ColorValue } from "react-native";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

const MARK_PATHS = [
${MARK_PATHS.map((d) => `  "${d}",`).join("\n")}
] as const;

// C9N Work brand mark (Code Passion submark). Source: scripts/rebrand/brand/mark.svg.
// \`brand\` paints the official colours; otherwise the mark follows the given colour like any icon.
export function T3Wordmark(props: {
  readonly height: number;
  readonly brand?: boolean;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  return (
    <Svg
      accessibilityLabel="${PRODUCT}"
      height={props.height}
      width={props.height}
      viewBox="${MARK_VIEWBOX}"
    >
      {props.brand ? (
        <>
${brandJsx({
  indent: 10,
  tags: { defs: "Defs", gradient: "LinearGradient", stop: "Stop", path: "Path" },
  id: (index, url) => (url ? `"url(#${BRAND_ID}-${index})"` : `"${BRAND_ID}-${index}"`),
})}
        </>
      ) : (
        MARK_PATHS.map((d) => (
          <ThemedPath
            key={d}
            d={d}
            color={props.color}
            colorClassName={props.colorClassName}
            fill="currentColor"
          />
        ))
      )}
    </Svg>
  );
}
`,
  );
  write(
    "apps/mobile/assets/widget/T3Mark.svg",
    `<svg width="111" height="111" viewBox="${MARK_VIEWBOX}" fill="none" xmlns="http://www.w3.org/2000/svg">\n${markPaths(` fill="black"`)}\n</svg>\n`,
  );
  for (const variant of ["latest", "nightly"]) {
    const file = `apps/desktop/resources/dmg/dmg-background-${variant}.svg`;
    let text = NodeFS.readFileSync(NodePath.join(ROOT, file), "utf8");
    text = text.replace(
      // Upstream's block on a fresh merge, ours on a re-run.
      /  <!-- (?:Official mark from apps\/web\/src\/components\/T3Wordmark\.tsx|C9N Work mark from scripts\/rebrand\/brand\/mark\.svg)\. -->\n  <svg x="32" y="2[03]"[\s\S]*?<\/svg>/,
      `  <!-- C9N Work mark from scripts/rebrand/brand/mark.svg. -->\n  <svg x="32" y="20" width="24" height="24" viewBox="${MARK_VIEWBOX}">\n    ${brandDefs()}\n    ${brandPaths()}\n  </svg>`,
    );
    if (!text.includes("C9N Work mark")) throw new Error(`${file}: wordmark block not found`);
    write(file, text);
  }
  write("assets/prod/app-icon.icon/Assets/text.svg", iconLayer({ gradient: true }));
  // Glass translucency washes the brand gradient out; keep the colours true.
  const prodIcon = JSON.parse(
    NodeFS.readFileSync(NodePath.join(ROOT, "assets/prod/app-icon.icon/icon.json"), "utf8"),
  );
  for (const group of prodIcon.groups) group.translucency = { enabled: false, value: 0 };
  write("assets/prod/app-icon.icon/icon.json", `${JSON.stringify(prodIcon, null, 2)}\n`);
  write("assets/dev/app-icon.icon/Assets/text.svg", iconLayer({ gradient: false }));
  write("assets/nightly/app-icon.icon/Assets/text.svg", iconLayer({ gradient: false }));
  write("assets/dev/app-icon.icon/Assets/annotations.svg", DEV_ANNOTATIONS);
  write(
    "assets/prod/logo.svg",
    `<svg width="128" height="128" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg">\n  ${brandDefs()}\n  <path d="M0 10C0 4.47715 4.47715 0 10 0H118C123.523 0 128 4.47715 128 10V118C128 123.523 123.523 128 118 128H10C4.47715 128 0 123.523 0 118V10Z" fill="black"/>\n  <g transform="${MARK_IN_128}">${brandPaths()}</g>\n</svg>\n`,
  );
}

// URL schemes: t3code:// -> c9n://, t3code-dev:// -> c9n-dev://, t3code-preview:// -> c9n-preview://.
// The desktop UI is served from c9n://app, so its storage is separate from T3 Code's.
// Upstream's hosted sign-in (Clerk) only redirects to t3code://, so it stops working with this.
const SCHEME_LINKS = [
  ["t3code-dev://", "c9n-dev://"],
  ["t3code-preview://", "c9n-preview://"],
  ["t3code://", "c9n://"],
];
// Source files whose scheme strings are not in "scheme://" form, with exact edits.
const SCHEME_EDITS = {
  "apps/desktop/src/electron/ElectronProtocol.ts": [
    [`DESKTOP_PRODUCTION_SCHEME = "t3code"`, `DESKTOP_PRODUCTION_SCHEME = "c9n"`],
    [`DESKTOP_DEVELOPMENT_SCHEME = "t3code-dev"`, `DESKTOP_DEVELOPMENT_SCHEME = "c9n-dev"`],
  ],
  "scripts/build-desktop-artifact.ts": [
    [`schemes: ["t3code", "t3code-dev"]`, `schemes: ["c9n", "c9n-dev"]`],
  ],
  "apps/mobile-nitro/src/navigation/appLinks.ts": [
    [
      "/** Custom schemes (`t3nitro`, `t3nitro-dev`, `t3code`, `t3code-dev`, `t3code-preview`) and hosted universal links. */\nconst APP_SCHEME = /^(?:t3nitro(?:-dev)?|t3code(?:-dev|-preview)?):\\/*/i;",
      "/** Custom schemes (`t3nitro`, `t3nitro-dev`, `c9n`, `c9n-dev`, `c9n-preview`) and hosted universal links. */\nconst APP_SCHEME = /^(?:t3nitro(?:-dev)?|c9n(?:-dev|-preview)?):\\/*/i;",
    ],
  ],
  "packages/shared/src/providerAuthReturnUrl.test.ts": [
    [`it.each(["t3code"])`, `it.each(["c9n", "c9n-dev"])`],
  ],
  "apps/desktop/scripts/electron-launcher.mjs": [
    [`isDevelopment ? ["t3code-dev"] : ["t3code"]`, `isDevelopment ? ["c9n-dev"] : ["c9n"]`],
  ],
  "packages/shared/src/codexAuthHandoff.ts": [
    [
      '`${development ? "t3code-dev" : "t3code"}://auth/codex`',
      '`${development ? "c9n-dev" : "c9n"}://auth/codex`',
    ],
    [`(development ? "t3code-dev:" : "t3code:")`, `(development ? "c9n-dev:" : "c9n:")`],
  ],
  "packages/shared/src/providerAuthReturnUrl.ts": [
    [`["t3code:", "t3code-dev:"]`, `["c9n:", "c9n-dev:"]`],
  ],
  "packages/shared/src/promptLinks.ts": [
    [`APP_SCHEME = /^t3code(?:-[a-z]+)?:$/`, `APP_SCHEME = /^c9n(?:-[a-z]+)?:$/`],
    [`scheme = "t3code"`, `scheme = "c9n"`],
  ],
  // Relaunch drops the link that launched it, matching the scheme case-insensitively.
  "apps/desktop/src/app/DesktopLifecycle.test.ts": [[`"T3CODE://pair`, `"C9N://pair`]],
  "packages/shared/src/remote.ts": [
    [`APP_LINK_PROTOCOL = /^t3code(?:-[a-z]+)?:$/`, `APP_LINK_PROTOCOL = /^c9n(?:-[a-z]+)?:$/`],
  ],
  "apps/mobile/app.config.ts": [
    [`scheme: "t3code-dev"`, `scheme: "c9n-dev"`],
    [`scheme: "t3code-preview"`, `scheme: "c9n-preview"`],
    [`scheme: "t3code",`, `scheme: "c9n",`],
  ],
  "apps/mobile/src/lib/appLinking.ts": [
    [`/^t3code(-dev|-preview)?:\\/*$/`, `/^c9n(-dev|-preview)?:\\/*$/`],
  ],
  "apps/mobile/src/features/connection/pairing.ts": [
    [`url.protocol === "t3code:"`, `url.protocol === "c9n:"`],
  ],
  "apps/mobile/src/features/agent-awareness/androidNotifications.ts": [[`?? "t3code"`, `?? "c9n"`]],
  "apps/mobile/modules/t3-agent-notifications/android/src/main/java/expo/modules/t3agentnotifications/AgentNotifications.kt":
    [
      [
        `prefs.getString("scheme", "t3code") ?: "t3code"`,
        `prefs.getString("scheme", "c9n") ?: "c9n"`,
      ],
    ],
  "apps/mobile/package.json": [
    ["--scheme t3code-dev", "--scheme c9n-dev"],
    ["--scheme t3code-preview", "--scheme c9n-preview"],
    ['--scheme t3code"', '--scheme c9n"'],
  ],
  "scripts/mobile-showcase.ts": [[`APP_SCHEME = "t3code"`, `APP_SCHEME = "c9n"`]],
  "scripts/mobile-e2e.ts": [[`"t3code-dev",`, `"c9n-dev",`]],
  "scripts/scenarios/t3-mobile.ts": [[`SCHEME = "t3code-dev"`, `SCHEME = "c9n-dev"`]],
  "scripts/mobile-behavior/device.ts": [[`SCHEME = "t3code-dev"`, `SCHEME = "c9n-dev"`]],
  "scripts/scenarios/start-app.ts": [[`"--scheme", "t3code-dev"`, `"--scheme", "c9n-dev"`]],
  // Linux registers the scheme as a MIME handler.
  "apps/desktop/src/app/DesktopLinuxUrlHandler.test.ts": [
    [`scheme: "t3code",`, `scheme: "c9n",`],
    [`x-scheme-handler/t3code`, `x-scheme-handler/c9n`],
  ],
  "apps/desktop/src/app/DesktopPreReadyPlatform.test.ts": [
    [`x-scheme-handler/t3code`, `x-scheme-handler/c9n`],
  ],
};

function applySchemeEdits() {
  for (const [file, edits] of Object.entries(SCHEME_EDITS)) edit(file, edits);
  // "scheme://" literals (origins, deep links, test fixtures) anywhere in tracked source.
  for (const file of trackedFiles()) {
    if (!/\.(ts|tsx|mjs|cjs|js|sh|kt|swift|md)$/.test(file)) continue;
    const text = readText(file);
    if (text === undefined || !text.includes("t3code")) continue;
    let next = text;
    for (const [from, to] of SCHEME_LINKS) next = next.split(from).join(to);
    if (next !== text) write(file, next);
  }
}

// `c9n` belongs to the team CLI (codepassion-team/cli), which runs this as `c9n work <args>`.
// Only the command the desktop app installs, its detection, help name and copy change; the npm
// package, release archives, service runtime and SSH hosts still come from upstream as `t3`.
const CLI = "c9n-work";
// `t3`, and the Windows `t3.cmd` / `t3.exe` launchers.
const COMMAND_TOKEN = /(?<![\w@./-])t3(?=\.(?:cmd|exe)\b|(?![\w.-]))/g;
const NPM_PACKAGE_LINE = /npx t3|"name":"t3"|t3@|t3-launcher|node_modules|npm/;
const COMMAND_FILES = {
  // The marker finds links older builds wrote; it must stay word for word.
  "apps/desktop/src/app/DesktopCliShim.ts": /MARKER = /,
  "apps/desktop/src/app/DesktopCliCommand.ts": null,
  "apps/desktop/src/app/DesktopCliShim.test.ts": /MARKER/,
  "apps/desktop/src/app/DesktopCliCommand.test.ts": null,
  "apps/web/src/components/settings/CliCommandSettingsRow.tsx": null,
  "apps/web/src/state/desktopCliCommand.ts": null,
  // The command shown for setting up another computer.
  "apps/web/src/components/HostedEmptyState.tsx": null,
  "apps/web/src/components/InstallT3Commands.tsx": null,
  "apps/server/src/binCli.ts": null,
  // Tests that pin the command. Lines about the npm package (`npx t3`, `"name":"t3"`, `t3@`)
  // describe upstream's artifact and stay.
  "apps/server/src/cli/invocation.test.ts": NPM_PACKAGE_LINE,
  "apps/server/src/cli/up.test.ts": NPM_PACKAGE_LINE,
  "apps/server/src/cli/pair.test.ts": NPM_PACKAGE_LINE,
  "apps/web/src/lib/bootError.test.ts": NPM_PACKAGE_LINE,
  // Command paths a feedback report may name, and the client labels shown in Settings.
  "apps/server/src/feedback/FeedbackReport.ts": /T3_PREFIX = /,
  "apps/server/src/cli/feedback.test.ts": NPM_PACKAGE_LINE,
  "apps/server/src/feedback/FeedbackService.test.ts": NPM_PACKAGE_LINE,
  "apps/server/src/feedback/FeedbackReport.test.ts": NPM_PACKAGE_LINE,
  "apps/server/src/cli/workflow.test.ts": NPM_PACKAGE_LINE,
};

function applyCommandRename() {
  for (const [file, keep] of Object.entries(COMMAND_FILES)) {
    // Upstream prunes tests; a missing test has nothing left to rename. Missing source still fails.
    if (/\.test\.tsx?$/.test(file) && !NodeFS.existsSync(NodePath.join(ROOT, file))) continue;
    const text = NodeFS.readFileSync(NodePath.join(ROOT, file), "utf8");
    const next = text
      .split("\n")
      .map((line) => (keep?.test(line) ? line : line.replace(COMMAND_TOKEN, CLI)))
      .join("\n");
    if (next !== text) write(file, next);
  }
  edit("apps/server/src/cli/server.ts", [["Same as `t3`.", "Same as `" + CLI + "`."]]);
  edit("apps/server/src/cli/invocation.ts", [
    ["return `t3 ${input.subcommand}`;", "return `" + CLI + " ${input.subcommand}`;"],
    ["command !== `t3 ${subcommand}`", "command !== `" + CLI + " ${subcommand}`"],
    [`resolveCommandPath("t3")`, `resolveCommandPath("${CLI}")`],
  ]);
  edit("apps/web/src/lib/bootError.ts", [
    [`state.onPath ? "t3 triage"`, `state.onPath ? "${CLI} triage"`],
  ]);
  edit("apps/web/src/components/settings/settingsSearch.ts", [
    [`msg("t3 command")`, `msg("${CLI} command")`],
  ]);
  edit("apps/web/src/components/onboarding/WelcomePage.tsx", [
    ["The phone and `t3` on PATH", "The phone and `" + CLI + "` on PATH"],
    ["The desktop app links `t3` on", "The desktop app links `" + CLI + "` on"],
    [`<code className="font-mono">t3</code>`, `<code className="font-mono">${CLI}</code>`],
  ]);
}

// Upstream's CI runs on Blacksmith runners, which this org does not have, so its jobs queue
// forever. GitHub-hosted runners are free for public repositories.
const RUNNER_LABELS = [
  [/\bblacksmith-\d+vcpu-ubuntu-2404-arm\b/g, "ubuntu-24.04-arm"],
  [/\bblacksmith-\d+vcpu-ubuntu-2404\b/g, "ubuntu-24.04"],
  [/\bblacksmith-\d+vcpu-macos-\d+\b/g, "macos-latest"],
  [/\bblacksmith-\d+vcpu-windows-2025\b/g, "windows-2025"],
];

// pull_request_target / workflow_run workflows that hold signing, Expo and Cloudflare secrets.
// Upstream gates them on labels; here they only ever run in upstream's repository, like
// release.yml already does, until Code Passion audits them and adds its own secrets.
const UPSTREAM_ONLY_WORKFLOWS = [
  ".github/workflows/desktop-macos-preview-publish.yml",
  ".github/workflows/mobile-eas-preview-fork.yml",
  ".github/workflows/relay-preview-cleanup.yml",
];
const UPSTREAM_ONLY = "github.repository == 'pingdotgg/t3code'";

// Guards the entry jobs (no `needs:`); every other job needs one of them, so it skips too.
// Downstream conditions stay as upstream wrote them: workflow-credentials.test.cjs pins them.
function guardUpstreamOnlyWorkflows() {
  for (const file of UPSTREAM_ONLY_WORKFLOWS) {
    const text = NodeFS.readFileSync(NodePath.join(ROOT, file), "utf8");
    const jobsAt = text.indexOf("\njobs:\n");
    const blocks = text.slice(jobsAt).split(/(?=^ {2}[\w-]+:$)/m);
    const guarded = blocks.map((block) => {
      if (!/^ {2}[\w-]+:$/m.test(block.split("\n")[0]) || /^ {4}needs:/m.test(block)) return block;
      if (block.includes(UPSTREAM_ONLY)) return block;
      if (/^ {4}if: >-$/m.test(block))
        return block.replace(/^ {4}if: >-$/m, `    if: >-\n      ${UPSTREAM_ONLY} &&`);
      const single = /^ {4}if: (.+)$/m.exec(block);
      if (single) return block.replace(single[0], `    if: ${UPSTREAM_ONLY} && (${single[1]})`);
      throw new Error(`${file}: entry job without an if: ${block.split("\n")[0]}`);
    });
    write(file, text.slice(0, jobsAt) + guarded.join(""));
  }
}

function applyRunnerEdits() {
  for (const file of trackedFiles()) {
    if (!/^\.github\/(workflows|actions)\/.*\.ya?ml$/.test(file)) continue;
    const text = readText(file);
    if (text === undefined) continue;
    let next = text;
    for (const [pattern, label] of RUNNER_LABELS) next = next.replace(pattern, label);
    if (next !== text) write(file, next);
  }
}

// State folders C9N Work writes itself: "t3code" would be T3 Code's own folder when both apps are
// installed. Reads that import T3 Code's data (V1_PROFILE_NAMES in DesktopLegacyLocalStorage.ts)
// keep the old name, and so do folders already on disk: nothing here moves or deletes them.
const STATE_DIR = "c9n-work";
function applyStateDirEdits() {
  edit("apps/desktop/src/snapShot/KdeSnapShot.ts", [
    [`paths.dataHome, "t3code", "kde-capture"`, `paths.dataHome, "${STATE_DIR}", "kde-capture"`],
  ]);
  edit("apps/desktop/src/snapShot/HyprlandSnapShot.ts", [
    [
      `paths.dataHome, "t3code", "hyprland-capture"`,
      `paths.dataHome, "${STATE_DIR}", "hyprland-capture"`,
    ],
  ]);
  edit("apps/desktop/src/snapShot/GnomeCaptureSetup.ts", [
    [`dataHome, "t3code", "extension-backups"`, `dataHome, "${STATE_DIR}", "extension-backups"`],
  ]);
  // Sits directly in the shared application-support folder.
  for (const file of [
    "apps/desktop/src/backend/DesktopBackendRecoveryDirectory.ts",
    "apps/desktop/src/backend/DesktopBackendRecovery.test.ts",
  ]) {
    edit(file, [[`"t3code-backend-recovery"`, `"${STATE_DIR}-backend-recovery"`]]);
  }
  edit("apps/desktop/src/app/DesktopObservability.ts", [
    [`"service.namespace": "t3code"`, `"service.namespace": "${STATE_DIR}"`],
  ]);
  // Mobile cache root. The Android FileProvider path in file_paths.xml must match it.
  const mobile = "apps/mobile-nitro/";
  const swiftRoot = [
    `.appendingPathComponent("t3code", isDirectory: true)`,
    `.appendingPathComponent("${STATE_DIR}", isDirectory: true)`,
  ];
  edit(`${mobile}Modules/T3UIKit/ios/CacheFilePreview.swift`, [
    swiftRoot,
    ["Caches/t3code", `Caches/${STATE_DIR}`],
  ]);
  edit(`${mobile}Modules/T3UIKit/ios/AttachmentPicker.swift`, [
    swiftRoot,
    ["Caches/t3code", `Caches/${STATE_DIR}`],
  ]);
  edit(`${mobile}Modules/T3Platform/ios/HybridT3Platform.swift`, [
    swiftRoot,
    ["Caches/t3code", `Caches/${STATE_DIR}`],
  ]);
  const kotlinUIKit = `${mobile}Modules/T3UIKit/android/src/main/java/com/margelo/nitro/app/t3uikit/`;
  edit(`${kotlinUIKit}AndroidUIKitHelpers.kt`, [
    [`cacheDir, "t3code")`, `cacheDir, "${STATE_DIR}")`],
  ]);
  edit(`${kotlinUIKit}HybridComposerEditorView.kt`, [
    [`cacheDir, "t3code/pasted-images"`, `cacheDir, "${STATE_DIR}/pasted-images"`],
  ]);
  edit(`${kotlinUIKit}HybridT3UIKit.kt`, [
    [`cacheDir, "t3code/shared"`, `cacheDir, "${STATE_DIR}/shared"`],
    [`cacheDir, "t3code/camera"`, `cacheDir, "${STATE_DIR}/camera"`],
  ]);
  const kotlinPlatform = `${mobile}Modules/T3Platform/android/src/main/java/com/margelo/nitro/app/t3platform/`;
  edit(`${kotlinPlatform}HybridT3Platform.kt`, [
    [`cacheDir, "t3code")`, `cacheDir, "${STATE_DIR}")`],
  ]);
  edit(`${kotlinPlatform}T3AndroidOSIntegrations.kt`, [
    [`cacheDir, "t3code")`, `cacheDir, "${STATE_DIR}")`],
  ]);
  edit(`${mobile}android/app/src/main/res/xml/file_paths.xml`, [
    [
      `name="t3code_cache" path="t3code/"`,
      `name="${STATE_DIR.replace("-", "_")}_cache" path="${STATE_DIR}/"`,
    ],
  ]);
  edit(`${mobile}src/features/settings/AboutScreens.tsx`, [
    [`"Library/Caches/t3code"`, `"Library/Caches/${STATE_DIR}"`],
  ]);
}

// T3's website serves the install scripts, download page, schema and terms; C9N Work has none of
// them. Each link goes to this repository (its README or Releases page), or goes away.
const OWN_HOME = `https://${OWN_REPOSITORY}`;
const OWN_RELEASES = `${OWN_HOME}/releases`;
function applyOwnHomeLinks() {
  const guide = `${OWN_HOME}/blob/main/docs/user/custom-frontends.md`;
  edit("apps/desktop/src/window/DesktopFrontendPages.ts", [
    [
      'export const GUIDE = "https://t3.codes/docs/custom-frontends";\nexport const TERMS = "https://t3.codes/terms-of-service#liability";',
      `export const GUIDE = "${guide}";`,
    ],
    [
      '<p>${escapeHtml(m(msg("Use at your own risk. T3 Tools’ liability is limited.")))} <a href="${TERMS}">${escapeHtml(m(msg("Terms of Service")))}</a></p>\n',
      "",
    ],
  ]);
  edit("apps/desktop/src/window/DesktopFrontendPicker.ts", [
    ["url === Pages.GUIDE || url === Pages.TERMS", "url === Pages.GUIDE"],
  ]);
  edit("apps/server/src/cli/install.ts", [
    [
      '    const script = windows\n      ? "irm https://t3.codes/install.ps1 | iex"\n      : "curl -fsSL https://t3.codes/install.sh | sh";\n    return yield* new CliInstallError({\n      reason: `Only the standalone t3 can install itself. Use \\`${script}\\`, or Settings in the desktop app.`,',
      `    return yield* new CliInstallError({\n      reason: "Only the standalone ${CLI} can install itself. Install the desktop app from ${OWN_RELEASES}, then use its Settings.",`,
    ],
  ]);
  const preflight = [
    [
      "`On the server machine, install this exact CLI: \\`curl -fsSL https://t3.codes/install.sh | T3CODE_VERSION=${version} sh\\`.`",
      "`On the server machine, install C9N Work ${version} from ${OWN_RELEASES}.`",
    ],
    [
      "`Check that \\`t3 --version\\` prints ${version} and that \\`which -a t3\\` lists no older t3 (such as an npm or nvm install) first, then run \\`~/.local/bin/t3 service install\\` (the installer's default path).`",
      "`Check that \\`${CLI} --version\\` prints ${version} and that \\`which -a ${CLI}\\` lists no older ${CLI} (such as an npm or nvm install) first, then run \\`${CLI} service install\\`.`",
    ],
    [
      '"Updating the desktop app does not update this CLI, and `t3 service update` only repairs the service with whichever CLI runs it."',
      '"Updating the desktop app does not update this CLI, and `${CLI} service update` only repairs the service with whichever CLI runs it."',
    ],
  ];
  // The edits above are JS template text in the source; ${CLI} and ${OWN_RELEASES} are ours.
  edit(
    "apps/server/src/cloud/servicePreflight.ts",
    preflight.map(([from, to]) => [
      from,
      to.replace("${OWN_RELEASES}", OWN_RELEASES).replaceAll("${CLI}", CLI),
    ]),
  );
  edit("apps/server/src/cloud/servicePreflight.test.ts", [
    [
      'expect(reason).toContain("curl -fsSL https://t3.codes/install.sh | T3CODE_VERSION=9.8.7 sh");\n  expect(reason).toContain("~/.local/bin/t3 service install");\n  expect(reason).toContain("t3 --version");\n  expect(reason).toContain("which -a t3");',
      `expect(reason).toContain("install C9N Work 9.8.7 from ${OWN_RELEASES}");\n  expect(reason).toContain("${CLI} service install");\n  expect(reason).toContain("${CLI} --version");\n  expect(reason).toContain("which -a ${CLI}");`,
    ],
  ]);
  edit("apps/server/src/project/ManagedProjectFolders.ts", [
    ["(https://t3.codes)", `(${OWN_HOME})`],
  ]);
  edit("apps/web/src/branding.ts", [
    [
      'DESKTOP_DOWNLOAD_URL = "https://t3.codes/download"',
      `DESKTOP_DOWNLOAD_URL = "${OWN_RELEASES}"`,
    ],
    [
      '// Redirects to the App Store or Google Play to match the phone that opens it.\nexport const MOBILE_APP_URL = "https://t3.codes/mobile";',
      `export const MOBILE_APP_URL = "${OWN_RELEASES}";`,
    ],
  ]);
  edit("apps/web/src/lib/bootError.ts", [
    ['DOWNLOAD_URL = "https://t3.codes/download"', `DOWNLOAD_URL = "${OWN_RELEASES}"`],
    ["nightly ? `${DOWNLOAD_URL}?channel=nightly` : DOWNLOAD_URL", "DOWNLOAD_URL"],
  ]);
  edit("apps/web/src/components/InstallT3Commands.tsx", [
    [
      " * Setup steps for another computer: install `c9n-work`, then run `command`. Both installers are shown\n * because the browser showing this is often not the computer being set up.",
      " * Setup steps for another computer: install C9N Work, then run `command`.",
    ],
    [
      '      <p className="text-xs text-muted-foreground">macOS, Linux</p>\n      <CommandBlock command="curl -fsSL https://t3.codes/install.sh | sh" />\n      <p className="text-xs text-muted-foreground">Windows (PowerShell)</p>\n      <CommandBlock command="irm https://t3.codes/install.ps1 | iex" />\n      <p className="text-xs text-muted-foreground">\n        <T>Then</T>\n      </p>',
      '      <p className="text-xs text-muted-foreground">\n        <T>Install C9N Work with the download link below, then run</T>\n      </p>',
    ],
  ]);
  edit("packages/contracts/src/t3ProjectFile.ts", [
    [
      'T3_PROJECT_FILE_SCHEMA_URL = "https://t3.codes/schema/t3.json"',
      `T3_PROJECT_FILE_SCHEMA_URL = "${OWN_HOME}/blob/main/docs/user/t3-json.md"`,
    ],
    [
      "See https://t3.codes for documentation.",
      `See ${OWN_HOME}/blob/main/docs/user/t3-json.md for documentation.`,
    ],
  ]);
  // The SSH host's runtime still comes from upstream's release archives, but its install script
  // is T3's website.
  edit("packages/ssh/src/tunnel.ts", [
    [
      'install t3 %s on it with https://t3.codes/install.sh (T3CODE_VERSION=%s; T3CODE_RELEASE_BASE_URL selects a mirror).\\\\n\' "$T3_ARCHIVE_VERSION" "$T3_RELEASE_BASE_URL_SHOWN" "$T3_ARCHIVE_VERSION" "$T3_ARCHIVE_VERSION" >&2',
      'install t3 %s on it from the release archive (T3CODE_RELEASE_BASE_URL selects a mirror).\\\\n\' "$T3_ARCHIVE_VERSION" "$T3_RELEASE_BASE_URL_SHOWN" "$T3_ARCHIVE_VERSION" >&2',
    ],
  ]);
  // The identity on commits that C9N Work makes while rebasing a stack.
  edit("packages/source-control-github/src/server/githubStackRebase.ts", [
    ['"noreply@t3.codes"', '"noreply@github.com"'],
  ]);
  edit("packages/shared/src/readAloud.ts", [
    ["such as `t3.codes/docs`", "such as `example.com/docs`"],
  ]);
}

function applyTargetedEdits() {
  applyCommandRename();
  applyOwnHomeLinks();
  applyRunnerEdits();
  guardUpstreamOnlyWorkflows();
  // Brand placements show the official colours (the sidebar mark is set below); activity icons
  // keep following currentColor.
  // The brand mark keeps its exact colours, like the third-party marks.
  edit("vite.config.ts", [
    [
      `files: ["apps/web/src/components/Icons.tsx", "apps/web/src/components/JetBrainsIcons.tsx"],`,
      `files: [\n          "apps/web/src/components/Icons.tsx",\n          "apps/web/src/components/JetBrainsIcons.tsx",\n          "apps/web/src/components/T3Wordmark.tsx",\n        ],`,
    ],
  ]);
  edit("apps/web/src/components/ui/standalone-page.tsx", [
    [
      `<T3Wordmark className="h-3 w-auto shrink-0 text-foreground" aria-hidden />`,
      `<T3Wordmark brand className="h-3 w-auto shrink-0" aria-hidden />`,
    ],
  ]);
  edit("apps/mobile/src/components/CompactBrandTitle.tsx", [
    [
      `<T3Wordmark colorClassName="accent-icon" height={Math.round(15 * scale)} />`,
      `<T3Wordmark brand height={Math.round(15 * scale)} />`,
    ],
  ]);
  // Own data home, so C9N Work never opens a T3 Code install's database.
  edit("apps/desktop/src/app/DesktopStatePaths.ts", [
    [
      `input.joinPath(input.homeDirectory, ".t3")`,
      `input.joinPath(input.homeDirectory, ".c9n-work")`,
    ],
  ]);
  edit("apps/server/src/os-jank.ts", [
    [
      `join(yield* HostProcess.HomeDirectory, ".t3")`,
      `join(yield* HostProcess.HomeDirectory, ".c9n-work")`,
    ],
  ]);
  edit("apps/server/src/cli/browser.ts", [
    [`path.join(home, ".t3")`, `path.join(home, ".c9n-work")`],
  ]);
  edit("apps/server/src/device/sshDeviceScript.ts", [
    [`path.join(os.homedir(), '.t3', 'device')`, `path.join(os.homedir(), '.c9n-work', 'device')`],
  ]);
  for (const file of [
    "apps/server/scripts/migrate-dev-db.ts",
    "apps/server/scripts/t3-sqlite-state.ts",
  ]) {
    edit(file, [
      [`path.join(NodeOS.homedir(), ".t3")`, `path.join(NodeOS.homedir(), ".c9n-work")`],
    ]);
  }
  // Own Electron profile and compile cache.
  edit("apps/desktop/src/app/DesktopUserData.ts", [
    [`current: "t3code-dev"`, `current: "c9n-work-dev"`],
    [`current: "t3code-v2"`, `current: "c9n-work"`],
    [
      `path.join(input.appDataDirectory, "t3code", "Local State")`,
      `path.join(input.appDataDirectory, "c9n-work-legacy", "Local State")`,
    ],
  ]);
  edit("apps/desktop/src/compileCache.ts", [
    [
      `NodePath.join(cacheRoot, "t3code", "compile-cache")`,
      `NodePath.join(cacheRoot, "c9n-work", "compile-cache")`,
    ],
  ]);
  applySchemeEdits();
  applyStateDirEdits();
  // Upstream builds Windows on Linux, where the server compile cache (about 40 files) cannot be
  // generated. We build on a Windows runner, which ships the cache, so the payload cap grows by it.
  edit("scripts/build-desktop-artifact.ts", [
    [`WINDOWS_PACKAGED_PAYLOAD_FILE_LIMIT = 80;`, `WINDOWS_PACKAGED_PAYLOAD_FILE_LIMIT = 128;`],
  ]);
  // Upstream's CI runs on Blacksmith machines; ours on GitHub's ubuntu-24.04 (see RUNNER_LABELS),
  // where scripts/knip-check.test.ts (four real Knip runs) took 79 s under the parallel suite and
  // 7.6 s alone. Per-test timeouts are linted out upstream, so the root project ceiling grows.
  edit("vite.config.ts", [
    [`    testTimeout: 60_000,\n    allowOnly`, `    testTimeout: 240_000,\n    allowOnly`],
  ]);
  // Same runners: threadRequests.test.ts's megabyte case takes 0.65 s here, over 5 s there.
  edit("packages/client-runtime/vite.config.ts", [
    [
      `    environment: "node",\n    include: ["src/**/*.test.ts"],`,
      `    environment: "node",\n    include: ["src/**/*.test.ts"],\n    testTimeout: 30_000,`,
    ],
  ]);
  // Same runners: the Test job passed every test but ran out of upstream's 10 minutes.
  edit(".github/workflows/ci.yml", [
    [
      "    name: Test\n    needs: changes\n    if: ${{ !cancelled() && needs.changes.outputs.test != 'false' }}\n    runs-on: ubuntu-24.04\n    timeout-minutes: 10\n",
      "    name: Test\n    needs: changes\n    if: ${{ !cancelled() && needs.changes.outputs.test != 'false' }}\n    runs-on: ubuntu-24.04\n    timeout-minutes: 25\n",
    ],
  ]);
  edit("scripts/build-desktop-artifact.ts", [
    [`executableName: "t3code"`, `executableName: "c9n-work"`],
    [`maintainer: "T3 Tools <hello@t3.codes>"`, `maintainer: "Code Passion"`],
    [`author: "T3 Tools"`, `author: "Code Passion"`],
    // Electron names the macOS Keychain item after the packaged name ("<name> Safe Storage").
    // Upstream's "t3code" would share T3 Code's encryption key and prompt for it.
    [
      `    name: "t3code",\n    version: appVersion,`,
      `    name: "c9n-work",\n    version: appVersion,`,
    ],
    [`homepage: "https://t3.codes"`, `homepage: "https://${OWN_REPOSITORY}"`],
  ]);
  // The app-control socket directory in /tmp. "c9n" is shorter than "t3code", so socket paths
  // stay under the 103/107-byte limits wherever upstream's did.
  edit("packages/shared/src/desktopAppControl.ts", [
    ["pipe\\\\t3code-app-${stateHash}", "pipe\\\\c9n-app-${stateHash}"],
    ["`t3code-${userKey}`", "`c9n-${userKey}`"],
  ]);
  edit("packages/shared/src/desktopAppControl.test.ts", [
    ["pipe\\\\t3code-app-", "pipe\\\\c9n-app-"],
    ["t3code-1000", "c9n-1000"],
  ]);
  // Release notes, crash recovery and the star prompt point at this repository.
  edit("apps/web/src/components/desktopUpdate.logic.ts", [
    [
      `DEFAULT_DESKTOP_RELEASE_REPOSITORY = "pingdotgg/t3code"`,
      `DEFAULT_DESKTOP_RELEASE_REPOSITORY = "codepassion-team/c9n-work"`,
    ],
    // Our release tags are c9n-work-v<version>.
    [
      "/tag/v${encodeURIComponent(normalizedVersion)}",
      "/tag/c9n-work-v${encodeURIComponent(normalizedVersion)}",
    ],
  ]);
  // Builds are unsigned, so macOS refuses an in-app install (Squirrel.Mac checks the signature).
  // Every Download (sidebar, Settings, update-everything) goes through downloadLocalUpdate, which
  // opens the newest release page instead; installing stays by hand.
  edit("apps/web/src/components/sidebar/SidebarUpdatePill.tsx", [
    [
      `  {\n    notifyDownloaded,\n    reportError = toastUpdateError,\n  }: { readonly notifyDownloaded: boolean; readonly reportError?: ReportLocalUpdateError },\n): Promise<boolean> {\n  try {\n    const result = await bridge.downloadUpdate();\n    if (result.completed && notifyDownloaded) {\n      showDesktopUpdateDownloadedToast(bridge, result.state);\n    }\n    const actionError = shouldToastDesktopUpdateActionResult(result)\n      ? getDesktopUpdateActionError(result)\n      : null;\n    if (actionError) reportError(m(msg("Could not download update")), actionError);\n    return result.completed;\n  } catch (error) {`,
      `  {\n    reportError = toastUpdateError,\n  }: { readonly notifyDownloaded: boolean; readonly reportError?: ReportLocalUpdateError },\n): Promise<boolean> {\n  try {\n    await bridge.openExternal(\`\${getDesktopUpdateReleaseHistoryUrl()}/latest\`);\n    return false;\n  } catch (error) {`,
    ],
    [
      `  getDesktopUpdateInstallConfirmationMessage,\n  installDesktopUpdate,`,
      `  getDesktopUpdateInstallConfirmationMessage,\n  getDesktopUpdateReleaseHistoryUrl,\n  installDesktopUpdate,`,
    ],
  ]);
  // The app menu's Check for Updates… does the same from the main process.
  edit("apps/desktop/src/window/DesktopApplicationMenu.ts", [
    [
      `    if (response === 0) yield* updates.download;`,
      `    if (response === 0) {\n      yield* Effect.promise(() =>\n        Electron.shell\n          .openExternal("https://${OWN_REPOSITORY}/releases/latest")\n          .then(\n            () => undefined,\n            () => undefined,\n          ),\n      );\n    }`,
    ],
  ]);
  // Team links rail (issue #10): a self-contained column inside the thread sidebar. Mounting it is
  // the only upstream markup change; the sidebar grows by the rail's 2.75rem so the thread list
  // keeps upstream's default and minimum widths.
  edit("apps/web/src/components/Sidebar.tsx", [
    [
      `import { SidebarHeaderIconButton, SidebarThreadHeader } from "./sidebar/SidebarThreadHeader";`,
      `import { SidebarHeaderIconButton, SidebarThreadHeader } from "./sidebar/SidebarThreadHeader";\nimport { TeamLinksRail } from "./sidebar/TeamLinksRail";`,
    ],
    [
      `      <SidebarChromeHeader isElectron={isElectron} />\n`,
      `      <SidebarChromeHeader isElectron={isElectron} />\n      <TeamLinksRail />\n`,
    ],
  ]);
  edit("apps/web/src/components/threadSidebarWidth.ts", [
    [
      `const THREAD_SIDEBAR_DEFAULT_WIDTH = 16 * 16;`,
      `const THREAD_SIDEBAR_DEFAULT_WIDTH = 19 * 16;`,
    ],
    [`const THREAD_SIDEBAR_MIN_WIDTH_REM = 13;`, `const THREAD_SIDEBAR_MIN_WIDTH_REM = 16;`],
  ]);
  // The sidebar tests render it at the app's default width, which now includes the rail.
  edit("apps/web/src/components/Sidebar.browser.test.tsx", [
    [
      `<div className="flex w-64 min-w-0 flex-col overflow-hidden">`,
      `<div className="flex w-[19rem] min-w-0 flex-col overflow-hidden">`,
    ],
  ]);
  // Product analytics: off unless the user opts in (T3CODE_TELEMETRY_ENABLED=1), and even then
  // only to an ingest host and key the user sets. Upstream's defaults (ingest.t3.codes and its
  // project key) are gone, so an opt-in never reaches T3. There is no C9N Work privacy policy
  // yet, so its link points at this repository.
  edit("apps/server/src/telemetry/AnalyticsService.ts", [
    [
      `import { isCiEnvironment, isDoNotTrackSet } from "@t3tools/shared/otelEnvironment";`,
      `import { isDoNotTrackSet } from "@t3tools/shared/otelEnvironment";`,
    ],
    [
      `const enabledByDefault = !isCiEnvironment(hostEnvironment);`,
      `const enabledByDefault = false;`,
    ],
    [
      `Config.withDefault("phc_XOWci4oZP4VvLiEyrFqkFjP4CZn55mjYYBMREK5Wd6m")`,
      `Config.withDefault("")`,
    ],
    [`Config.withDefault("https://ingest.t3.codes")`, `Config.withDefault("")`],
    [
      `if (!enabledAtStartup || !policyAllows || isDoNotTrackSet(hostEnvironment))`,
      `if (\n      !enabledAtStartup ||\n      !policyAllows ||\n      isDoNotTrackSet(hostEnvironment) ||\n      telemetryConfig.ingestHost.trim() === "" ||\n      telemetryConfig.ingestKey.trim() === ""\n    )`,
    ],
  ]);
  // Analytics no longer asks whether it runs in CI, so only relay tracing uses this check.
  edit("packages/shared/src/otelEnvironment.ts", [
    [`export const isCiEnvironment = (`, `const isCiEnvironment = (`],
  ]);
  // Upstream packages Windows on Linux, where this cache step never runs. We package on a Windows
  // runner, and the cache's ~75 files push the payload past the 128-file Windows limit.
  edit("scripts/prepare-server-compile-cache.cjs", [
    [
      `    console.log("[server-compile-cache] Skipping untrusted bundle");\n    return;\n  }\n`,
      `    console.log("[server-compile-cache] Skipping untrusted bundle");\n    return;\n  }\n  // Upstream builds Windows on Linux, so its Windows releases never carry this cache either.\n  if (electronPlatformName === "win32") {\n    console.log("[server-compile-cache] Skipping Windows, matching upstream's releases");\n    return;\n  }\n`,
    ],
  ]);
  edit("apps/server/src/telemetry/AnalyticsService.test.ts", [
    [
      "  telemetryEnv: { readonly T3CODE_TELEMETRY_ENABLED?: boolean } = {",
      "  telemetryEnv: {\n    readonly T3CODE_TELEMETRY_ENABLED?: boolean;\n    readonly T3CODE_TELEMETRY_KEY?: string;\n    readonly T3CODE_TELEMETRY_HOST?: string;\n  } = {",
    ],
    [
      `          ...telemetryEnv,\n          T3CODE_TELEMETRY_KEY: "phc_test_key",\n          T3CODE_TELEMETRY_HOST: "http://localhost",\n        }),`,
      `          T3CODE_TELEMETRY_KEY: "phc_test_key",\n          T3CODE_TELEMETRY_HOST: "http://localhost",\n          ...telemetryEnv,\n        }),`,
    ],
    // Both tests in one edit: two insertions before the same anchor would each push the other
    // out of its `to`, and every run would add them again.
    [
      `  it.effect("sends nothing while DO_NOT_TRACK is set", () =>`,
      `  it.effect("sends nothing when opted in without an ingest host and key of the user's own", () =>\n    Effect.gen(function* () {\n      const optedIn = (env: Parameters<typeof analyticsLayerWith>[2]) =>\n        sendFor(1, respondWithStatus(204), recordTwentyEvents, undefined, {\n          T3CODE_TELEMETRY_ENABLED: true,\n          ...env,\n        });\n      assert.deepEqual(yield* optedIn({ T3CODE_TELEMETRY_HOST: "" }), []);\n      assert.deepEqual(yield* optedIn({ T3CODE_TELEMETRY_KEY: " " }), []);\n      assert.equal((yield* optedIn({})).length, 1);\n    }),\n  );\n\n  it.effect("the shipped layer sends nothing, even when opted in with a host and key", () =>\n    Effect.gen(function* () {\n      const requestsWith = (base: typeof AnalyticsService.layer) =>\n        Effect.gen(function* () {\n          const urls: Array<string> = [];\n          const client = HttpClient.make((request) => {\n            urls.push(request.url);\n            return respondWithStatus(204)(request);\n          });\n          yield* Effect.gen(function* () {\n            yield* recordTwentyEvents;\n            yield* (yield* AnalyticsService.AnalyticsService).flush;\n          }).pipe(Effect.provide(analyticsLayerWith(client, undefined, undefined, base)));\n          return urls;\n        });\n      assert.notDeepEqual(yield* requestsWith(AnalyticsService.layer), []);\n      assert.deepEqual(yield* requestsWith(AnalyticsService.layerOffline), []);\n    }),\n  );\n\n  it.effect("sends nothing while DO_NOT_TRACK is set", () =>`,
    ],
    [
      `  },\n) =>\n  AnalyticsService.layer.pipe(\n    Layer.provideMerge(`,
      `  },\n  base: typeof AnalyticsService.layer = AnalyticsService.layer,\n) =>\n  base.pipe(\n    Layer.provideMerge(`,
    ],
  ]);
  // Beyond the opt-in and the empty host and key, the server runs the service with an HTTP client
  // that answers every request itself, so no setting can make analytics reach the network.
  edit("apps/server/src/telemetry/AnalyticsService.ts", [
    [
      `export const layer = Layer.effect(AnalyticsService, make);`,
      `export const layer = Layer.effect(AnalyticsService, make);\n\n// C9N Work sends no product analytics: every request is answered here and none reaches the network.\nexport const layerOffline = layer.pipe(\n  Layer.provide(\n    Layer.succeed(\n      HttpClient.HttpClient,\n      HttpClient.make((request) =>\n        Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))),\n      ),\n    ),\n  ),\n);`,
    ],
  ]);
  edit("apps/server/src/server.ts", [
    [
      `Layer.provideMerge(AnalyticsService.layer.pipe(Layer.provide(ManagedPolicy.layer))),`,
      `Layer.provideMerge(AnalyticsService.layerOffline.pipe(Layer.provide(ManagedPolicy.layer))),`,
    ],
  ]);
  // C9N Connect (sign-in through Clerk, the relay) runs on upstream's servers. Without a Clerk
  // key and relay URL the app hides it (hasCloudPublicConfig), so the example ships none, and
  // preview release builds that read this file fail instead of shipping T3's endpoints.
  edit(".env.example", [
    [
      "# `cp .env.example .env` enables C9N Connect against the production deployment.\n# These are the same public identifiers baked into official release builds, not\n# secrets. Remove or comment them out to build with cloud features disabled.",
      "# C9N Connect is off: it needs a Clerk instance and relay that Code Passion runs.\n# Until then, leave these empty. Never point them at upstream's servers\n# (clerk.t3.codes, relay.t3.codes): a C9N Work build would sign in and relay through them.",
    ],
    [
      "# Production Clerk instance. To use your own, get these from the Clerk Dashboard\n# under API keys, JWT templates, and OAuth applications.\nT3CODE_CLERK_PUBLISHABLE_KEY=pk_live_Y2xlcmsudDMuY29kZXMk\nT3CODE_CLERK_JWT_TEMPLATE=t3-relay\nT3CODE_CLERK_CLI_OAUTH_CLIENT_ID=hzxSgY2cH10sDU2r",
      "# Our Clerk instance, from the Clerk Dashboard under API keys, JWT templates, and\n# OAuth applications.\nT3CODE_CLERK_PUBLISHABLE_KEY=\nT3CODE_CLERK_JWT_TEMPLATE=\nT3CODE_CLERK_CLI_OAUTH_CLIENT_ID=",
    ],
    [
      "# Production relay. For a self-hosted relay, `infra/relay` deploys update it\n# automatically.\nT3CODE_RELAY_URL=https://relay.t3.codes",
      "# Our relay. `infra/relay` deploys update it automatically.\nT3CODE_RELAY_URL=",
    ],
  ]);
  edit("apps/web/src/components/onboarding/WelcomePage.tsx", [
    [
      `C9N Work collects pseudonymous product usage data to improve the app. To opt out, see the{" "}`,
      `C9N Work sends no product usage data unless you turn it on. See the{" "}`,
    ],
  ]);
  edit("apps/web/src/components/settings/SettingsPanels.tsx", [
    [
      "gt`How we handle your data, including the pseudonymous product usage data C9N Work collects.`",
      "gt`How we handle your data. C9N Work sends no product usage data unless you turn it on.`",
    ],
  ]);
  edit("apps/web/src/legalLinks.ts", [
    [
      `PRIVACY_POLICY_URL = "https://t3.codes/privacy-policy"`,
      `PRIVACY_POLICY_URL = "https://${OWN_REPOSITORY}"`,
    ],
  ]);
  // Caches and the terminal's TERM_PROGRAM name the app.
  edit("apps/server/src/cliCompileCache.ts", [
    [
      `NodePath.join(cacheRoot, "t3code", "compile-cache")`,
      `NodePath.join(cacheRoot, "c9n-work", "compile-cache")`,
    ],
  ]);
  edit("apps/server/src/cli/pair.ts", [[`() => "t3 pair")`, `() => "${CLI} pair")`]]);
  edit("apps/server/src/cli/thread.ts", [[`?? "t3 thread cli"`, `?? "${CLI} thread cli"`]]);
  edit("apps/server/src/cli/workflow.ts", [
    [`|| "t3 workflow signal"`, `|| "${CLI} workflow signal"`],
  ]);
  // Upstream's npm launcher is on PATH as `t3`, not this app's `c9n`, so the root command names
  // the runtime by path.
  edit("apps/server/src/cli/invocation.test.ts", [
    [
      `env: { T3CODE_NPM_LAUNCHER_PATH: npmLauncher },\n        }),\n      ).toBe('sudo env "PATH=$PATH" ${CLI} browser setup');`,
      `env: { T3CODE_NPM_LAUNCHER_PATH: npmLauncher },\n        }),\n      ).toBe("sudo /home/theo/.t3/runtime/versions/1.0.0/t3 browser setup");`,
    ],
  ]);
  edit("apps/desktop/src/app/DesktopCliCommand.test.ts", [
    [
      `["userdata/desktop-settings.json", "bin/t3"]`,
      `["userdata/desktop-settings.json", "bin/${CLI}"]`,
    ],
  ]);
  edit("apps/desktop/src/app/DesktopCliShim.test.ts", [
    [`spawnSync("./bin/t3"`, `spawnSync("./bin/${CLI}"`],
  ]);
  edit("apps/server/src/terminal/Manager.ts", [
    [`TERM_PROGRAM = "t3code"`, `TERM_PROGRAM = "c9n-work"`],
  ]);
  edit("apps/web/src/components/GitHubStarPrompt.tsx", [
    [`REPOSITORY = "pingdotgg/t3code"`, `REPOSITORY = "codepassion-team/c9n-work"`],
  ]);
  edit("apps/mobile/app.config.ts", [[`slug: "t3-code"`, `slug: "c9n-work"`]]);
  // Tests that pin the default data home and Electron profile.
  edit("apps/desktop/src/app/DesktopEnvironment.test.ts", [
    [`"/Users/alice/.t3/dev"`, `"/Users/alice/.c9n-work/dev"`],
    [`"/Users/alice/.t3/userdata"`, `"/Users/alice/.c9n-work/userdata"`],
  ]);
  edit("apps/desktop/src/app/DesktopClerk.test.ts", [
    [`"/tmp/app-data/t3code-dev"`, `"/tmp/app-data/c9n-work-dev"`],
  ]);
  edit("apps/desktop/src/app/DesktopUserData.test.ts", [
    [`it.effect.each(["t3code", `, `it.effect.each(["c9n-work-legacy", `],
  ]);
  edit("apps/server/src/device/sshDeviceScript.test.ts", [[`".t3/device/`, `".c9n-work/device/`]]);
  edit("apps/server/src/cli/app.test.ts", [
    [`NodePath.join(root, ".t3")`, `NodePath.join(root, ".c9n-work")`],
  ]);
  gitMove(
    "apps/desktop/resources/linux/com.t3tools.t3code.metainfo.xml",
    "apps/desktop/resources/linux/co.codepassion.c9nwork.metainfo.xml",
  );
  edit("apps/desktop/resources/linux/co.codepassion.c9nwork.metainfo.xml", [
    [`<name>T3 Tools Inc.</name>`, `<name>Code Passion Co., Ltd.</name>`],
  ]);
  // Wordmark suffixes and labels that sit beside the mark.
  edit("apps/web/src/components/sidebar/SidebarChrome.tsx", [
    [`<T3Wordmark aria-label="T3" `, `<T3Wordmark brand aria-label="${PRODUCT}" `],
    [`{"Code"}`, `{"${PRODUCT}"}`],
  ]);
  edit("apps/web/src/components/ui/standalone-page.tsx", [
    [
      `<span className="text-lg font-medium tracking-tight">Code</span>`,
      `<span className="text-lg font-medium tracking-tight">${PRODUCT}</span>`,
    ],
  ]);
  edit("apps/mobile/src/components/CompactBrandTitle.tsx", [
    [`const WORDMARK_SUFFIX = "Code";`, `const WORDMARK_SUFFIX = "${PRODUCT}";`],
  ]);
  // The product name is the copy now; the untranslated-copy waivers have nothing left to waive.
  edit("apps/web/src/components/sidebar/SidebarChrome.tsx", [
    [
      `        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}\n`,
      ``,
    ],
  ]);
  edit("apps/web/src/components/ui/standalone-page.tsx", [
    [
      `          {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}\n`,
      ``,
    ],
  ]);
  // "C9N Connect" is one character longer than "T3 Connect"; settings descriptions cap at 200.
  edit("apps/web/src/components/settings/LabsSettingsPanel.tsx", [
    [`. Turning it off stops every guest link.`, `. Turning it off stops all guest links.`],
  ]);
  // The longer name pushes these past the line width; the formatter would strand the waivers.
  edit("apps/mobile/src/widgets/SubscriptionUsage.android.tsx", [
    [
      `    // oxlint-disable-next-line t3code/no-untranslated-copy -- widget fallback until the app publishes translated text\n    { name: "Codex", detail: "Open C9N Work to connect", windows: [], expiresAt: 0, totalWindows: 0 },`,
      `    {\n      name: "Codex",\n      // oxlint-disable-next-line t3code/no-untranslated-copy -- widget fallback until the app publishes translated text\n      detail: "Open C9N Work to connect",\n      windows: [],\n      expiresAt: 0,\n      totalWindows: 0,\n    },`,
    ],
    [
      `    // oxlint-disable-next-line t3code/no-untranslated-copy -- widget fallback until the app publishes translated text\n    { name: "Claude", detail: "Open C9N Work to connect", windows: [], expiresAt: 0, totalWindows: 0 },`,
      `    {\n      name: "Claude",\n      // oxlint-disable-next-line t3code/no-untranslated-copy -- widget fallback until the app publishes translated text\n      detail: "Open C9N Work to connect",\n      windows: [],\n      expiresAt: 0,\n      totalWindows: 0,\n    },`,
    ],
  ]);
  edit("apps/mobile/src/widgets/subscriptionUsageSnapshot.ts", [
    [`app: "T3"`, `app: "${PRODUCT}"`],
  ]);
  // Android foreground: keep the layer's gradient defs.
  edit("scripts/export-android-icons.ts", [
    [
      `const TEXT = { x: 15.53, y: 37, width: 94.5, height: 57 };`,
      `const TEXT = { x: ${MARK_BOUNDS_128.x}, y: ${MARK_BOUNDS_128.y}, width: ${MARK_BOUNDS_128.width}, height: ${MARK_BOUNDS_128.height} };`,
    ],
    [
      '  const paths = text.match(/<path[^>]*\\/>/g) ?? [];\n  return yield* rasterize(\n    "foreground",\n    canvasSvg(size, `<g transform="${wordmarkTransform(size)}">${paths.join("")}</g>`),',
      '  const defs = text.match(/<defs>[\\s\\S]*?<\\/defs>/)?.[0] ?? "";\n  const body = text.match(/<g [^>]*>[\\s\\S]*<\\/g>/)?.[0] ?? (text.match(/<path[^>]*\\/>/g) ?? []).join("");\n  return yield* rasterize(\n    "foreground",\n    canvasSvg(size, `${defs}<g transform="${wordmarkTransform(size)}">${body}</g>`),',
    ],
  ]);
}

const CATALOG_DIRS = [
  "apps/web/src/i18n/translations",
  "apps/mobile/src/i18n/translations",
  "apps/desktop/src/i18n/translations",
];

function readJson(file) {
  return JSON.parse(NodeFS.readFileSync(NodePath.join(ROOT, file), "utf8"));
}

// Catalogs are keyed by a hash of the English text and its $context; renaming either changes
// the key. Save every translation, then give a key the rename created the translation of the
// key it replaced: a key that vanished with the same English.
function saveI18nSidecar() {
  const sidecar = {};
  for (const dir of CATALOG_DIRS) {
    const english = readJson(`${dir}/en.json`);
    const locales = {};
    for (const file of NodeFS.readdirSync(NodePath.join(ROOT, dir))) {
      if (file === "en.json" || !file.endsWith(".json")) continue;
      locales[file] = readJson(`${dir}/${file}`);
    }
    sidecar[dir] = { english, locales };
  }
  NodeFS.writeFileSync(SIDECAR, JSON.stringify(sidecar));
}

// Upstream's catalogs as a second source: a key an earlier rebrand renamed (often only its
// $context) has no translation left here to carry over, but upstream still has it.
function upstreamCatalogs(ref) {
  const show = (file) =>
    JSON.parse(
      NodeChildProcess.execFileSync("git", ["show", `${ref}:${file}`], {
        cwd: ROOT,
        maxBuffer: 1 << 28,
      }).toString(),
    );
  const catalogs = {};
  for (const dir of CATALOG_DIRS) {
    const locales = {};
    for (const file of NodeFS.readdirSync(NodePath.join(ROOT, dir))) {
      if (file === "en.json" || !file.endsWith(".json")) continue;
      try {
        locales[file] = show(`${dir}/${file}`);
      } catch {}
    }
    catalogs[dir] = { english: show(`${dir}/en.json`), locales };
  }
  return catalogs;
}

function remapI18n(ref) {
  if (!NodeFS.existsSync(SIDECAR)) throw new Error("run `apply` before `i18n-remap`");
  const report = remapFrom(JSON.parse(NodeFS.readFileSync(SIDECAR, "utf8")), false);
  if (ref) report.push(...remapFrom(upstreamCatalogs(ref), true).map((line) => `${ref}: ${line}`));
  NodeFS.rmSync(SIDECAR);
  console.log(report.join("\n"));
}

// oneToOne (the upstream pass): a short text such as "Plan" can mean different things, so only
// pair an upstream key and ours when each is the only one with that English text.
function remapFrom(sidecar, oneToOne) {
  const report = [];
  for (const dir of CATALOG_DIRS) {
    const english = readJson(`${dir}/en.json`);
    const old = sidecar[dir];
    const vanished = Object.keys(old.english).filter((key) => !(key in english));
    const countBy = (keys, textOf) => {
      const counts = new Map();
      for (const key of keys) counts.set(textOf(key), (counts.get(textOf(key)) ?? 0) + 1);
      return counts;
    };
    const vanishedCount = countBy(vanished, (key) => rebrandText(JSON.stringify(old.english[key])));
    const newCount = countBy(
      Object.keys(english).filter((key) => !(key in old.english)),
      (key) => JSON.stringify(english[key]),
    );
    const unique = (text) =>
      !oneToOne || (vanishedCount.get(text) === 1 && newCount.get(text) === 1);
    for (const file of NodeFS.readdirSync(NodePath.join(ROOT, dir))) {
      if (file === "en.json" || !file.endsWith(".json")) continue;
      const locale = readJson(`${dir}/${file}`);
      const oldLocale = old.locales[file] ?? {};
      const byEnglish = new Map();
      for (const key of vanished) {
        const text = rebrandText(JSON.stringify(old.english[key]));
        if (oldLocale[key] === undefined) continue;
        const translated = rebrandText(JSON.stringify(oldLocale[key]));
        if (translated === text) continue;
        byEnglish.set(text, [...(byEnglish.get(text) ?? []), translated]);
      }
      let restored = 0;
      let ambiguous = 0;
      for (const [key, text] of Object.entries(english)) {
        if (key in old.english || JSON.stringify(locale[key]) !== JSON.stringify(text)) continue;
        if (!unique(JSON.stringify(text))) continue;
        const candidates = [...new Set(byEnglish.get(JSON.stringify(text)) ?? [])];
        if (candidates.length === 1) {
          locale[key] = JSON.parse(candidates[0]);
          restored += 1;
        } else if (candidates.length > 1) {
          ambiguous += 1;
        }
      }
      write(`${dir}/${file}`, `${JSON.stringify(locale, null, 2)}\n`);
      report.push(`${dir}/${file}: restored ${restored}, ambiguous ${ambiguous}`);
    }
  }
  return report;
}

function apply() {
  let changed = 0;
  for (const file of trackedFiles()) {
    const text = readText(file);
    if (text === undefined) continue;
    const next = rebrandFile(file, text);
    if (next !== text) {
      write(file, next);
      changed += 1;
    }
  }
  applyTargetedEdits();
  writeBrandMarks();
  saveI18nSidecar();
  console.log(
    `rebranded ${changed} files; next: i18n:generate in apps/web, apps/mobile, apps/desktop, then i18n-remap`,
  );
}

function check() {
  const leftovers = [];
  for (const file of trackedFiles()) {
    const text = readText(file);
    if (text === undefined) continue;
    if (rebrandFile(file, text) !== text) leftovers.push(file);
  }
  if (leftovers.length > 0) {
    console.error(`T3 branding left in ${leftovers.length} files:\n${leftovers.join("\n")}`);
    process.exit(1);
  }
  // The .env.example edits match exact lines; a new upstream setting would slip past them.
  const upstreamSettings = (readText(".env.example") ?? "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#") && /t3\.codes/.test(line));
  if (upstreamSettings.length > 0) {
    console.error(`.env.example points at upstream's servers:\n${upstreamSettings.join("\n")}`);
    process.exit(1);
  }
  console.log("no rebrandable T3 branding left");
}

// Strings untranslated now but translated at `ref` (other than product names). Exits 1 on loss.
function i18nAudit(ref) {
  const lost = [];
  for (const dir of CATALOG_DIRS) {
    const atRef = (file) =>
      JSON.parse(
        NodeChildProcess.execFileSync("git", ["show", `${ref}:${dir}/${file}`], {
          cwd: ROOT,
          maxBuffer: 1 << 28,
        }).toString(),
      );
    const untranslated = (english, locale) =>
      new Set(
        Object.keys(english)
          .filter((key) => JSON.stringify(locale[key]) === JSON.stringify(english[key]))
          .map((key) => JSON.stringify(english[key])),
      );
    const englishBefore = atRef("en.json");
    const englishNow = readJson(`${dir}/en.json`);
    for (const file of NodeFS.readdirSync(NodePath.join(ROOT, dir))) {
      if (file === "en.json" || !file.endsWith(".json")) continue;
      const before = untranslated(englishBefore, atRef(file));
      const known = new Set(
        Object.values(englishBefore).map((text) => rebrandText(JSON.stringify(text))),
      );
      for (const text of untranslated(englishNow, readJson(`${dir}/${file}`))) {
        if (before.has(text) || !known.has(text)) continue;
        if (before.has(text.replace(/C9N Connect/g, "T3 Connect").replace(/C9N Work/g, "T3 Code")))
          continue;
        lost.push(`${dir}/${file}: ${text}`);
      }
    }
  }
  if (lost.length > 0) {
    console.error(`translations lost against ${ref}:\n${lost.join("\n")}`);
    process.exit(1);
  }
  console.log(`no translations lost against ${ref}`);
}

// macOS pre-Tahoe dock icons. ictool only exports them full-bleed, so composite the classic
// safe area (824px body inset 100px, rounded, soft shadow) from its iOS render. An
// approximation of Icon Composer's manual export (assets/README.md), which stays the reference.
async function macIcons() {
  const { default: sharp } = await import("sharp");
  const ictool = NodePath.join(
    NodeChildProcess.execFileSync("xcode-select", ["-p"]).toString().trim(),
    "../Applications/Icon Composer.app/Contents/Executables/ictool",
  );
  const variants = [
    ["assets/dev/app-icon.icon", "assets/dev/blueprint-macos-1024.png"],
    ["assets/nightly/app-icon.icon", "assets/nightly/nightly-macos-1024.png"],
    ["assets/prod/app-icon.icon", "assets/prod/black-macos-1024.png"],
  ];
  const canvas = 1024;
  const body = 824;
  const inset = (canvas - body) / 2;
  const radius = 185;
  const roundedRect = (fill) =>
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${body}" height="${body}"><rect width="${body}" height="${body}" rx="${radius}" fill="${fill}"/></svg>`,
    );
  const temporary = NodeFS.mkdtempSync(
    NodePath.join(NodeFS.realpathSync("/tmp"), "c9n-mac-icons-"),
  );
  for (const [source, target] of variants) {
    const rendered = NodePath.join(temporary, "ios.png");
    NodeChildProcess.execFileSync(ictool, [
      NodePath.join(ROOT, source),
      "--export-image",
      "--output-file",
      rendered,
      "--platform",
      "iOS",
      "--rendition",
      "Default",
      "--width",
      String(body),
      "--height",
      String(body),
      "--scale",
      "1",
      "--design-generation",
      "26",
    ]);
    const masked = await sharp(rendered)
      .resize(body, body)
      .composite([{ input: roundedRect("#fff"), blend: "dest-in" }])
      .png()
      .toBuffer();
    const shadow = await sharp({
      create: {
        width: canvas,
        height: canvas,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([
        {
          input: await sharp(roundedRect("rgba(0,0,0,0.45)")).png().toBuffer(),
          left: inset,
          top: inset + 10,
        },
      ])
      .blur(14)
      .png()
      .toBuffer();
    await sharp(shadow)
      .composite([{ input: masked, left: inset, top: inset }])
      .png()
      .toFile(NodePath.join(ROOT, target));
    console.log(`wrote ${target}`);
  }
  NodeFS.rmSync(temporary, { recursive: true });
}

// The longer name grows the agent context a little; record what the budget test measures.
function contextBudget() {
  const test = "apps/server/src/provider/AgentContextBudget.test.ts";
  let output = "";
  try {
    output = NodeChildProcess.execFileSync(
      NodePath.join(ROOT, "node_modules/.bin/vp"),
      ["test", "run", test],
      {
        cwd: ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
  } catch (error) {
    output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  }
  const measured = Object.fromEntries(
    [...output.replace(/\x1b\[[0-9;]*m/g, "").matchAll(/^\s*\+\s+"(\w+)": (\d+),?$/gm)].map(
      (match) => [match[1], Number(match[2])],
    ),
  );
  const file = "apps/server/src/provider/agentContextBudget.json";
  if (Object.keys(measured).length === 0) {
    console.log(`${file} already matches`);
    return;
  }
  write(file, `${JSON.stringify({ ...readJson(file), ...measured }, null, 2)}\n`);
  console.log(`${file}: ${JSON.stringify(measured)}`);
}

// release-mac.sh builds arm64 and x64 separately; the update check reads one latest-mac.yml per
// release and picks the file for its architecture from `files`.
function mergeLatestMac(firstFile, secondFile) {
  const [first, second] = [firstFile, secondFile].map((file) => NodeFS.readFileSync(file, "utf8"));
  const filesBlock = /^files:\n((?: {2}.*\n)+)/m;
  const version = (text) => /^version: (.+)$/m.exec(text)?.[1];
  if (version(first) !== version(second)) {
    throw new Error(`versions differ: ${version(first)} vs ${version(second)}`);
  }
  const [firstFiles, secondFiles] = [first, second].map((text) => {
    const match = filesBlock.exec(text);
    if (!match) throw new Error("latest-mac.yml has no files list");
    return match[1];
  });
  process.stdout.write(first.replace(filesBlock, `files:\n${firstFiles}${secondFiles}`));
}

const command = process.argv[2];
if (command === "mac-icons") await macIcons();
else if (command === "apply") apply();
else if (command === "i18n-remap") remapI18n(process.argv[3]);
else if (command === "check") check();
else if (command === "context-budget") contextBudget();
else if (command === "i18n-audit") i18nAudit(process.argv[3] ?? "upstream/main");
else if (command === "merge-latest-mac") mergeLatestMac(process.argv[3], process.argv[4]);
else {
  console.error("usage: c9n-work.mjs apply | i18n-remap | check | i18n-audit [ref]");
  process.exit(2);
}
