import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useNavigate } from "@tanstack/react-router";
import { msg, useGT, useMessages } from "gt-react";
import { memo } from "react";

import { m } from "../../i18n/messages";
import { readLocalApi } from "../../localApi";
import { environmentPresentations } from "../../state/presentation";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import { barColor } from "../usage/UsageLimits";
import { TEAM_LINKS } from "./teamLinks";
import { collectUsageRings, type UsageRing } from "./teamLinksRail.logic";

const RAIL_BUTTON_CLASS =
  "relative flex size-8 shrink-0 items-center justify-center rounded-lg text-(--sidebar-icon-color) outline-hidden hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

const TONE_COLOR = {
  warning: "var(--warning)",
  critical: "var(--destructive)",
} as const;

function openTeamLink(url: string) {
  void readLocalApi()
    ?.shell.openExternal(url)
    .catch((error: unknown) =>
      toastManager.add({
        type: "error",
        title: m(msg("Could not open the link")),
        description: thrownErrorMessage(error, m) ?? url,
      }),
    );
}

function UsageRingButton({ ring }: { readonly ring: UsageRing }) {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const label = providerClients.get(ring.driver)?.label ?? String(ring.driver);
  const left = 100 - ring.usedPercent;
  const color = ring.tone === "normal" ? barColor(ring.driver) : TONE_COLOR[ring.tone];
  const handleClick = () => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/usage" });
  };
  return (
    <SharedTooltipTrigger
      side="right"
      label={
        <span className="flex flex-col gap-0.5 tabular-nums">
          <span className="font-medium">{label}</span>
          {ring.windows.map((window) => {
            const left = window.remainingPercent;
            return (
              <span key={`${window.kind}:${window.id}`}>
                {gt`${{ label: window.label }}: ${{ left }}% left`}
              </span>
            );
          })}
        </span>
      }
      render={
        <button
          type="button"
          className={RAIL_BUTTON_CLASS}
          aria-label={gt`${{ label }}: ${{ left }}% left`}
          onClick={handleClick}
        />
      }
    >
      <svg viewBox="0 0 32 32" className="absolute size-7 -rotate-90" aria-hidden="true">
        <circle cx="16" cy="16" r="14" fill="none" stroke="var(--sidebar-border)" strokeWidth="3" />
        <circle
          cx="16"
          cy="16"
          r="14"
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={`${ring.usedPercent} 100`}
        />
      </svg>
      <ProviderInstanceIcon
        driverKind={ring.driver}
        displayName={label}
        indicatorBackground="var(--sidebar)"
        className="size-4"
        iconClassName="size-3.5"
      />
    </SharedTooltipTrigger>
  );
}

export const TeamLinksRail = memo(function TeamLinksRail() {
  const gt = useGT();
  const messages = useMessages();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const rings = collectUsageRings(presentations);
  return (
    // Absolute beside the thread list, which the sibling variant shifts right, so upstream's
    // sidebar markup stays untouched.
    <nav
      aria-label={gt`Team links`}
      className="absolute top-[var(--workspace-topbar-height)] bottom-0 left-0 flex w-11 flex-col items-center gap-1 overflow-y-auto border-e border-sidebar-border/60 py-1 [scrollbar-width:none] [&~*]:ms-11! [&~*]:w-auto!"
    >
      {TEAM_LINKS.map((link) => {
        const label = messages(link.label);
        const Icon = link.icon;
        return (
          <SharedTooltipTrigger
            key={link.id}
            side="right"
            label={label}
            render={
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={label}
                className={RAIL_BUTTON_CLASS}
                onClick={(event) => {
                  event.preventDefault();
                  openTeamLink(link.url);
                }}
              />
            }
          >
            <Icon className="size-4" aria-hidden="true" />
          </SharedTooltipTrigger>
        );
      })}
      {rings.length > 0 ? (
        <div className="mt-auto flex flex-col items-center gap-1 pt-2">
          {rings.map((ring) => (
            <UsageRingButton key={ring.driver} ring={ring} />
          ))}
        </div>
      ) : null}
    </nav>
  );
});
