#!/usr/bin/env node
// Re-applies the C9N Work rebrand on top of upstream t3code; idempotent.
// Commands: apply, i18n-remap, check, mac-icons, i18n-audit [ref], merge-latest-mac, release-version.
// Order: scripts/rebrand/README.md.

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
// Built from the web app by sync.sh. Its minified code has names like T3, which the text rules
// would turn into a syntax error.
const WRAPPED_BUNDLE = "apps/mobile/src/features/wrapped/wrappedWebBundle.generated.json";
const EXCLUDED_FILES = new Set([
  WRAPPED_BUNDLE,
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
  "apps/server/src/speech/customWords.test.ts",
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
  // The Wrapped image people save and share.
  [/\bt3-code-wrapped-/g, "c9n-work-wrapped-"],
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
  "packages/client-runtime/src/newProvider.ts",
  "packages/provider-cursor/src/server/adapter.ts",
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

// An edit that upstream's refactors made stale must fail, not be skipped. So a deletion keeps a
// neighbour in `from` and `to` (an empty `to` always looks applied), and an insertion, with `from`
// inside `to`, counts as applied once `to` is there. The test ignores whitespace and commas before
// a closing bracket, because vp fmt may reflow an edit after it lands.
const squash = (text) => text.replace(/\s+/g, "").replace(/,(?=[)\]}]|$)/g, "");
function edit(file, edits) {
  let text = NodeFS.readFileSync(NodePath.join(ROOT, file), "utf8");
  for (const [from, to] of edits) {
    if (squash(to) === "") throw new Error(`${file}: an edit needs text left to find`);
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
  "packages/shared/src/remote.test.ts": [
    [`replace("t3code:", "t3code-dev:")`, `replace("c9n:", "c9n-dev:")`],
  ],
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
    [`/^t3code(?:-dev|-preview)?:\\/\\/(threads`, `/^c9n(?:-dev|-preview)?:\\/\\/(threads`],
  ],
  "apps/mobile/src/features/connection/pairing.test.ts": [
    [`["t3code", "t3code-dev", "t3code-preview", `, `["c9n", "c9n-dev", "c9n-preview", `],
  ],
  "apps/mobile/src/features/connection/pairing.ts": [
    [
      `  "t3code:",\n  "t3code-dev:",\n  "t3code-preview:",`,
      `  "c9n:",\n  "c9n-dev:",\n  "c9n-preview:",`,
    ],
  ],
  "apps/mobile-nitro/src/features/settings/pairing.ts": [
    [
      `  "t3code:",\n  "t3code-dev:",\n  "t3code-preview:",`,
      `  "c9n:",\n  "c9n-dev:",\n  "c9n-preview:",`,
    ],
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
  // The runtime inside WSL is upstream's `t3`; only the command that starts it is ours.
  "apps/desktop/src/app/DesktopCliCommand.test.ts": /\bruntimes\b/,
  "apps/desktop/src/wsl/wslCliCommand.ts": null,
  "apps/web/src/components/settings/CliCommandSettingsRow.tsx": null,
  "apps/web/src/state/desktopCliCommand.ts": null,
  // The command shown for setting up another computer.
  "apps/web/src/components/HostedEmptyState.tsx": null,
  "apps/web/src/components/InstallT3Commands.tsx": null,
  // `update`, `install` and `uninstall` manage upstream's `t3`, and their own help says so.
  "apps/server/src/binCli.ts": /newer t3|as the `t3` command|Remove t3 from/,
  // Tests that pin the command. Lines about the npm package (`npx t3`, `"name":"t3"`, `t3@`)
  // describe upstream's artifact and stay.
  "apps/server/src/binCli.test.ts": NPM_PACKAGE_LINE,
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
  edit("apps/desktop/src/wsl/wslCliCommand.ts", [
    [`"$local_bin/t3" "$home_bin/t3"`, `"$local_bin/${CLI}" "$home_bin/${CLI}"`],
    [`"$entry/t3"`, `"$entry/${CLI}"`],
    ["${entry%/}/t3", "${entry%/}/" + CLI],
    [`"$dir/t3"`, `"$dir/${CLI}"`],
  ]);
  // `binCli.ts` repeats these descriptions, and a test compares them.
  edit("apps/server/src/cli/serverCommand.ts", [
    ["Same as `t3`.", "Same as `" + CLI + "`."],
    ["pair with `t3 pair`.", "pair with `" + CLI + " pair`."],
    ["run `t3 up`.", "run `" + CLI + " up`."],
  ]);
  edit("apps/server/src/cli/up.ts", [
    ["Same as `t3 up --connect`.", "Same as `" + CLI + " up --connect`."],
  ]);
  edit("apps/server/src/cli/invocation.ts", [
    ["return `t3 ${input.subcommand}`;", "return `" + CLI + " ${input.subcommand}`;"],
    ["command !== `t3 ${subcommand}`", "command !== `" + CLI + " ${subcommand}`"],
    [`resolveCommandPath("t3")`, `resolveCommandPath("${CLI}")`],
  ]);
  edit("apps/web/src/lib/bootError.ts", [[`? "t3 triage"`, `? "${CLI} triage"`]]);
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

// pull_request_target / workflow_run workflows that hold signing, Expo and Cloudflare secrets,
// plus upstream's contribution policy (PR limits, size labels, vouch list) and its Expo preview.
// Upstream gates them on labels; here they only ever run in upstream's repository, like
// release.yml already does, until Code Passion audits them and adds its own secrets.
const UPSTREAM_ONLY_WORKFLOWS = [
  ".github/workflows/desktop-macos-preview-publish.yml",
  ".github/workflows/mobile-eas-preview-fork.yml",
  ".github/workflows/mobile-eas-preview.yml",
  ".github/workflows/pr-limits.yml",
  ".github/workflows/pr-size.yml",
  ".github/workflows/pr-vouch.yml",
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
      // Parenthesized: a condition that ends in `||` must not escape the guard.
      const folded = /^ {4}if: ([>|]-?)\n((?: {6}.*\n)+)/m.exec(block);
      if (folded)
        return block.replace(
          folded[0],
          `    if: ${folded[1]}\n      ${UPSTREAM_ONLY} && (\n${folded[2]}      )\n`,
        );
      const single = /^ {4}if: (.+)$/m.exec(block);
      if (single) return block.replace(single[0], `    if: ${UPSTREAM_ONLY} && (${single[1]})`);
      return block.replace(/^(.*\n(?: {4}name: .*\n)?)/, `$1    if: ${UPSTREAM_ONLY}\n`);
    });
    write(file, text.slice(0, jobsAt) + guarded.join(""));
  }
}

