import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageLimits } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import { TEAM_LINKS } from "./teamLinks";
import { collectUsageRings, usageRingText, usageRingTone } from "./teamLinksRail.logic";

const checkedAt = "2026-09-03T11:00:00.000Z";

function window(id: string, usedPercent: number) {
  const weekly = id === "weekly";
  return {
    id,
    kind: weekly ? "weekly" : "session",
    label: weekly ? "Weekly" : "Session",
    usedPercent,
    windowDurationMins: weekly ? 7 * 24 * 60 : 5 * 60,
    resetsAt: "2026-09-03T14:00:00.000Z",
  } as const;
}

function provider(
  driver: string,
  usageLimits: ServerProviderUsageLimits | undefined,
  overrides: Partial<ServerProvider> = {},
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(driver),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    ...(usageLimits ? { usageLimits } : {}),
    ...overrides,
  };
}

function presentations(providers: readonly ServerProvider[]) {
  return new Map([
    [
      EnvironmentId.make("env-a"),
      { entry: { target: { label: "Laptop" } }, serverConfig: { providers } },
    ],
  ]);
}

describe("TEAM_LINKS", () => {
  it("lists the team's four links once each, all over https", () => {
    expect(TEAM_LINKS.map((link) => [link.label, link.url])).toEqual([
      ["GitHub Organization", "https://github.com/codepassion-team"],
      [
        "Google Drive (Shared Workspace)",
        "https://drive.google.com/drive/u/0/folders/0ABQ1nVh5_QTUUk9PVA",
      ],
      ["Wiki", "https://wiki.c9n.co"],
      [
        "Jira Board",
        "https://codepassion.atlassian.net/jira/software/c/projects/WE/boards/75/backlog",
      ],
    ]);
    expect(new Set(TEAM_LINKS.map((link) => link.id)).size).toBe(TEAM_LINKS.length);
    for (const link of TEAM_LINKS) expect(new URL(link.url).protocol).toBe("https:");
  });
});

describe("usageRingTone", () => {
  it.each([
    [0, "normal"],
    [74, "normal"],
    [75, "warning"],
    [89, "warning"],
    [90, "critical"],
    [100, "critical"],
  ] as const)("%d%% used is %s", (used, tone) => {
    expect(usageRingTone(used)).toBe(tone);
  });
});

describe("collectUsageRings", () => {
  it("puts the weekly window on the outer ring and the session on the inner, each toned by its own use", () => {
    const [ring] = collectUsageRings(
      presentations([
        provider("claudeAgent", {
          checkedAt,
          windows: [window("session", 12), window("weekly", 89)],
        }),
      ]),
    );
    expect(ring?.rings.map((arc) => [arc.label, arc.usedPercent, arc.tone])).toEqual([
      ["Weekly", 89, "warning"],
      ["Session", 12, "normal"],
    ]);
  });

  it("picks outer and inner by duration, not by the order the provider reports them", () => {
    const [ring] = collectUsageRings(
      presentations([
        provider("codex", { checkedAt, windows: [window("weekly", 23), window("session", 95)] }),
      ]),
    );
    expect(ring?.rings.map((arc) => [arc.label, arc.tone])).toEqual([
      ["Weekly", "normal"],
      ["Session", "critical"],
    ]);
  });

  it("draws one ring for a provider with one window, clamped to 0..100", () => {
    const [ring] = collectUsageRings(
      presentations([provider("claudeAgent", { checkedAt, windows: [window("session", 120)] })]),
    );
    expect(ring?.rings.map((arc) => [arc.usedPercent, arc.leftPercent, arc.tone])).toEqual([
      [100, 0, "critical"],
    ]);
  });

  it.each([
    ["no usage data", undefined, {}],
    ["no windows", { checkedAt, windows: [] }, {}],
    ["usage reads not allowed", { checkedAt, windows: [], needsUsageAccess: true as const }, {}],
    [
      "unavailable limits",
      { checkedAt, windows: [], unavailable: { reason: "probeFailed" as const } },
      {},
    ],
    ["a disabled provider", { checkedAt, windows: [window("session", 50)] }, { enabled: false }],
  ])("draws no ring for %s", (_, usageLimits, overrides) => {
    expect(collectUsageRings(presentations([provider("codex", usageLimits, overrides)]))).toEqual(
      [],
    );
  });
});

describe("usageRingText", () => {
  it("states used and left together, and the aria label matches the rings", () => {
    const [ring] = collectUsageRings(
      presentations([
        provider("claudeAgent", {
          checkedAt,
          windows: [window("session", 12), window("weekly", 23)],
        }),
      ]),
    );
    expect(usageRingText(ring!, "Claude")).toEqual({
      lines: ["Session: 12% used (88% left)", "Weekly: 23% used (77% left)"],
      ariaLabel: "Claude: session 12% used, weekly 23% used",
    });
  });
});
