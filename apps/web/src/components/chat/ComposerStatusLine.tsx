import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import {
  formatStatusLineCost,
  resolveStatusLineVisibility,
  statusLineContext,
  statusLinePace,
  type StatusLineTone,
  tightestStatusLineLimit,
} from "@t3tools/client-runtime/state/status-line";
import { useGT, useLocale } from "gt-react";
import { Fragment, useRef, useState } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { Menu, MenuPopup } from "../ui/menu";
import { StatusLineItemsMenuItems } from "./StatusLineItemsMenu";
import type { ThreadDetailsUsageInput } from "./ThreadDetailsUsage";
import { threadLimitWindows } from "./ThreadDetailsUsage.logic";

interface Segment {
  readonly id: string;
  readonly text: string;
  readonly tone: StatusLineTone;
}

const TONE_CLASS: Record<Exclude<StatusLineTone, null>, string> = {
  success: "text-success-foreground",
  warning: "text-warning-foreground",
  error: "text-error-foreground",
};

export interface ComposerStatusLineProps {
  readonly modelLabel: string | null;
  readonly branch: string | null;
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly costUsd: number | null;
  readonly usage: Omit<ThreadDetailsUsageInput, "contextWindow">;
  /** Null when the provider reports no limits; a left click then opens the options menu instead. */
  readonly onOpenUsageLimits: (() => void) | null;
}

/** One quiet line under the composer. Left click opens usage limits, right click picks segments. */
export function ComposerStatusLine({
  modelLabel,
  branch,
  contextWindow,
  costUsd,
  usage,
  onOpenUsageLimits,
}: ComposerStatusLineProps) {
  const gt = useGT();
  const locale = useLocale();
  const visibility = useClientSettings(resolveStatusLineVisibility);
  const colorize = useClientSettings((settings) => settings.composerStatusLineColorize);
  const nowMinute = useNowMinute();
  const [menuOpen, setMenuOpen] = useState(false);
  const lineRef = useRef<HTMLButtonElement>(null);

  const limitWindows =
    visibility.limits || visibility.pace
      ? threadLimitWindows(
          usage.providerInstanceId,
          usage.model,
          usage.providers,
          usage.sources,
          Date.parse(`${nowMinute}:00Z`),
        )
      : [];
  const limit = visibility.limits ? tightestStatusLineLimit(limitWindows, colorize) : null;
  const pace = visibility.pace ? statusLinePace(limitWindows, colorize) : null;
  const context = visibility.context ? statusLineContext(contextWindow, colorize, locale) : null;

  const segments: Segment[] = [];
  if (visibility.model && modelLabel) {
    segments.push({ id: "model", text: modelLabel, tone: null });
  }
  if (visibility.branch && branch) {
    segments.push({ id: "branch", text: branch, tone: null });
  }
  if (context) {
    segments.push({ id: "context", ...context });
  }
  if (visibility.cost && costUsd !== null) {
    segments.push({ id: "cost", text: formatStatusLineCost(costUsd, locale), tone: null });
  }
  if (limit) {
    segments.push({
      id: "limits",
      text: gt("{label} {used}% used", { label: limit.label, used: limit.used }),
      tone: limit.tone,
    });
  }
  if (pace) {
    segments.push({
      id: "pace",
      text: gt("{label} {ratio}× pace", {
        label: pace.label,
        ratio: new Intl.NumberFormat(locale, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        }).format(pace.ratio),
      }),
      tone: pace.tone,
    });
  }

  return (
    <>
      <button
        ref={lineRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={
          onOpenUsageLimits
            ? gt("Status line. Click for usage limits, right-click for options")
            : gt("Status line options")
        }
        onClick={() => (onOpenUsageLimits ? onOpenUsageLimits() : setMenuOpen(true))}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenuOpen(true);
        }}
        className="flex w-full min-w-0 items-center gap-1.5 overflow-hidden px-3 py-1 text-start text-muted-foreground text-xs tabular-nums hover:text-foreground/80"
      >
        {segments.length === 0 ? (
          <span className="truncate">{gt("Status line")}</span>
        ) : (
          segments.map((segment, index) => (
            <Fragment key={segment.id}>
              {index > 0 ? (
                <span aria-hidden className="shrink-0 text-muted-foreground/60">
                  ·
                </span>
              ) : null}
              <span
                className={cn(
                  // The branch absorbs truncation first, since it is usually the longest.
                  segment.id === "branch" ? "min-w-0 truncate" : "shrink-0",
                  segment.tone === null ? null : TONE_CLASS[segment.tone],
                )}
              >
                {segment.text}
              </span>
            </Fragment>
          ))
        )}
      </button>
      <Menu open={menuOpen} onOpenChange={setMenuOpen}>
        <MenuPopup anchor={lineRef} align="start">
          <StatusLineItemsMenuItems showHide />
        </MenuPopup>
      </Menu>
    </>
  );
}