// Every pull_request_target run in this repository ends in startup_failure, even where the
// job's `if` is false, so the job guard alone leaves the noise. The trigger's own comment goes
// with it. A workflow left with no trigger keeps a manual one, which the job guard makes a no-op.
function dropPullRequestTarget() {
  for (const file of UPSTREAM_ONLY_WORKFLOWS) {
    const text = NodeFS.readFileSync(NodePath.join(ROOT, file), "utf8");
    let next = text.replace(/^(?: {2}#.*\n)*  pull_request_target:\n(?: {4}.*\n)*/m, "");
    if (/^on:\n(?! {2}\w)/m.test(next))
      next = next.replace(/^on:\n/m, "on:\n  workflow_dispatch:\n");
    write(file, next);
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
    // renderHtml throws on a slot without a value, so these go together with the template's line.
    ["    terms: TERMS,\n    guide: GUIDE,", "    guide: GUIDE,"],
    [
      '    liability: escapeHtml(m(msg("Use at your own risk. T3 Tools’ liability is limited."))),\n    termsLabel: escapeHtml(m(msg("Terms of Service"))),\n    guideLabel:',
      "    guideLabel:",
    ],
  ]);
  edit("apps/desktop/src/window/frontendPicker.html", [
    [
      '          <p>__permissions__</p>\n          <p>__liability__ <a href="__terms__">__termsLabel__</a></p>\n',
      "          <p>__permissions__</p>\n",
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
  // Every channel is on the same page: the releases list has stable and beta builds.
  edit("packages/shared/src/cliRelease.ts", [
    [
      'export function desktopDownloadPage(channel: "latest" | "nightly"): string {\n  return channel === "nightly"\n    ? "https://t3.codes/download?channel=nightly"\n    : "https://t3.codes/download";\n}',
      `export function desktopDownloadPage(_channel: "latest" | "nightly"): string {\n  return "${OWN_RELEASES}";\n}`,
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
  dropPullRequestTarget();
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
  // The script that runs on an SSH device host, and the server that runs commands in its folder.
  edit("apps/server/src/device/sshDevice.raw.cjs", [
    [`path.join(os.homedir(), ".t3", "device")`, `path.join(os.homedir(), ".c9n-work", "device")`],
  ]);
  edit("apps/server/src/device/SshDeviceHost.ts", [
    ["$HOME/.t3/device/hosts/", "$HOME/.c9n-work/device/hosts/"],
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
    [`WINDOWS_PACKAGED_PAYLOAD_FILE_LIMIT = 90;`, `WINDOWS_PACKAGED_PAYLOAD_FILE_LIMIT = 128;`],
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
      `    include: ["src/**/*.test.ts", "stories/**/*.story.ts", "benchmarks/**/*.test.ts"],\n`,
      `    include: ["src/**/*.test.ts", "stories/**/*.story.ts", "benchmarks/**/*.test.ts"],\n    testTimeout: 30_000,\n`,
    ],
  ]);
  // Same runners: the Test job passed every test but ran out of upstream's 10 minutes.
  edit(".github/workflows/ci.yml", [
    [
      "    name: Test\n    needs: changes\n    if: ${{ !cancelled() && needs.changes.outputs.test != 'false' }}\n    runs-on: ubuntu-24.04\n    timeout-minutes: 10\n",
      "    name: Test\n    needs: changes\n    if: ${{ !cancelled() && needs.changes.outputs.test != 'false' }}\n    runs-on: ubuntu-24.04\n    timeout-minutes: 25\n",
    ],
  ]);
  // Passkeys serve Connect sign-in, which is off, so a signed Mac build needs no provisioning
  // profile: without T3CODE_MACOS_PROVISIONING_PROFILE it signs with Developer ID and
  // brand/entitlements.mac.plist (upstream's passkey entitlements minus the passkey keys).
  edit("scripts/build-desktop-artifact.ts", [
    [
      `...(signed ? { sign: path.join(repoRoot, "scripts/sign-macos.ts") } : {}),`,
      `...(signed\n        ? {\n            sign: path.join(repoRoot, "scripts/sign-macos.ts"),\n            entitlements: path.join(repoRoot, "scripts/rebrand/brand/entitlements.mac.plist"),\n          }\n        : {}),`,
    ],
    [
      `    options.platform === "mac" && options.signed\n      ? yield* Effect.try({\n          try: () => resolveMacPasskeySigningConfiguration(`,
      `    options.platform === "mac" &&\n    options.signed &&\n    loadRepoEnv({ repoRoot }).T3CODE_MACOS_PROVISIONING_PROFILE?.trim()\n      ? yield* Effect.try({\n          try: () => resolveMacPasskeySigningConfiguration(`,
    ],
  ]);
  // Passkeys are off, so a signed Mac build needs no provisioning profile (see above).
  edit(".github/workflows/release-desktop.yml", [
    [
      `              if ! has_all "$APPLE_TEAM_ID" "$MACOS_PROVISIONING_PROFILE"; then
                echo "macOS signing is configured, but APPLE_TEAM_ID or MACOS_PROVISIONING_PROFILE is missing." >&2
                exit 1
              fi

              key_path="$RUNNER_TEMP/AuthKey_\${APPLE_API_KEY_ID}.p8"
              printf '%s' "$APPLE_API_KEY" > "$key_path"
              export APPLE_API_KEY="$key_path"

              profile_path="$RUNNER_TEMP/t3code.provisionprofile"
              printf '%s' "$MACOS_PROVISIONING_PROFILE" | base64 -D > "$profile_path"
              security cms -D -i "$profile_path" >/dev/null
              export T3CODE_APPLE_TEAM_ID="$APPLE_TEAM_ID"
              export T3CODE_MACOS_PROVISIONING_PROFILE="$profile_path"

`,
      `              key_path="$RUNNER_TEMP/AuthKey_\${APPLE_API_KEY_ID}.p8"
              printf '%s' "$APPLE_API_KEY" > "$key_path"
              export APPLE_API_KEY="$key_path"

              if [[ -n "$MACOS_PROVISIONING_PROFILE" ]]; then
                if [[ -z "$APPLE_TEAM_ID" ]]; then
                  echo "MACOS_PROVISIONING_PROFILE is set, but APPLE_TEAM_ID is missing." >&2
                  exit 1
                fi
                profile_path="$RUNNER_TEMP/t3code.provisionprofile"
                printf '%s' "$MACOS_PROVISIONING_PROFILE" | base64 -D > "$profile_path"
                security cms -D -i "$profile_path" >/dev/null
                export T3CODE_APPLE_TEAM_ID="$APPLE_TEAM_ID"
                export T3CODE_MACOS_PROVISIONING_PROFILE="$profile_path"
              fi

`,
    ],
  ]);
  // The profile is optional for us (see above), so the release doc stops listing it as required.
  edit("docs/operations/03_release.md", [
    [
      `\`MACOS_PROVISIONING_PROFILE\` (base64 profile for \`co.codepassion.c9nwork\` with Associated Domains).
- **Variables:** \`APPLE_TEAM_ID\`, optional \`CLERK_PASSKEY_RP_DOMAINS\`.`,
      `optional \`MACOS_PROVISIONING_PROFILE\` (base64 profile for \`co.codepassion.c9nwork\` with Associated Domains; without it the build signs with \`scripts/rebrand/brand/entitlements.mac.plist\` and no passkeys).
- **Variables:** \`APPLE_TEAM_ID\` (only with a profile), optional \`CLERK_PASSKEY_RP_DOMAINS\`.`,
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
      `  {\n    notifyDownloaded,\n    reportError = toastUpdateError,\n  }: { readonly notifyDownloaded: boolean; readonly reportError?: ReportLocalUpdateError },\n): Promise<string | null> {\n  try {\n    const result = await bridge.downloadUpdate();\n    if (result.completed && notifyDownloaded) {\n      showDesktopUpdateDownloadedToast(bridge, result.state, await getMessages());\n    }\n    const actionError = getDesktopUpdateActionError(result);\n    if (actionError)\n      reportError((await getMessages())(msg("Could not download update")), actionError);\n    return result.completed ? getDesktopUpdateDownloadedVersion(result.state) : null;\n  } catch (error) {`,
      `  {\n    reportError = toastUpdateError,\n  }: { readonly notifyDownloaded: boolean; readonly reportError?: ReportLocalUpdateError },\n): Promise<string | null> {\n  try {\n    await bridge.openExternal(\`\${getDesktopUpdateReleaseHistoryUrl()}/latest\`);\n    return null;\n  } catch (error) {`,
    ],
    [
      `} from "../desktopUpdate.logic";\nimport { showDesktopUpdateDownloadedToast } from "../desktopUpdate.toast";\n`,
      `} from "../desktopUpdate.logic";\n`,
    ],
    [
      `  getDesktopUpdateInstallConfirmationMessage,\n  installDesktopUpdate,`,
      `  getDesktopUpdateInstallConfirmationMessage,\n  getDesktopUpdateReleaseHistoryUrl,\n  installDesktopUpdate,`,
    ],
  ]);
  // Only that in-app download showed this toast, and CI's knip check reports unused exports.
  edit("apps/web/src/components/desktopUpdate.toast.tsx", [
    [
      `export function showDesktopUpdateDownloadedToast(`,
      `/** @public */\nexport function showDesktopUpdateDownloadedToast(`,
    ],
  ]);
  // The app menu's Check for Updates… does the same from the main process.
  edit("apps/desktop/src/window/DesktopApplicationMenu.ts", [
    [
      `    if (response === 0) yield* updates.download;`,
      `    if (response === 0) {\n      yield* Effect.promise(() =>\n        Electron.shell\n          .openExternal("https://${OWN_REPOSITORY}/releases/latest")\n          .then(\n            () => undefined,\n            () => undefined,\n          ),\n      );\n    }`,
    ],
  ]);
  // An unpacked Linux AppImage gets a manual update notice only when it reads the project's own feed.
  edit("apps/desktop/src/updates/DesktopUpdates.ts", [
    [
      `feed.owner === "pingdotgg" && feed.repo === "t3code"`,
      `feed.owner === "codepassion-team" && feed.repo === "c9n-work"`,
    ],
  ]);
  // Team links rail (issue #10): a self-contained column inside the thread sidebar. Mounting it is
  // the only upstream markup change; the sidebar grows by the rail's 2.75rem so the thread list
  // keeps upstream's default and minimum widths.
  edit("apps/web/src/components/Sidebar.tsx", [
    [
      `import { SidebarThreadHeader } from "./sidebar/SidebarThreadHeader";`,
      `import { SidebarThreadHeader } from "./sidebar/SidebarThreadHeader";\nimport { TeamLinksRail } from "./sidebar/TeamLinksRail";`,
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
  // Product analytics: upstream collects at its Minimal level by default and sends to
  // ingest.t3.codes. That default host is gone, and without a host the level is locked to Off, so
  // Settings and first run say it is off and neither an old choice nor T3CODE_TELEMETRY_ENABLED
  // turns it on. There is no C9N Work privacy policy yet, so its link points at this repository.
  edit("apps/server/src/telemetry/AnalyticsService.ts", [
    [`Config.withDefault("https://ingest.t3.codes")`, `Config.withDefault("")`],
    [
      `    const status = resolveTelemetryStatus({ env: hostEnvironment, configuredTier, deniedByPolicy });\n`,
      `    const status = resolveTelemetryStatus({ env: hostEnvironment, configuredTier, deniedByPolicy });\n    // C9N Work has no ingest service, so telemetry stays off until the user names a host of their own.\n    if (telemetryConfig.ingestHost.trim() === "" && status.lockedBy !== "managed_policy") {\n      return { ...status, effectiveTier: "off", lockedBy: "environment", lockDetail: "C9N Work" };\n    }\n`,
    ],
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
      `  readonly holdFirstSend?: Effect.Effect<void>;\n}\n`,
      `  readonly holdFirstSend?: Effect.Effect<void>;\n  /** The ingest host; blank is how C9N Work ships. */\n  readonly host?: string;\n  readonly base?: typeof AnalyticsService.layer;\n}\n`,
    ],
    [
      `  { env = {}, policy, settings = {}, statuses = [204], holdFirstSend }: Harness = {},\n`,
      `  {\n    env = {},\n    policy,\n    settings = {},\n    statuses = [204],\n    holdFirstSend,\n    host = "http://localhost",\n    base = AnalyticsService.layer,\n  }: Harness = {},\n`,
    ],
    [
      `        AnalyticsService.layer.pipe(\n          Layer.provide(\n            Layer.mergeAll(\n              ServerConfig.ServerConfig.layerTest(process.cwd(), { prefix: "t3-telemetry-" }),\n              ConfigProvider.layer(\n                ConfigProvider.fromUnknown({\n                  T3CODE_TELEMETRY_HOST: "http://localhost",\n                  // A name`,
      `        base.pipe(\n          Layer.provide(\n            Layer.mergeAll(\n              ServerConfig.ServerConfig.layerTest(process.cwd(), { prefix: "t3-telemetry-" }),\n              ConfigProvider.layer(\n                ConfigProvider.fromUnknown({\n                  T3CODE_TELEMETRY_HOST: host,\n                  // A name`,
    ],
    // Without a host nothing is queued, and this test is about a send that hangs.
    [
      `              ServerConfig.ServerConfig.layerTest(process.cwd(), { prefix: "t3-telemetry-" }),\n              Layer.succeed(HostProcess.Environment, {}),\n`,
      `              ServerConfig.ServerConfig.layerTest(process.cwd(), { prefix: "t3-telemetry-" }),\n              ConfigProvider.layer(\n                ConfigProvider.fromUnknown({ T3CODE_TELEMETRY_HOST: "http://localhost" }),\n              ),\n              Layer.succeed(HostProcess.Environment, {}),\n`,
    ],
    // Both tests in one edit: two insertions before the same anchor would each push the other
    // out of its `to`, and every run would add them again.
    [
      `  it.effect("sends nothing when a managed policy or CI turns it off", () =>`,
      `  it.effect("is locked off, whatever was chosen, until the user names an ingest host", () =>\n    Effect.gen(function* () {\n      const batches = yield* sentBy(\n        (analytics) =>\n          Effect.gen(function* () {\n            const locked = {\n              effectiveTier: "off",\n              lockedBy: "environment",\n              lockDetail: "C9N Work",\n            } as const;\n            assert.deepInclude(yield* analytics.status, locked);\n            const refused = yield* Effect.flip(analytics.setTier({ tier: "full" }));\n            assert.equal(refused._tag, "TelemetryLockedError");\n            assert.isFalse(\n              yield* analytics.record("feature.used", { feature: "terminal.open" }),\n            );\n            yield* analytics.flush;\n          }),\n        {\n          host: " ",\n          env: { T3CODE_TELEMETRY_ENABLED: "true" },\n          settings: { telemetryTier: "full" },\n        },\n      );\n      assert.deepEqual(batches, []);\n    }),\n  );\n\n  it.effect("the shipped layer sends nothing, even to an ingest host the user names", () =>\n    Effect.gen(function* () {\n      const batchesFrom = (base: typeof AnalyticsService.layer) =>\n        sentBy(\n          (analytics) =>\n            Effect.gen(function* () {\n              assert.isTrue(\n                yield* analytics.record("feature.used", { feature: "terminal.open" }),\n              );\n              yield* analytics.flush;\n            }),\n          { env: { T3CODE_TELEMETRY_ENABLED: "true" }, base },\n        );\n      assert.lengthOf(yield* batchesFrom(AnalyticsService.layer), 1);\n      assert.deepEqual(yield* batchesFrom(AnalyticsService.layerOffline), []);\n    }),\n  );\n\n  it.effect("sends nothing when a managed policy or CI turns it off", () =>`,
    ],
  ]);
  // Beyond the lock and the empty host, the server runs the service with an HTTP client that
  // answers every request itself, so no setting can make analytics reach the network.
  edit("apps/server/src/telemetry/AnalyticsService.ts", [
    [
      `export const layer = Layer.effect(AnalyticsService, make);`,
      `export const layer = Layer.effect(AnalyticsService, make);\n\n// C9N Work sends no product analytics: every request is answered here and none reaches the network.\nexport const layerOffline = layer.pipe(\n  Layer.provide(\n    Layer.succeed(\n      HttpClient.HttpClient,\n      HttpClient.make((request) =>\n        Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))),\n      ),\n    ),\n  ),\n);`,
    ],
  ]);
  edit("apps/server/src/server.ts", [
    [
      `        AnalyticsService.layer.pipe(\n          Layer.provide(ManagedPolicy.layer),`,
      `        AnalyticsService.layerOffline.pipe(\n          Layer.provide(ManagedPolicy.layer),`,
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
      `C9N Work collects pseudonymous product usage data to improve the app. To change the level\n          or turn it off, open Settings. For details, see the{" "}`,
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
    ["${linuxHome}/.local/bin/t3`", "${linuxHome}/.local/bin/" + CLI + "`"],
    ["${aliasDir}/t3`", "${aliasDir}/" + CLI + "`"],
  ]);
  edit("apps/desktop/src/app/DesktopCliShim.test.ts", [
    [`spawnSync("./bin/t3"`, `spawnSync("./bin/${CLI}"`],
  ]);
  edit("apps/server/src/terminal/Manager.ts", [
    [`TERM_PROGRAM = "t3code"`, `TERM_PROGRAM = "c9n-work"`],
  ]);
  edit("packages/client-runtime/src/githubStarPrompt.ts", [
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
  // Rows sort by name, and "C9N Work · cups" comes before "cups".
  edit("packages/client-runtime/src/accessMatrix.test.ts", [
    [
      `      ["cups", "laptop", [1, 1]],\n      ["C9N Work · cups", null, [1]],`,
      `      ["C9N Work · cups", null, [1]],\n      ["cups", "laptop", [1, 1]],`,
    ],
  ]);
  gitMove(
    "apps/desktop/resources/linux/com.t3tools.t3code.metainfo.xml",
    "apps/desktop/resources/linux/co.codepassion.c9nwork.metainfo.xml",
  );
  edit("apps/desktop/resources/linux/co.codepassion.c9nwork.metainfo.xml", [
    [`<name>T3 Tools Inc.</name>`, `<name>Code Passion Co., Ltd.</name>`],
  ]);
  // Wordmark suffixes and labels that sit beside the mark. The product name is the copy now, so
  // the untranslated-copy waivers have nothing left to waive.
  edit("apps/web/src/components/sidebar/SidebarChrome.tsx", [
    [`<T3Wordmark aria-label="T3" `, `<T3Wordmark brand aria-label="${PRODUCT}" `],
    [
      `        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}\n        {"Code"}\n`,
      `        {"${PRODUCT}"}\n`,
    ],
  ]);
  edit("apps/web/src/components/ui/standalone-page.tsx", [
    [
      `          {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}\n          <span className="text-lg font-medium tracking-tight">Code</span>\n`,
      `          <span className="text-lg font-medium tracking-tight">${PRODUCT}</span>\n`,
    ],
  ]);
  edit("apps/mobile/src/components/CompactBrandTitle.tsx", [
    [`const WORDMARK_SUFFIX = "Code";`, `const WORDMARK_SUFFIX = "${PRODUCT}";`],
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
  applyWrappedMarks();
  applyHostedAppDefaultEdits();
}

// Wrapped, the year in review, draws the mark on its start page and on the image people post. Ours
// is square where upstream's is wide, so the boxes around it change too.
function applyWrappedMarks() {
  const pathAt = /(export const T3_WORDMARK_PATH =\n  )"[^"]+";/;
  for (const file of [
    "apps/web/src/components/t3WordmarkPath.ts",
    "packages/client-runtime/src/state/wrapped.ts",
  ]) {
    const text = readText(file) ?? "";
    if (!pathAt.test(text)) throw new Error(`${file}: wordmark path not found`);
    write(file, text.replace(pathAt, `$1"${MARK_PATHS.join("")}";`));
  }
  edit("apps/web/src/components/t3WordmarkPath.ts", [
    [
      '/** The "T3" glyphs, in the 15.5309 37 94.3941 56.96 view box. Shared with canvas renderers. */\nexport const T3_WORDMARK_VIEWBOX = {\n  x: 15.5309,\n  y: 37,\n  width: 94.3941,\n  height: 56.96,\n}',
      `/** The ${PRODUCT} mark, in the ${MARK_VIEWBOX} view box. Shared with canvas renderers. */\nexport const T3_WORDMARK_VIEWBOX = {\n  x: 80,\n  y: 80,\n  width: 480.27,\n  height: 480,\n}`,
    ],
  ]);
  edit("apps/web/src/components/wrapped/scene.ts", [
    [
      "/* The T sits on y=93 and is 56 tall; the 3 overshoots that box slightly, as a round glyph should. */\nexport const T3_MARK: Mark = {\n  x: 15.5309,\n  y: 37,\n  w: 94.3941,\n  h: 56,\n",
      "export const T3_MARK: Mark = {\n  x: 80,\n  y: 80,\n  w: 480.27,\n  h: 480,\n",
    ],
  ]);
  edit("apps/web/src/components/wrapped/shareCard.ts", [
    [
      `to set "Code" as tall as the ${PRODUCT} beside it.`,
      "to set the name as tall as the mark beside it.",
    ],
    ['nameBase, "Code", nameSize', `nameBase, "${PRODUCT}", nameSize`],
  ]);
  edit("apps/mobile/src/features/wrapped/WrappedHorizonVisuals.tsx", [
    [
      "  const mark = Math.min(300, Math.round(width * 0.74));\n  const height = Math.round((mark * 56.96) / 94.3941);\n",
      "  // Square, and as tall on the page as upstream's wide mark.\n  const mark = Math.round(Math.min(300, width * 0.74) * 0.6034);\n  const height = mark;\n",
    ],
    ['viewBox="15.5309 37 94.3941 56.96"', `viewBox="${MARK_VIEWBOX}"`],
    [
      '<Rect x="0" y="37" width="130" height="57" ',
      '<Rect x="80" y="80" width="480.27" height="480" ',
    ],
    ['transform="translate(0, 130.96) scale(1, -1)"', 'transform="translate(0, 640) scale(1, -1)"'],
  ]);
  edit("apps/mobile-nitro/src/features/wrapped/WrappedScreen.tsx", [
    [
      "// The mark is 94.4 wide and 57 tall, so this square holds it and two thirds of its reflection.",
      "// The mark is 480 wide and tall, so this square holds it and two thirds of its reflection.",
    ],
    ['viewBox="15.5309 37 94.3941 94.3941"', 'viewBox="80 80 795.5 795.5"'],
    ["matrix(1 0 0 -1 0 187.92)", "matrix(1 0 0 -1 0 1120)"],
  ]);
}

// Hosted-app defaults (#16): C9N Work never contacts, or links a user to, T3's hosted services
// unless a host of our own is configured (T3CODE_HOSTED_APP_URL, VITE_HOSTED_APP_URL).
function applyHostedAppDefaultEdits() {
  edit(".env.example", [
    [
      "\n# Optional: hosted app origin used by the CLI's out-of-band OAuth flow.\n# Defaults to https://app.t3.codes; override to test against a staging deployment.\n# T3CODE_HOSTED_APP_URL=https://nightly.app.t3.codes\n",
      "\n# Optional: a hosted app origin of our own. Unset means no hosted app: thread links stay\n# c9n:// links and agent approval happens on the local server.\n# T3CODE_HOSTED_APP_URL=\n",
    ],
  ]);
  edit(".github/workflows/release.yml", [
    [
      '\n          router_url="${T3CODE_WEB_ROUTER_URL:-https://app.t3.codes}"\n          if [[ "${{ needs.preflight.outputs.release_channel }}" == "stable" ]]; then',
      '\n          if [[ -z "${T3CODE_WEB_ROUTER_URL:-}" ]]; then\n            echo "Set the T3CODE_WEB_ROUTER_URL repository variable to deploy the hosted web app; there is no default host." >&2\n            exit 1\n          fi\n          router_url="$T3CODE_WEB_ROUTER_URL"\n          if [[ "${{ needs.preflight.outputs.release_channel }}" == "stable" ]]; then',
    ],
    [
      '\n          router_url="${T3CODE_WEB_ROUTER_URL:-https://app.t3.codes}"\n          latest_domain="${T3CODE_WEB_LATEST_DOMAIN:-latest.app.t3.codes}"\n          nightly_domain="${T3CODE_WEB_NIGHTLY_DOMAIN:-nightly.app.t3.codes}"\n          router_domain="${router_url#http://}"',
      '\n          if [[ -z "${T3CODE_WEB_ROUTER_URL:-}" || -z "${T3CODE_WEB_LATEST_DOMAIN:-}" || -z "${T3CODE_WEB_NIGHTLY_DOMAIN:-}" ]]; then\n            echo "Set the T3CODE_WEB_ROUTER_URL, T3CODE_WEB_LATEST_DOMAIN and T3CODE_WEB_NIGHTLY_DOMAIN repository variables to alias the hosted web app; there is no default host." >&2\n            exit 1\n          fi\n          router_url="$T3CODE_WEB_ROUTER_URL"\n          latest_domain="$T3CODE_WEB_LATEST_DOMAIN"\n          nightly_domain="$T3CODE_WEB_NIGHTLY_DOMAIN"\n          router_domain="${router_url#http://}"',
    ],
  ]);
  edit("apps/mobile-nitro/src/features/thread/MessageMarkdown.tsx", [
    [
      '} from "@t3tools/shared/path";\nimport {\n  hostedThreadLink,\n  parseThreadLinkHref,\n  type ThreadLink,',
      '} from "@t3tools/shared/path";\nimport {\n  copyableThreadLink,\n  parseThreadLinkHref,\n  type ThreadLink,',
    ],
    [
      '      if (target.kind === "thread") {\n        copyText(hostedThreadLink(linkedThreadRef(target.link, threadRef.environmentId)));\n      }',
      '      if (target.kind === "thread") {\n        copyText(copyableThreadLink(linkedThreadRef(target.link, threadRef.environmentId)));\n      }',
    ],
  ]);
  edit("apps/mobile-nitro/src/features/thread/Timeline.tsx", [
    [
      'import { hostedThreadLink } from "@t3tools/shared/threadLinks";',
      'import { copyableThreadLink } from "@t3tools/shared/threadLinks";',
    ],
    ["openLink(hostedThreadLink(props.target))", "openLink(copyableThreadLink(props.target))"],
  ]);
  edit("apps/mobile/app.config.test.ts", [
    [
      'import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";\nimport { afterEach, expect, it, vi } from "vite-plus/test";',
      'import { afterEach, expect, it, vi } from "vite-plus/test";',
    ],
    [
      "  expect(config.android?.package).toBe(identifier);\n  // Copied thread links open this app only while app.t3.codes lists it.\n  const host = new URL(DEFAULT_HOSTED_APP_URL).host;\n  expect(config.ios?.associatedDomains).toContain(`applinks:${host}`);\n  expect(appleAppSiteAssociation.applinks.details[0]?.appIDs).toContain(",
      '  expect(config.android?.package).toBe(identifier);\n  // No build claims links on upstream\'s hosted app: iOS and Android would fetch its association files.\n  expect(config.ios?.associatedDomains?.some((domain) => domain.endsWith("app.t3.codes"))).toBe(\n    false,\n  );\n  expect(config.android?.intentFilters).toBeUndefined();\n  expect(appleAppSiteAssociation.applinks.details[0]?.appIDs).toContain(',
    ],
    [
      '  );\n  expect(config.android?.intentFilters?.[0]?.data).toEqual([\n    { scheme: "https", host, pathPrefix: "/threads/" },\n  ]);\n  expect(assetLinks.map((link) => link.target.package_name)).toContain(identifier);',
      "  );\n  expect(assetLinks.map((link) => link.target.package_name)).toContain(identifier);",
    ],
  ]);
  edit("apps/mobile/app.config.ts", [
    [
      'const variant = VARIANT_CONFIG[APP_VARIANT];\n// Copied thread links open the app. app.t3.codes/.well-known lists every variant\'s identifiers.\nconst HOSTED_APP_HOST = "app.t3.codes";\nconst iosBundleIdentifier = isIosPersonalTeamBuild',
      "const variant = VARIANT_CONFIG[APP_VARIANT];\nconst iosBundleIdentifier = isIosPersonalTeamBuild",
    ],
    [
      "      `webcredentials:${variant.relyingParty}`,\n      `applinks:${HOSTED_APP_HOST}`,\n    ],",
      "      `webcredentials:${variant.relyingParty}`,\n    ],",
    ],
    [
      '    blockedPermissions: ["android.permission.ACTIVITY_RECOGNITION"],\n    intentFilters: [\n      {\n        action: "VIEW",\n        autoVerify: true,\n        data: [{ scheme: "https", host: HOSTED_APP_HOST, pathPrefix: "/threads/" }],\n        category: ["BROWSABLE", "DEFAULT"],\n      },\n    ],\n  },',
      '    blockedPermissions: ["android.permission.ACTIVITY_RECOGNITION"],\n  },',
    ],
  ]);
  edit("apps/mobile/src/App.tsx", [
    [
      'import * as Function from "effect/Function";\nimport { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";\n',
      'import * as Function from "effect/Function";\n',
    ],
    [
      'const appLinking = {\n  prefixes: [\n    Linking.createURL("/"),\n    "c9n://",\n    "c9n-dev://",\n    "c9n-preview://",\n    DEFAULT_HOSTED_APP_URL,\n  ],\n  config: { initialRouteName: "Home" },',
      'const appLinking = {\n  prefixes: [Linking.createURL("/"), "c9n://", "c9n-dev://", "c9n-preview://"],\n  config: { initialRouteName: "Home" },',
    ],
  ]);
  edit("apps/mobile/src/features/threads/ThreadFeed.tsx", [
    [
      "import {\n  hasThreadLinks,\n  hostedThreadLink,\n  parseThreadLinkHref,\n  threadLinkRefs,",
      "import {\n  hasThreadLinks,\n  copyableThreadLink,\n  parseThreadLinkHref,\n  threadLinkRefs,",
    ],
    [
      "          cancelPendingWorkRowCopy();\n          copyTextWithHaptic(hostedThreadLink(thread));\n        }",
      "          cancelPendingWorkRowCopy();\n          copyTextWithHaptic(copyableThreadLink(thread));\n        }",
    ],
  ]);
  edit("apps/server/src/auth/McpOAuth.test.ts", [
    [
      'import * as Clock from "effect/Clock";\nimport * as Effect from "effect/Effect";',
      'import * as Clock from "effect/Clock";\nimport * as ConfigProvider from "effect/ConfigProvider";\nimport * as Effect from "effect/Effect";',
    ],
    [
      "  linkState: McpOAuthHttp.McpOAuthCloudLinkState,\n) =>\n  Layer.mergeAll(",
      "  linkState: McpOAuthHttp.McpOAuthCloudLinkState,\n  hostedAppUrl?: string,\n) =>\n  Layer.mergeAll(",
    ],
    [
      "          Layer.provide(McpOAuth.layer),\n          Layer.provide(ServerSettings.layerTest()),\n",
      "          Layer.provide(McpOAuth.layer),\n          Layer.provide(ServerSettings.layerTest()),\n          Layer.provide(\n            ConfigProvider.layer(\n              ConfigProvider.fromEnv({\n                env: hostedAppUrl === undefined ? {} : { T3CODE_HOSTED_APP_URL: hostedAppUrl },\n              }),\n            ),\n          ),\n",
    ],
    [
      '  use: (handler: Handler, auth: EnvironmentAuth.EnvironmentAuth["Service"]) => Effect.Effect<A, E>,\n  linkState = notLinked,\n) =>\n  Effect.gen(function* () {',
      '  use: (handler: Handler, auth: EnvironmentAuth.EnvironmentAuth["Service"]) => Effect.Effect<A, E>,\n  linkState = notLinked,\n  hostedAppUrl?: string,\n) =>\n  Effect.gen(function* () {',
    ],
    [
      "    const layerRoutes = makeLayerRoutes((auth) => {\n      routerAuth = auth;\n    }, linkState).pipe(",
      "    const layerRoutes = makeLayerRoutes(\n      (auth) => {\n        routerAuth = auth;\n      },\n      linkState,\n      hostedAppUrl,\n    ).pipe(",
    ],
    [
      'it.effect(\n  "sends an app sign-in on the linked tunnel to the hosted app, and a link to its own page",\n  () =>\n    Effect.gen(function* () {\n      const handoff = (tunnelHostname: string, peerLink = false) =>\n        withRoutes(',
      'it.effect(\n  "sends an app sign-in on the linked tunnel to the configured hosted app, and a link to its own page",\n  () =>\n    Effect.gen(function* () {\n      const handoff = (tunnelHostname: string, peerLink = false, hostedAppUrl?: string) =>\n        withRoutes(',
    ],
    [
      '          { ...notLinked, linked: true, tunnelHostname },\n        );\n\n      const onTunnel = yield* handoff("box.example.ts.net");\n      const hosted = new URL(onTunnel.location);\n      expect(`${hosted.origin}${hosted.pathname}`).toBe("https://app.t3.codes/approve-agent");\n      expect(hosted.searchParams.get("environment")).toEqual(expect.any(String));',
      '          { ...notLinked, linked: true, tunnelHostname },\n          hostedAppUrl,\n        );\n\n      const unconfigured = yield* handoff("box.example.ts.net");\n      expect(unconfigured.location).toBe(`/connect-agent?${unconfigured.query}`);\n\n      const onTunnel = yield* handoff("box.example.ts.net", false, "https://hosted.example.test");\n      const hosted = new URL(onTunnel.location);\n      expect(`${hosted.origin}${hosted.pathname}`).toBe(\n        "https://hosted.example.test/approve-agent",\n      );\n      expect(hosted.searchParams.get("environment")).toEqual(expect.any(String));',
    ],
    [
      '\n      const elsewhere = yield* handoff("other.t3coderelay.com");\n      expect(elsewhere.location).toBe(`/connect-agent?${elsewhere.query}`);\n      const peerLink = yield* handoff("box.example.ts.net", true);\n      expect(peerLink.location).toBe(`/connect-agent?${peerLink.query}`);',
      '\n      const elsewhere = yield* handoff(\n        "other.t3coderelay.com",\n        false,\n        "https://hosted.example.test",\n      );\n      expect(elsewhere.location).toBe(`/connect-agent?${elsewhere.query}`);\n      const peerLink = yield* handoff("box.example.ts.net", true, "https://hosted.example.test");\n      expect(peerLink.location).toBe(`/connect-agent?${peerLink.query}`);',
    ],
    [
      'it.effect(\n  "gives outside clients thread links that do not need C9N Connect when a policy turns it off",\n  () => {\n    const layerPolicy = ManagedPolicy.layerTest({\n      schemaVersion: 1,\n      organization: "Example",\n      limits: { connect: false },\n    });',
      'it.effect.each([{ connect: false }, { connect: true }])(\n  "gives outside clients thread links to this server without a hosted app, C9N Connect allowed: $connect",\n  (limits) => {\n    const layerPolicy = ManagedPolicy.layerTest({\n      schemaVersion: 1,\n      organization: "Example",\n      limits,\n    });',
    ],
    [
      '          new Request("http://127.0.0.1:39123/mcp", {\n            headers: { authorization: `Bearer ${client.token}` },',
      '          new Request("http://127.0.0.1:39123/mcp", {\n            headers: { host: "127.0.0.1:39123", authorization: `Bearer ${client.token}` },',
    ],
    [
      '      expect(link.startsWith("https://app.t3.codes/")).toBe(false);',
      '      expect(link.startsWith("http://127.0.0.1:39123/")).toBe(true);',
    ],
  ]);
  edit("apps/server/src/auth/McpOAuth.ts", [
    [
      'import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";\nimport { encodeOAuthScope } from "@t3tools/shared/oauthScope";',
      'import { encodeOAuthScope } from "@t3tools/shared/oauthScope";',
    ],
    [
      '    const environmentId = yield* environment.getEnvironmentId;\n    const hostedAppUrl = yield* hostedAppUrlConfig.pipe(\n      Effect.catch((cause) =>\n        Effect.logWarning("Outside MCP clients get app.t3.codes thread links", { cause }).pipe(\n          Effect.as(DEFAULT_HOSTED_APP_URL),\n        ),',
      '    const environmentId = yield* environment.getEnvironmentId;\n    const hostedAppUrl = Option.getOrUndefined(\n      yield* hostedAppUrlConfig.pipe(\n        Effect.catch((cause) =>\n          Effect.logWarning("Outside MCP clients get thread links the hosted app cannot open", {\n            cause,\n          }).pipe(Effect.as(Option.none<string>())),\n        ),',
    ],
    [
      "    // Without C9N Connect the hosted app cannot reach this server; link to the origin the client used.\n    const threadLinkOrigin = (request: HttpServerRequest.HttpServerRequest) =>\n      connectAllowed ? hostedAppUrl : requestUrls(request).issuer;",
      "    // Without C9N Connect, or a hosted app of our own, link to the origin the client used.\n    const threadLinkOrigin = (request: HttpServerRequest.HttpServerRequest) =>\n      connectAllowed && hostedAppUrl !== undefined ? hostedAppUrl : requestUrls(request).issuer;",
    ],
  ]);
  edit("apps/server/src/auth/mcpOAuthHttp.ts", [
    [
      '\nimport { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";\n\nimport * as CloudLink from "../cloud/CloudLink.ts";\nimport { agentApprovalAppUrlConfig } from "../cloud/publicConfig.ts";\nimport * as ServerEnvironment from "../environment/ServerEnvironment.ts";',
      '\nimport * as CloudLink from "../cloud/CloudLink.ts";\nimport { hostedAppUrlConfig } from "../cloud/publicConfig.ts";\nimport * as ServerEnvironment from "../environment/ServerEnvironment.ts";',
    ],
    [
      '      const hostedAppUrl = yield* agentApprovalAppUrlConfig.pipe(\n        Effect.orElseSucceed(() => DEFAULT_HOSTED_APP_URL),\n      );\n      // C9N Connect serves this host, so the owner can approve on the hosted app by signing in there.\n      const hostedApprovalUrl = (issuer: string, search: string) =>\n        readLinkState().pipe(\n          Effect.flatMap((state) =>\n            state.linked && !state.linkRevoked && state.tunnelHostname === new URL(issuer).hostname\n              ? serverEnvironment.getEnvironmentId.pipe(\n                  Effect.map((environmentId) => {\n                    const url = new URL(HOSTED_APPROVAL_PATH, hostedAppUrl);\n                    url.search = search;\n                    url.searchParams.set("environment", environmentId);\n                    return Option.some(url.toString());\n                  }),\n                )\n              : Effect.succeedNone,\n          ),\n          Effect.orElseSucceed(Option.none),\n        );\n',
      '      const hostedAppUrl = yield* hostedAppUrlConfig.pipe(\n        Effect.orElseSucceed(() => Option.none<string>()),\n      );\n      // C9N Connect serves this host, so the owner can approve on the hosted app by signing in there.\n      // Without a hosted app of our own there is no such page, and the owner approves on this one.\n      const hostedApprovalUrl = (issuer: string, search: string) =>\n        Option.isNone(hostedAppUrl)\n          ? Effect.succeedNone\n          : readLinkState().pipe(\n              Effect.flatMap((state) =>\n                state.linked &&\n                !state.linkRevoked &&\n                state.tunnelHostname === new URL(issuer).hostname\n                  ? serverEnvironment.getEnvironmentId.pipe(\n                      Effect.map((environmentId) => {\n                        const url = new URL(HOSTED_APPROVAL_PATH, hostedAppUrl.value);\n                        url.search = search;\n                        url.searchParams.set("environment", environmentId);\n                        return Option.some(url.toString());\n                      }),\n                    )\n                  : Effect.succeedNone,\n              ),\n              Effect.orElseSucceed(Option.none),\n            );\n',
    ],
  ]);
  edit("apps/server/src/cloud/CliTokenManager.ts", [
    [
      "  cloudCliOAuthConfig,\n  hostedAppUrlConfig,\n  type CloudCliOAuthConfig,",
      "  cloudCliOAuthConfig,\n  requiredHostedAppUrlConfig,\n  type CloudCliOAuthConfig,",
    ],
    [
      "    const metadata = yield* cloudCliOAuthConfig;\n    const hostedAppUrl = yield* hostedAppUrlConfig;\n    const { verifier, challenge, state } = yield* makePkceRequest;",
      "    const metadata = yield* cloudCliOAuthConfig;\n    const hostedAppUrl = yield* requiredHostedAppUrlConfig;\n    const { verifier, challenge, state } = yield* makePkceRequest;",
    ],
  ]);
  edit("apps/server/src/cloud/publicConfig.test.ts", [
    [
      'import * as Effect from "effect/Effect";\n\nimport { makeCloudCliOAuthConfig } from "./publicConfig.ts";\n',
      'import * as Effect from "effect/Effect";\nimport * as Option from "effect/Option";\n\nimport { hostedAppUrlConfig, makeCloudCliOAuthConfig } from "./publicConfig.ts";\n',
    ],
    [
      '      scopes: ["openid", "profile", "email", "offline_access"],\n    });\n  }),\n);\n',
      '      scopes: ["openid", "profile", "email", "offline_access"],\n    });\n  }),\n);\n\nit.effect("has no hosted app until T3CODE_HOSTED_APP_URL names one", () =>\n  Effect.gen(function* () {\n    assert.isTrue(Option.isNone(yield* hostedAppUrlConfig.pipe(provideEnv({}))));\n    const configured = yield* hostedAppUrlConfig.pipe(\n      provideEnv({ T3CODE_HOSTED_APP_URL: "https://hosted.example.test/" }),\n    );\n    assert.deepEqual(configured, Option.some("https://hosted.example.test"));\n  }),\n);\n',
    ],
  ]);
  edit("apps/server/src/cloud/publicConfig.ts", [
    [
      'import {\n  connectLoopbackRedirectUri,\n  CONNECT_OAUTH_SCOPES,\n  DEFAULT_HOSTED_APP_URL,\n} from "@t3tools/shared/connectAuth";\nimport { clerkFrontendApiUrlFromPublishableKey } from "@t3tools/shared/relayAuth";',
      'import { connectLoopbackRedirectUri, CONNECT_OAUTH_SCOPES } from "@t3tools/shared/connectAuth";\nimport { clerkFrontendApiUrlFromPublishableKey } from "@t3tools/shared/relayAuth";',
    ],
    [
      'declare const __T3CODE_BUILD_CHANNEL__: "nightly" | "latest" | undefined;\ndeclare const __T3CODE_BUILD_RELAY_CLIENT_OTLP_TRACES_URL__: string | undefined;',
      "declare const __T3CODE_BUILD_RELAY_CLIENT_OTLP_TRACES_URL__: string | undefined;",
    ],
    [
      '\nexport const hostedAppUrlConfig = makePublicValueConfig(\n  "T3CODE_HOSTED_APP_URL",\n  DEFAULT_HOSTED_APP_URL,\n).pipe(Config.mapEffect(validateHostedAppUrl));\n\nconst NIGHTLY_HOSTED_APP_URL = "https://nightly.app.t3.codes";\n\n/**\n * Where agent sign-ins on the C9N Connect address are approved. A nightly build defaults to the\n * nightly hosted app, which ships the same approval page; app.t3.codes serves stable.\n */\nexport const agentApprovalAppUrlConfig = makePublicValueConfig(\n  "T3CODE_HOSTED_APP_URL",\n  typeof __T3CODE_BUILD_CHANNEL__ !== "undefined" && __T3CODE_BUILD_CHANNEL__ === "nightly"\n    ? NIGHTLY_HOSTED_APP_URL\n    : DEFAULT_HOSTED_APP_URL,\n).pipe(Config.mapEffect(validateHostedAppUrl));\n',
      '\n// C9N Work has no hosted app of its own yet, so there is no default: nothing links to or signs in\n// through one until T3CODE_HOSTED_APP_URL names it. Never default this to upstream\'s app.t3.codes.\nexport const requiredHostedAppUrlConfig = makePublicValueConfig("T3CODE_HOSTED_APP_URL", "").pipe(\n  Config.mapEffect(validateHostedAppUrl),\n);\n\n/** The hosted app, or none while T3CODE_HOSTED_APP_URL is unset. */\nexport const hostedAppUrlConfig = Config.option(requiredHostedAppUrlConfig);\n',
    ],
  ]);
  edit("apps/server/src/policy/policyTemplates.ts", [
    [
      '        name: "remote",\n        label: "Remote: phones, other computers, app.t3.codes",\n        defaultChecked: false,',
      '        name: "remote",\n        label: "Remote: phones and other computers",\n        defaultChecked: false,',
    ],
  ]);
  edit("apps/server/src/project/ManagedProjectFolders.ts", [
    [
      '    `# ${name}`,\n    "",\n    "Created in [C9N Work](https://t3.codes).",\n    "",\n  ].join("\\n");',
      '    `# ${name}`,\n    "",\n    "Created in [C9N Work](https://github.com/codepassion-team/c9n-work).",\n    "",\n  ].join("\\n");',
    ],
  ]);
  edit("apps/web/src/components/promptLinks/copyPromptLink.ts", [
    [
      "\n/** A shareable link to a prompt on the hosted app, or null when the prompt cannot fit in one. */\nexport function promptLinkFor(",
      "\n/** A shareable link to a prompt (through the hosted app when this build has one), or null when it cannot fit in one. */\nexport function promptLinkFor(",
    ],
  ]);
  edit("apps/web/src/components/settings/SettingsPanels.tsx", [
    [
      "                if (value === selectedHostedAppChannel) return;\n                window.location.assign(\n                  buildHostedChannelSelectionUrl({ channel: value as HostedAppChannel }),\n                );\n              }}",
      "                if (value === selectedHostedAppChannel) return;\n                const url = buildHostedChannelSelectionUrl({ channel: value as HostedAppChannel });\n                if (url !== null) window.location.assign(url);\n              }}",
    ],
  ]);
  edit("apps/web/src/hostedPairing.test.ts", [
    [
      'import { describe, expect, it } from "vite-plus/test";\n\nimport { hasHostedPairingRequest, readHostedPairingRequest } from "./hostedPairing";\n\ndescribe("hostedPairing", () => {\n',
      'import { afterEach, describe, expect, it, vi } from "vite-plus/test";\n\nimport {\n  buildHostedChannelSelectionUrl,\n  configuredHostedAppUrl,\n  hasHostedPairingRequest,\n  isHostedStaticApp,\n  readHostedPairingRequest,\n} from "./hostedPairing";\n\ndescribe("hostedPairing", () => {\n  afterEach(() => {\n    vi.unstubAllEnvs();\n  });\n\n',
    ],
    [
      "    expect(hasHostedPairingRequest(url)).toBe(true);\n  });\n});\n",
      '    expect(hasHostedPairingRequest(url)).toBe(true);\n  });\n\n  it("has no hosted app, and builds no link to one, until VITE_HOSTED_APP_URL names it", () => {\n    vi.stubEnv("VITE_HOSTED_APP_URL", "");\n\n    expect(configuredHostedAppUrl()).toBeUndefined();\n    expect(isHostedStaticApp(new URL("https://app.t3.codes/pair"))).toBe(false);\n    expect(buildHostedChannelSelectionUrl({ channel: "nightly" })).toBeNull();\n  });\n});\n',
    ],
  ]);
  edit("apps/web/src/hostedPairing.ts", [
    [
      'import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";\n\nimport { getPairingTokenFromUrl } from "@t3tools/shared/remote";',
      'import { getPairingTokenFromUrl } from "@t3tools/shared/remote";',
    ],
    [
      "\nexport function configuredHostedAppUrl(): string {\n  return import.meta.env.VITE_HOSTED_APP_URL?.trim() || DEFAULT_HOSTED_APP_URL;\n}",
      "\n/** This build's hosted app, or undefined: C9N Work has none until VITE_HOSTED_APP_URL names one. */\nexport function configuredHostedAppUrl(): string | undefined {\n  return import.meta.env.VITE_HOSTED_APP_URL?.trim() || undefined;\n}",
    ],
    [
      "\n  const hostedOrigin = originFromUrl(configuredHostedAppUrl());\n  return hostedOrigin !== null && (url ?? new URL(window.location.href)).origin === hostedOrigin;",
      "\n  const hostedAppUrl = configuredHostedAppUrl();\n  const hostedOrigin = hostedAppUrl === undefined ? null : originFromUrl(hostedAppUrl);\n  return hostedOrigin !== null && (url ?? new URL(window.location.href)).origin === hostedOrigin;",
    ],
    [
      '  readonly channel: HostedAppChannel;\n}): string {\n  const url = new URL("/__t3code/channel", configuredHostedAppUrl());\n  url.searchParams.set("channel", input.channel);',
      '  readonly channel: HostedAppChannel;\n}): string | null {\n  const hostedAppUrl = configuredHostedAppUrl();\n  if (hostedAppUrl === undefined) return null;\n  const url = new URL("/__t3code/channel", hostedAppUrl);\n  url.searchParams.set("channel", input.channel);',
    ],
  ]);
  // With no hosted app, chat links read thread routes on the page's and the server's origins only.
  edit("apps/web/src/components/chat/MarkdownThreadLink.tsx", [
    [
      "  window.location.origin,\n  configuredHostedAppUrl(),\n",
      '  window.location.origin,\n  configuredHostedAppUrl() ?? "",\n',
    ],
  ]);
  // A pairing link to share is the environment's own address while there is no hosted app to open.
  edit("packages/client-runtime/src/environmentAccess.ts", [
    [
      '  credential: string,\n  hostedAppUrl: string,\n): string | null {\n  if (new URL(endpointUrl).protocol !== "https:") {',
      '  credential: string,\n  hostedAppUrl: string | undefined,\n): string | null {\n  if (hostedAppUrl === undefined || new URL(endpointUrl).protocol !== "https:") {',
    ],
    [
      "  endpoint: AdvertisedEndpoint,\n  credential: string,\n  hostedAppUrl: string,\n): string {",
      "  endpoint: AdvertisedEndpoint,\n  credential: string,\n  hostedAppUrl: string | undefined,\n): string {",
    ],
    [
      "    readonly credential: string;\n    readonly hostedAppUrl: string;\n  },",
      "    readonly credential: string;\n    /** This build's hosted app, or undefined when it has none. */\n    readonly hostedAppUrl: string | undefined;\n  },",
    ],
  ]);
  edit("packages/client-runtime/src/environmentAccess.test.ts", [
    [
      '  it("offers nothing when the environment is only known by a loopback address", () => {\n',
      '  it("offers the address itself, not a hosted page, while the build has no hosted app", () => {\n    const saved = bearer("https://host.t3.example/");\n    const options = pairingShareOptions({\n      endpoints: connectedPairingEndpoints({\n        entry: { ...saved, enabled: true },\n        directEndpoints: undefined,\n        prepared: { target: relayTarget, httpBaseUrl: "https://host.t3.example/" },\n        connectHttpBaseUrl: "https://host.t3.example/",\n      }),\n      credential: "CODE",\n      hostedAppUrl: undefined,\n    });\n\n    expect(options.map(({ url }) => url)).toEqual(["https://host.t3.example/pair#token=CODE"]);\n  });\n\n  it("offers nothing when the environment is only known by a loopback address", () => {\n',
    ],
  ]);
  for (const file of [
    "apps/mobile/src/features/settings/access/useEnvironmentAccess.ts",
    "apps/mobile-nitro/src/features/settings/environmentAccess.ts",
  ]) {
    edit(file, [
      [
        'import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";\nimport * as Option from "effect/Option";\n',
        'import * as Option from "effect/Option";\n',
      ],
      ["      hostedAppUrl: DEFAULT_HOSTED_APP_URL,\n", "      hostedAppUrl: undefined,\n"],
    ]);
  }
  // Copying a thread gives the app's own link while no hosted app is configured.
  edit("apps/web/src/hooks/useCopyToClipboard.test.ts", [
    ['      value: "https://app.t3.codes/threads/env-', '      value: "t3-thread://v2/env-'],
  ]);
  edit("packages/client-runtime/src/threadReference.test.ts", [
    [
      '    });\n    // The plain text opens the thread anywhere and pastes back as the copied record\'s chip.\n    expect(target!.value).toBe("https://app.t3.codes/threads/env-1/thread-1");\n    expect(threadLinkContextReferences(target!.value, pasted!.records, () => undefined)).toEqual({',
      "    });\n    // The plain text is the app's own link, never upstream's hosted one, and pastes back as the chip.\n    expect(target!.value).toBe(\"t3-thread://v2/env-1/thread-1\");\n    expect(threadLinkContextReferences(target!.value, pasted!.records, () => undefined)).toEqual({",
    ],
    [
      "      text: `[Fix the login flow](t3-context://v1/thread/${pasted!.records[0]!.contextId})`,\n      records: pasted!.records,\n    });\n  });\n});\n",
      '      text: `[Fix the login flow](t3-context://v1/thread/${pasted!.records[0]!.contextId})`,\n      records: pasted!.records,\n    });\n  });\n\n  it("links through the hosted app only when the build has one", () => {\n    const target = resolveThreadReferenceCopyTarget({\n      ...thread,\n      linkedPullRequestUrl: null,\n      hostedAppUrl: "https://hosted.example.test",\n    });\n\n    expect(target!.value).toBe("https://hosted.example.test/threads/env-1/thread-1");\n  });\n});\n',
    ],
  ]);
  edit("packages/client-runtime/src/threadReference.ts", [
    [
      'import { threadContextRecord } from "@t3tools/shared/composerContextReferences";\nimport { hostedThreadLink } from "@t3tools/shared/threadLinks";\n',
      'import { threadContextRecord } from "@t3tools/shared/composerContextReferences";\nimport { copyableThreadLink } from "@t3tools/shared/threadLinks";\n',
    ],
    [
      "/**\n * A link that opens the thread from anywhere, through `hostedAppUrl`, this build's hosted app. It\n * pastes back as a chip into any composer whose agent reads that thread's machine.\n */",
      "/**\n * A link to the thread, through `hostedAppUrl` (this build's hosted app) when it has one, else the\n * app's own link. It pastes back as a chip into any composer whose agent reads that thread's machine.\n */",
    ],
    [
      '    kind: "thread",\n    value: hostedThreadLink(threadRef, hostedAppUrl),\n    description: record.title,',
      '    kind: "thread",\n    value: copyableThreadLink(threadRef, hostedAppUrl),\n    description: record.title,',
    ],
    [
      "    readonly linkedPullRequestUrl?: string | null;\n    readonly hostedAppUrl?: string;\n  },",
      "    readonly linkedPullRequestUrl?: string | null;\n    readonly hostedAppUrl?: string | undefined;\n  },",
    ],
  ]);
  edit("packages/shared/src/connectAuth.ts", [
    [
      '\nexport const DEFAULT_HOSTED_APP_URL = "https://app.t3.codes";\n',
      '\n// Links pasted from upstream\'s hosted app still read as thread and prompt links. C9N Work never\n// contacts this host or writes links to it; a hosted app needs a host of our own (T3CODE_HOSTED_APP_URL).\nexport const UPSTREAM_HOSTED_APP_URL = "https://app.t3.codes";\n',
    ],
  ]);
  edit("packages/shared/src/promptLinks.test.ts", [
    [
      '      provider: "claudeAgent",\n      model: "opus",\n    });\n    const path = promptLinkAppPath(link);',
      '      provider: "claudeAgent",\n      model: "opus",\n      origin: "https://app.t3.codes",\n    });\n    const path = promptLinkAppPath(link);',
    ],
    [
      '\n  it("opens a copied thread link in the app at that thread", () => {\n    const link = hostedThreadLink({\n      environmentId: EnvironmentId.make("env-1"),\n      threadId: ThreadId.make("mcp:1"),\n    });\n    const path = promptLinkAppPath(link);',
      '\n  it("builds the app\'s own link until a hosted app is configured", () => {\n    expect(buildNewThreadLink({ prompt: "Fix it" })).toBe("c9n://new?prompt=Fix+it");\n  });\n\n  it("opens a copied thread link in the app at that thread", () => {\n    const link = hostedThreadLink(\n      { environmentId: EnvironmentId.make("env-1"), threadId: ThreadId.make("mcp:1") },\n      "https://app.t3.codes",\n    );\n    const path = promptLinkAppPath(link);',
    ],
  ]);
  edit("packages/shared/src/promptLinks.ts", [
    [
      'import { DEFAULT_HOSTED_APP_URL } from "./connectAuth.ts";\nimport { trimMessageText } from "./model.ts";',
      'import { UPSTREAM_HOSTED_APP_URL } from "./connectAuth.ts";\nimport { trimMessageText } from "./model.ts";',
    ],
    [
      '  readonly model?: string | null;\n  readonly origin?: string;\n}): string {\n  const url = new URL("/new", input.origin ?? DEFAULT_HOSTED_APP_URL);\n  url.searchParams.set("prompt", input.prompt);',
      '  readonly model?: string | null;\n  /** The hosted app\'s origin. Without one the link is the app\'s own `c9n://new` link. */\n  readonly origin?: string | undefined;\n}): string {\n  const url = new URL("/new", input.origin ?? "https://app.invalid");\n  url.searchParams.set("prompt", input.prompt);',
    ],
    [
      '  if (input.provider && input.model) url.searchParams.set("model", input.model);\n  return url.toString();\n}',
      '  if (input.provider && input.model) url.searchParams.set("model", input.model);\n  return input.origin ? url.toString() : promptLinkDeepLink(`/new${url.search}`);\n}',
    ],
    [
      "  value: string,\n  hostedAppUrl: string = DEFAULT_HOSTED_APP_URL,\n): string | null {",
      "  value: string,\n  hostedAppUrl: string = UPSTREAM_HOSTED_APP_URL,\n): string | null {",
    ],
  ]);
  edit("packages/shared/src/threadLinks.test.ts", [
    [
      "  formatThreadLink,\n  guessThreadLinkRef,\n  hostedThreadLink,\n  parseThreadLinkHref,",
      "  formatThreadLink,\n  guessThreadLinkRef,\n  copyableThreadLink,\n  formatHostedThreadLink,\n  hostedThreadLink,\n  parseThreadLinkHref,",
    ],
    [
      '  it("escapes every id character a sentence or path could claim, and reads it back", () => {\n    const thread = ref("env.1", "thread:delegated/mcp%3A1.");\n    const link = hostedThreadLink(thread);\n    expect(link).toBe("https://app.t3.codes/threads/env%2E1/thread%3Adelegated%2Fmcp%253A1%2E");',
      '  it("copies the app\'s own link, never upstream\'s hosted one, until a hosted app is configured", () => {\n    const thread = ref("env-1", "thread-1");\n    expect(copyableThreadLink(thread)).toBe("t3-thread://v2/env-1/thread-1");\n    expect(formatHostedThreadLink(thread, "Fix")).toBe("[Fix](t3-thread://v2/env-1/thread-1)");\n    expect(copyableThreadLink(thread, "https://hosted.example.test")).toBe(\n      "https://hosted.example.test/threads/env-1/thread-1",\n    );\n    // The bare link reads back as the same thread, and a sentence\'s full stop stays outside it.\n    expect(relabelThreadLinks("See t3-thread://v2/local/t1.", local, () => "New")).toBe(\n      "See [New](t3-thread://v2/local/t1).",\n    );\n  });\n\n  it("escapes every id character a sentence or path could claim, and reads it back", () => {\n    const thread = ref("env.1", "thread:delegated/mcp%3A1.");\n    const link = hostedThreadLink(thread, "https://app.t3.codes");\n    expect(link).toBe("https://app.t3.codes/threads/env%2E1/thread%3Adelegated%2Fmcp%253A1%2E");',
    ],
    [
      '    const literal = ref("local", "task%3A1");\n    const literalUrl = hostedThreadLink(literal);\n    expect(literalUrl).toBe("https://app.t3.codes/threads/local/task%253A1");',
      '    const literal = ref("local", "task%3A1");\n    const literalUrl = hostedThreadLink(literal, "https://app.t3.codes");\n    expect(literalUrl).toBe("https://app.t3.codes/threads/local/task%253A1");',
    ],
  ]);
  edit("packages/shared/src/threadLinks.ts", [
    [
      '\nimport { DEFAULT_HOSTED_APP_URL } from "./connectAuth.ts";\nimport { UNFINISHED_DRIVE_PATH } from "./markdownLinks.ts";',
      '\nimport { UPSTREAM_HOSTED_APP_URL } from "./connectAuth.ts";\nimport { UNFINISHED_DRIVE_PATH } from "./markdownLinks.ts";',
    ],
    [
      'const V2_PREFIX = `${THREAD_LINK_PROTOCOL}://v2/`;\nconst HOSTED_PREFIX = `${DEFAULT_HOSTED_APP_URL}/threads/`;\nconst HOSTED_SEGMENT = "[A-Za-z0-9_%-]+(?:\\\\.+[A-Za-z0-9_%-]+)*";',
      'const V2_PREFIX = `${THREAD_LINK_PROTOCOL}://v2/`;\nconst HOSTED_PREFIX = `${UPSTREAM_HOSTED_APP_URL}/threads/`;\nconst HOSTED_SEGMENT = "[A-Za-z0-9_%-]+(?:\\\\.+[A-Za-z0-9_%-]+)*";',
    ],
    [
      "/** Opens the thread from anywhere: the hosted app offers the desktop app, the mobile app, or itself. */\nexport function hostedThreadLink(ref: ScopedThreadRef, origin = DEFAULT_HOSTED_APP_URL): string {\n  const path = `/threads/${hostedSegment(ref.environmentId)}/${hostedSegment(ref.threadId)}`;",
      "/** Opens the thread from anywhere: the hosted app offers the desktop app, the mobile app, or itself. */\nexport function hostedThreadLink(ref: ScopedThreadRef, origin: string): string {\n  const path = `/threads/${hostedSegment(ref.environmentId)}/${hostedSegment(ref.threadId)}`;",
    ],
    [
      "// A Markdown destination cannot hold these verbatim. v2 ids are written unescaped, so those links\n// become hosted links, which escape; v1 ids may be escaped because their readers also try decoding.\nconst UNSAFE_HREF = /[\\s<>\\\\\\p{Cc}]/u;",
      "// A Markdown destination cannot hold these verbatim. v2 ids are written unescaped, so those links\n// become hosted links, which escape (an encoding the app reads back, never a page it opens); v1\n// ids may be escaped because their readers also try decoding.\nconst UNSAFE_HREF = /[\\s<>\\\\\\p{Cc}]/u;",
    ],
    [
      '  return environmentId.includes("/") || UNSAFE_HREF.test(environmentId + threadId)\n    ? hostedThreadLink({ environmentId, threadId })\n    : `${V2_PREFIX}${environmentId}/${threadId}`;',
      '  return environmentId.includes("/") || UNSAFE_HREF.test(environmentId + threadId)\n    ? hostedThreadLink({ environmentId, threadId }, UPSTREAM_HOSTED_APP_URL)\n    : `${V2_PREFIX}${environmentId}/${threadId}`;',
    ],
    [
      "\n/** What a person copies out of C9N Work: a Markdown link that opens the thread anywhere. */\nexport function formatHostedThreadLink(",
      "\n/** The link to copy out of C9N Work: through the hosted app when `origin` names one, else the app's own link. */\nexport function copyableThreadLink(ref: ScopedThreadRef, origin?: string): string {\n  return origin ? hostedThreadLink(ref, origin) : threadLinkHref(ref);\n}\n\n/** What a person copies out of C9N Work: a Markdown link to the thread. */\nexport function formatHostedThreadLink(",
    ],
    [
      "  origin?: string,\n): string {\n  const href = hostedThreadLink(ref, origin);\n  const cleaned = linkLabel(label);",
      "  origin?: string,\n): string {\n  if (!origin) return formatThreadLink(ref, label);\n  const href = hostedThreadLink(ref, origin);\n  const cleaned = linkLabel(label);",
    ],
    [
      "const THREAD_HREF = String.raw`t3-thread:\\/\\/v[12]\\/`;\n// Unescaped brackets end a label",
      "const THREAD_HREF = String.raw`t3-thread:\\/\\/v[12]\\/`;\n// A bare v2 link right after `](` is a destination the Markdown parser rejected, so it stays literal.\nconst BARE_V2_LINK = String.raw`(?<!\\]\\()t3-thread:\\/\\/v2\\/${HOSTED_SEGMENT}\\/${HOSTED_SEGMENT}`;\n// Unescaped brackets end a label",
    ],
    [
      "  // After a URL character the hosted link is part of a longer URL, such as a redirect target. Before\n  // one, even past trailing punctuation or an entity GFM drops, the URL runs on past the thread ID.\n  String.raw`(?<![A-Za-z0-9%/?#=&@+-])(?<bare>${HOSTED_LINK})(?!(?:[${TRAILING_PUNCTUATION}]|&[A-Za-z]+;)*(?:[\\w%/#+=@$-]|&(?![A-Za-z]+;)))`,",
      "  // After a URL character the hosted link is part of a longer URL, such as a redirect target. Before\n  // one, even past trailing punctuation or an entity GFM drops, the URL runs on past the thread ID.\n  // A bare v2 link is what C9N Work copies when no hosted app is set, so it reads back the same way.\n  String.raw`(?<![A-Za-z0-9%/?#=&@+-])(?<bare>${HOSTED_LINK}|${BARE_V2_LINK})(?!(?:[${TRAILING_PUNCTUATION}]|&[A-Za-z]+;)*(?:[\\w%/#+=@$-]|&(?![A-Za-z]+;)))`,",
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
function catalogsAt(ref) {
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
  if (ref) {
    const upstream = catalogsAt(ref);
    report.push(...remapFrom(upstream, true).map((line) => `${ref}: ${line}`));
    report.push(...restoreForkTranslations(upstream, catalogsAt("origin/main")));
  }
  NodeFS.rmSync(SIDECAR);
  console.log(report.join("\n"));
}

// A merge takes upstream's catalogs whole, without the texts only this fork has, such as the
// team links. Their keys stay the same, so copy their translations back from the fork's main.
function restoreForkTranslations(upstream, fork) {
  const report = [];
  for (const dir of CATALOG_DIRS) {
    const english = readJson(`${dir}/en.json`);
    const forkKeys = Object.keys(english).filter((key) => !(key in upstream[dir].english));
    for (const [file, forkLocale] of Object.entries(fork[dir].locales)) {
      const locale = readJson(`${dir}/${file}`);
      const lost = forkKeys.filter(
        (key) =>
          key in forkLocale &&
          JSON.stringify(locale[key]) === JSON.stringify(english[key]) &&
          JSON.stringify(forkLocale[key]) !== JSON.stringify(english[key]),
      );
      for (const key of lost) locale[key] = forkLocale[key];
      if (lost.length > 0) write(`${dir}/${file}`, `${JSON.stringify(locale, null, 2)}\n`);
      report.push(`origin/main: ${dir}/${file}: restored ${lost.length}`);
    }
  }
  return report;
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
  // A link pattern that still reads t3code:// ignores the links our own apps open.
  const schemePatterns = [];
  for (const file of trackedFiles()) {
    const text = readText(file);
    if (text === undefined) continue;
    if (rebrandFile(file, text) !== text) leftovers.push(file);
    if (file.startsWith("scripts/rebrand/")) continue;
    if (/t3code\((?:\?:)?-(?:dev|preview|\[a-z\])/.test(text)) schemePatterns.push(file);
  }
  if (leftovers.length > 0) {
    console.error(`T3 branding left in ${leftovers.length} files:\n${leftovers.join("\n")}`);
    process.exit(1);
  }
  if (schemePatterns.length > 0) {
    console.error(
      `t3code:// link patterns need a SCHEME_EDITS entry:\n${schemePatterns.join("\n")}`,
    );
    process.exit(1);
  }
  if (/T3 Code/.test(readText(WRAPPED_BUNDLE) ?? "")) {
    console.error(`${WRAPPED_BUNDLE} is upstream's; run node scripts/generate-mobile-wrapped.ts`);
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
  // The release workflow must not fall back to upstream's hosted app domains.
  const workflowDefaults = (readText(".github/workflows/release.yml") ?? "")
    .split("\n")
    .filter((line) => /t3\.codes/.test(line) && !line.trimStart().startsWith("#"));
  if (workflowDefaults.length > 0) {
    console.error(`release.yml defaults to upstream's hosts:\n${workflowDefaults.join("\n")}`);
    process.exit(1);
  }
  console.log("no rebrandable T3 branding left");
}

// Strings untranslated now but translated at `ref` (other than product names). Texts that `owner`
// has too are left out: whether to translate those is its choice. Exits 1 on loss.
function i18nAudit(ref, owner) {
  const lost = [];
  for (const dir of CATALOG_DIRS) {
    const atRef = (file, at = ref) =>
      JSON.parse(
        NodeChildProcess.execFileSync("git", ["show", `${at}:${dir}/${file}`], {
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
    const rebranded = (english) =>
      Object.values(english).map((text) => rebrandText(JSON.stringify(text)));
    const englishBefore = atRef("en.json");
    const englishNow = readJson(`${dir}/en.json`);
    const known = new Set(rebranded(englishBefore));
    if (owner) for (const text of rebranded(atRef("en.json", owner))) known.delete(text);
    for (const file of NodeFS.readdirSync(NodePath.join(ROOT, dir))) {
      if (file === "en.json" || !file.endsWith(".json")) continue;
      const before = untranslated(englishBefore, atRef(file));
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

// C9N Work numbers its releases on its own line, 1.0.0 and up; upstream stays on 0.x, so a borrowed
// T3 Code version is caught here. Installed apps only see a strictly newer version.
function releaseVersion(version) {
  const match = /^(\d+)\.\d+\.\d+(?:-beta\.\d+)?$/.exec(version ?? "");
  const problem = !match
    ? `"${version ?? ""}" is not a release version, e.g. 1.0.0-beta.6 or 1.0.0`
    : Number(match[1]) < 1
      ? `${version} looks like a T3 Code version; C9N Work releases start at 1.0.0`
      : undefined;
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  const upstream = readJson("apps/desktop/package.json").version;
  console.error(`C9N Work ${version}, based on T3 Code ${upstream}`);
  console.log(version);
}

const command = process.argv[2];
if (command === "mac-icons") await macIcons();
else if (command === "apply") apply();
else if (command === "i18n-remap") remapI18n(process.argv[3]);
else if (command === "check") check();
else if (command === "context-budget") contextBudget();
else if (command === "i18n-audit") i18nAudit(process.argv[3] ?? "upstream/main", process.argv[4]);
else if (command === "merge-latest-mac") mergeLatestMac(process.argv[3], process.argv[4]);
else if (command === "release-version") releaseVersion(process.argv[3]);
else {
  console.error(
    "usage: c9n-work.mjs apply | i18n-remap | check | i18n-audit [ref] [owner] | release-version <version>",
  );
  process.exit(2);
}
