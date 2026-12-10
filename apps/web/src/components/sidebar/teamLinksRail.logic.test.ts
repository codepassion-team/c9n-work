import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageLimits,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { TEAM_LINKS } from "./teamLinks";
import { collectUsageRings, usageRingTone } from "./teamLinksRail.logic";

const checkedAt = "2026-09-03T11:00:00.000Z";

function window(id: string, usedPercent: number) {
  return {
    id,
    kind: id === "weekly" ? "weekly" : "session",
    label: id,
    usedPercent,
    windowDurationMins: 300,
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
  it("draws one ring per provider, filled by its most used window", () => {
    const rings = collectUsageRings(
      presentations([
        provider("codex", { checkedAt, windows: [window("session", 30), window("weekly", 82)] }),
        provider("claudeAgent", { checkedAt, windows: [window("five_hour", 120)] }),
      ]),
    );
    expect(
      rings.map((ring) => [ring.driver, ring.usedPercent, ring.tone, ring.windows.length]),
    ).toEqual([
      ["codex", 82, "warning", 2],
      ["claudeAgent", 100, "critical", 1],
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
