import {
  AuthDiagnosticsReadScope,
  AuthOrchestrationReadScope,
  AuthProvidersManageScope,
  sessionGrantsScope,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { RelayClientEnvironmentRecord } from "@t3tools/contracts/relay";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { UsageDay, type UsageSummary } from "@t3tools/contracts/usage";
import { WRAPPED_UNTIL } from "@t3tools/shared/wrappedEveryone";
import {
  type WrappedMachineSource,
  wrappedMachines,
  wrappedSpendSince,
} from "@t3tools/shared/wrappedMachines";
import {
  buildWrappedReport,
  WRAPPED_MIN_PROMPTS,
  type WrappedReport,
} from "@t3tools/shared/wrappedReport";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";

import type { EnvironmentPresentation } from "../connection/presentation.ts";
import { type createServerEnvironmentAtoms, isUnknownRequestTag } from "./server.ts";
import type { createEnvironmentSessionAtoms } from "./session.ts";
import { type UsageAccessPrompt, unansweredUsageAccessRequests } from "./usageAccess.ts";

export interface WrappedAtomOptions {
  readonly presentationsAtom: Atom.Atom<ReadonlyMap<EnvironmentId, EnvironmentPresentation>>;
  readonly sessionStateAtom: ReturnType<typeof createEnvironmentSessionAtoms>["sessionStateAtom"];
  readonly server: Pick<
    ReturnType<typeof createServerEnvironmentAtoms>,
    "configValueAtom" | "usageSummary" | "wrappedHistory"
  >;
}

type SessionState = Atom.Type<ReturnType<WrappedAtomOptions["sessionStateAtom"]>>;

const canReadWrapped = (session: Extract<SessionState, { readonly _tag: "Success" }>) =>
  sessionGrantsScope(session.value, AuthDiagnosticsReadScope) &&
  sessionGrantsScope(session.value, AuthOrchestrationReadScope);

/**
 * What a machine can add to Wrapped. `outdated` runs a C9N Work from before Wrapped, and `denied`
 * is connected without permission to read its history.
 */
export type WrappedMachineStatus =
  | "ready"
  | "loading"
  | "offline"
  | "outdated"
  | "denied"
  | "failed";

export interface EnvironmentWrappedStatus {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly status: WrappedMachineStatus;
}

/** The phones' start page. It is a slide, so it has one look in light and dark mode. */
export const WRAPPED_START = {
  bg: "#D5C4FF",
  water: "#C6B1FA",
  ink: "#1C1036",
  dim: "rgba(28,16,54,0.68)",
  accent: "#3B1A9E",
} as const;

export const T3_WORDMARK_PATH =
  "M560.27,320.73c0,0.67,0,1.33-0.01,2c-0.99,122.21-93.09,222.72-211.74,236.98c-0.35,0.05-0.72,0.1-1.1,0.14c-0.1,0.01-0.2,0.03-0.32,0.04c-0.8,0.08-1.61,0.11-2.43,0.11c-0.3,0-0.61,0-0.9-0.03c-10.43-0.35-19.25-7.01-22.79-16.28c-1.08-2.82-1.52-5.85-1.52-8.87v-0.35c0-3.02,0.44-6.05,1.52-8.87c3.54-9.26,12.36-16.02,22.79-16.38l0,0c93.51-11.92,165.81-91.78,165.81-188.5c0-104.96-85.12-190.05-190.12-190.05c-1.5,0-2.99,0.01-4.47,0.05c-1.1,0.03-2.19,0.06-3.28,0.11c-1.1,0.04-2.19,0.09-3.28,0.16c-90.8,5.46-165.01,77.62-177.69,166.14v0.03c-0.95,13.08-11.88,23.39-25.2,23.39c-13.95,0-25.26-11.31-25.26-25.26c0-0.58,0.03-1.15,0.06-1.72l0.04-0.29c0.09-0.76,0.18-1.52,0.27-2.28C95.15,171.95,196.43,80,319.45,80C452.44,80,560.27,187.78,560.27,320.73zM459.67,320.45c0,62.95-41.89,116.1-99.36,133.31c-1.24,0.38-2.47,0.75-3.73,1.09c-0.63,0.18-1.28,0.35-1.93,0.52c-0.29,0.08-0.58,0.15-0.88,0.22c-2.78,1.05-5.8,1.62-8.94,1.62c-14.01,0-25.37-11.33-25.37-25.31c0-1.46,0.13-2.89,0.37-4.26c0.01-0.08,0.03-0.16,0.04-0.24c0.01-0.09,0.03-0.18,0.04-0.25c0.03-0.11,0.05-0.23,0.08-0.34c0.06-0.34,0.14-0.7,0.24-1.04c0.06-0.24,0.13-0.49,0.19-0.73c0.2-0.71,0.43-1.42,0.7-2.1c0.1-0.24,0.2-0.48,0.3-0.72c2.93-7.1,9.02-12.57,16.52-14.67c0.04-0.01,0.08-0.03,0.11-0.04c0.56-0.23,1.13-0.44,1.71-0.63c0.04-0.03,0.09-0.04,0.13-0.04c0.57-0.2,1.14-0.38,1.73-0.54c0.16-0.06,0.33-0.11,0.49-0.15c0.55-0.15,1.09-0.3,1.64-0.43c0.03-0.01,0.05-0.03,0.08-0.03c0.23-0.05,0.47-0.11,0.7-0.16c0.16-0.05,0.32-0.1,0.48-0.15c0.08-0.01,0.14-0.03,0.2-0.05c1.47-0.44,2.92-0.92,4.35-1.44c0.56-0.2,1.1-0.4,1.65-0.62c0.55-0.2,1.09-0.42,1.64-0.65c0.55-0.22,1.08-0.43,1.61-0.67c1.08-0.47,2.14-0.95,3.2-1.46c0.52-0.24,1.04-0.49,1.56-0.76c0.85-0.43,1.69-0.87,2.51-1.32c0.33-0.18,0.65-0.35,0.98-0.54c1.07-0.59,2.12-1.21,3.15-1.85c0.42-0.25,0.85-0.52,1.27-0.8c0.96-0.61,1.92-1.24,2.85-1.91c0.47-0.32,0.94-0.66,1.4-0.99c0.93-0.66,1.84-1.35,2.73-2.06c0.46-0.34,0.9-0.71,1.34-1.08c0.44-0.35,0.88-0.71,1.31-1.09c0.44-0.37,0.86-0.75,1.29-1.11c0.43-0.37,0.85-0.76,1.27-1.15c0.42-0.38,0.84-0.77,1.26-1.16c0.42-0.39,0.82-0.78,1.22-1.19c2.83-2.81,5.48-5.81,7.92-8.97c11.28-14.65,18.09-32.97,18.38-52.85c0.01-0.47,0.01-0.94,0.01-1.42c0-49.06-39.61-88.84-88.46-88.84c-16.83,0-32.56,4.72-45.96,12.91c-26.21,16.05-41.72,45.09-41.72,75.92v183.14c0,2.05-0.18,4.11-0.7,6.1c-1.28,4.85-4.05,9.14-7.75,12.43c-3.23,2.87-7.21,4.97-11.51,6c-0.42,0.1-0.84,0.19-1.27,0.28c-1.57,0.32-3.2,0.47-4.83,0.47c-2.08,0-4.1-0.25-6.03-0.72c-0.29-0.06-0.57-0.14-0.85-0.22c-0.04-0.03-0.08-0.03-0.11-0.04c-0.08-0.03-0.15-0.04-0.23-0.06c-0.8-0.23-1.59-0.52-2.35-0.84c-1.03-0.42-2.02-0.86-2.96-1.39c-0.04-0.01-0.08-0.04-0.11-0.06c-0.86-0.48-1.7-1.01-2.5-1.58c-5.85-4.23-9.9-10.81-10.52-18.31v-0.05l0.41-180.78l0.01-2.94c-0.03-0.47-0.03-0.94-0.03-1.42c0-4.99,0.25-9.91,0.76-14.76c0.18-1.62,0.37-3.23,0.6-4.82c0.06-0.47,0.13-0.94,0.2-1.4c5.26-35.11,23.55-65.93,49.75-87.35c23.93-19.56,54.44-31.28,87.69-31.28c29.76,0,57.34,9.39,79.95,25.4C435.89,231.13,459.67,273.02,459.67,320.45zM358.56,317.37c1.84,23.39-17.53,42.77-40.92,40.92c-18.4-1.45-33.31-16.36-34.76-34.76c-1.84-23.39,17.53-42.77,40.92-40.92C342.19,284.05,357.1,298.96,358.56,317.37z";

const STATUS_ORDER = ["ready", "loading", "outdated", "denied", "failed", "offline"] as const;

const byShortLabel = (a: { readonly label: string }, b: { readonly label: string }) =>
  a.label.trim().length - b.label.trim().length || a.label.localeCompare(b.label);

/** One row per machine name. A machine saved twice shows its better connection. */
export function deduplicateWrappedEnvironments<
  T extends Pick<EnvironmentWrappedStatus, "label" | "status">,
>(environments: readonly T[]): readonly T[] {
  const byLabel = new Map<string, T>();
  for (const env of environments) {
    const key = env.label.trim().toLowerCase();
    const existing = byLabel.get(key);
    if (!existing || STATUS_ORDER.indexOf(env.status) < STATUS_ORDER.indexOf(existing.status)) {
      byLabel.set(key, env);
    }
  }
  return Array.from(byLabel.values()).sort(byShortLabel);
}

/** The account's C9N Connect machines this device can still add: one per name, none already reachable. */
export function connectableWrappedEnvironments(
  saved: readonly EnvironmentWrappedStatus[],
  discovered: Iterable<{ readonly environment: RelayClientEnvironmentRecord }>,
): readonly RelayClientEnvironmentRecord[] {
  const savedIds = new Set(saved.map((env) => env.environmentId));
  const labels = new Set(
    saved.flatMap((env) => (env.status === "offline" ? [] : [env.label.trim().toLowerCase()])),
  );
  const connectable: RelayClientEnvironmentRecord[] = [];
  for (const { environment } of discovered) {
    const label = environment.label.trim().toLowerCase();
    if (savedIds.has(environment.environmentId) || labels.has(label)) continue;
    labels.add(label);
    connectable.push(environment);
  }
  return connectable.sort(byShortLabel);
}

/** Model names come from other machines, so no JSON may close its script or open another. */
const inlineJson = (json: string) => json.replaceAll("<", "\\u003c");

const inlineScript = (js: string) => js.replace(/<(\/script|!--)/gi, "<\\$1");

/** The generated Wrapped page as one HTML document, for a mobile app's web view. */
export function wrappedWebDocument(input: {
  readonly bundle: {
    readonly js: string;
    readonly css: string;
    readonly translations: Readonly<Record<string, string>>;
  };
  readonly report: WrappedReport;
  readonly appearance: "light" | "dark";
  readonly locale: string;
  readonly background: string;
  readonly insets?: { readonly top: number; readonly bottom: number };
  /** The app can put the card in the photo library, where its web view cannot copy an image. */
  readonly savesImages?: boolean;
}): string {
  const globals = {
    __WRAPPED_REPORT__: input.report,
    __WRAPPED_INSETS__: input.insets ?? { top: 0, bottom: 0 },
    __WRAPPED_APPEARANCE__: input.appearance,
    __WRAPPED_LOCALE__: input.locale,
    __WRAPPED_SAVES__: input.savesImages === true,
  };
  const translations = input.bundle.translations[input.locale] ?? "{}";
  // oxlint-disable-next-line t3code/no-untranslated-copy -- page markup, not copy
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover" />
  <style>
    html,body,#root{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:${input.background};-webkit-user-select:none;user-select:none}
  </style>
  <style>${input.bundle.css}</style>
</head>
<body>
  <div id="root"></div>
  <script>
    Object.assign(window,${inlineJson(JSON.stringify(globals))},{__WRAPPED_TRANSLATIONS__:${inlineJson(translations)}});
  </script>
  <script>${inlineScript(input.bundle.js)}</script>
</body>
</html>`;
}

export interface WrappedView {
  readonly environments: readonly EnvironmentWrappedStatus[];
  readonly isPending: boolean;
  /** A machine is still being read. The story can start without it once `isPending` ends. */
  readonly isLoading: boolean;
  /** Everything the ready machines know, as one year. Null while `isPending`. */
  readonly report: WrappedReport | null;
  /** Agents that wait for permission before their spend outside C9N Work can count. */
  readonly accessPrompts: ReadonlyArray<UsageAccessPrompt>;
}

/** How long the start page waits for every machine before it offers to start without the rest. */
const PATIENCE = "5 seconds";

/** A first scan of every agent's history can take minutes. The story starts without it after this. */
const USAGE_PATIENCE = "8 seconds";

const LAST_AT = Date.parse(WRAPPED_UNTIL) - 1;
const utcDay = (at: number) => UsageDay.make(DateTime.formatIsoDateUtc(DateTime.makeUnsafe(at)));

export function createWrappedViewAtom(options: WrappedAtomOptions) {
  return Atom.family((timeZone: string) => {
    // Adding up a year takes over 100 ms with many machines, and this atom follows every
    // connection, setting and usage update of each one.
    let built: {
      readonly histories: ReadonlyArray<WrappedMachineSource["history"]>;
      readonly report: WrappedReport;
    } | null = null;
    const buildReport = (histories: ReadonlyArray<WrappedMachineSource["history"]>) => {
      if (
        built?.histories.length !== histories.length ||
        histories.some((history, index) => history !== built?.histories[index])
      ) {
        built = { histories, report: buildWrappedReport(histories, timeZone) };
      }
      return built.report;
    };
    const patienceAtom = Atom.make(Effect.sleep(PATIENCE));
    // An answer starts a new scan, so each number of open questions has its own wait.
    const usagePatienceAtom = Atom.family((_openQuestions: number) =>
      Atom.make(Effect.sleep(USAGE_PATIENCE)),
    );
    return Atom.make((get): WrappedView => {
      const sources: WrappedMachineSource[] = [];
      const read = (
        environmentId: EnvironmentId,
        { connection, entry, serverConfig }: EnvironmentPresentation,
      ): WrappedMachineStatus => {
        const { label } = entry.target;
        const isConnected = connection.phase === "connected";
        const session = isConnected ? get(options.sessionStateAtom(environmentId)) : null;
        if (session?._tag === "Success" && !canReadWrapped(session)) return "denied";
        // A saved year answers at once, also for a machine that is offline now.
        const result = get(options.server.wrappedHistory({ environmentId, input: {} }));
        if (result._tag === "Success") {
          sources.push({
            environmentId,
            label,
            kind: resolveEnvironmentMachineKind(serverConfig),
            history: result.value,
            usage: null,
            hasUnreadAgents: false,
          });
          return "ready";
        }
        if (session === null) {
          // A manual retry starts at "connecting". Background backoff can last indefinitely.
          return connection.phase === "connecting" && serverConfig?.environment.alwaysOn !== false
            ? "loading"
            : "offline";
        }
        if (session._tag === "Initial") return "loading";
        if (session._tag !== "Success") return "failed";
        if (result._tag === "Initial" || result.waiting) return "loading";
        return isUnknownRequestTag(result.cause) ? "outdated" : "failed";
      };
      const environments = Array.from(
        get(options.presentationsAtom),
        ([environmentId, presentation]): EnvironmentWrappedStatus => ({
          environmentId,
          label: presentation.entry.target.label,
          status: read(environmentId, presentation),
        }),
      );
      const isReading =
        environments.some(({ status }) => status === "loading") &&
        (sources.length === 0 || get(patienceAtom)._tag !== "Success");
      const report =
        isReading || sources.length === 0
          ? null
          : buildReport(sources.map(({ history }) => history));
      // Without a story, or a Spend slide to compare with, there is nothing to ask permission for.
      const since =
        report?.spend && report.prompts >= WRAPPED_MIN_PROMPTS
          ? wrappedSpendSince(sources.map(({ history }) => history))
          : null;
      const accessPrompts: UsageAccessPrompt[] = [];
      const counting = new Set<EnvironmentId>();
      const readUsage = (source: WrappedMachineSource, sinceAt: number): UsageSummary | null => {
        const { environmentId, label } = source;
        // Servers that old can read every agent's history without asking first.
        if (source.history.fromThreads === 1) return null;
        const session = get(options.sessionStateAtom(environmentId));
        if (session._tag === "Success" && !canReadWrapped(session)) return null;
        // As with its history, a machine that is offline counts what was read from it before.
        const result = get(
          options.server.usageSummary({
            environmentId,
            // C9N Work's own spend starts and ends on UTC days, so the rest has to as well.
            input: { sinceDay: utcDay(sinceAt), untilDay: utcDay(LAST_AT), timeZone: "UTC" },
          }),
        );
        if (session._tag === "Success" && (result._tag === "Initial" || result.waiting)) {
          counting.add(environmentId);
        }
        if (result._tag !== "Success") return null;
        const isScanning = result.value.sources.some(({ refreshing }) => refreshing);
        if (isScanning) counting.add(environmentId);
        for (const { instanceId, driver } of unansweredUsageAccessRequests({
          canAnswer:
            session._tag === "Success" &&
            sessionGrantsScope(session.value, AuthProvidersManageScope),
          summary: result.value,
          config: get(options.server.configValueAtom(environmentId)),
        })) {
          accessPrompts.push({ environmentId, environmentLabel: label, instanceId, driver });
        }
        // Half a scan would make C9N Work's share look too large.
        return isScanning ? null : result.value;
      };
      const counted =
        since === null
          ? sources
          : sources.map((source) => {
              const { environmentId } = source;
              const config = get(options.server.configValueAtom(environmentId));
              const usage = readUsage(source, since);
              return {
                ...source,
                usage,
                hasUnreadAgents:
                  accessPrompts.some((prompt) => prompt.environmentId === environmentId) ||
                  config?.providers.some(
                    ({ instanceId, enabled }) =>
                      enabled &&
                      config.settings.providerInstances[instanceId]?.usageAccess === "denied",
                  ) === true,
              };
            });
      const isPending =
        isReading ||
        (counting.size > 0 && get(usagePatienceAtom(accessPrompts.length))._tag !== "Success");
      const machines = wrappedMachines(counted);
      const shown = environments.map((env): EnvironmentWrappedStatus =>
        counting.has(env.environmentId) ? { ...env, status: "loading" } : env,
      );
      return {
        environments: shown,
        isPending,
        isLoading: shown.some(({ status }) => status === "loading"),
        accessPrompts,
        report:
          isPending || report === null ? null : { ...report, ...(machines ? { machines } : {}) },
      };
    }).pipe(Atom.withLabel(`wrapped:${timeZone}`));
  });
}
