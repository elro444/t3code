import type { ClientSettings, OrchestrationV2ProviderTurn } from "@t3tools/contracts";

import type { ContextWindowSnapshot } from "./contextWindow.ts";

// Ids are stored in client settings, so never rename one.
export const STATUS_LINE_ITEM_IDS = [
  "model",
  "branch",
  "context",
  "cost",
  "limits",
  "pace",
] as const;
export type StatusLineItemId = (typeof STATUS_LINE_ITEM_IDS)[number];
export type StatusLineVisibility = Readonly<Record<StatusLineItemId, boolean>>;

type StatusLineItemSettings = Pick<ClientSettings, "composerStatusLineItems">;

export function resolveStatusLineVisibility(
  settings: StatusLineItemSettings,
): StatusLineVisibility {
  return Object.fromEntries(
    STATUS_LINE_ITEM_IDS.map((id) => [id, settings.composerStatusLineItems[id] ?? true]),
  ) as Record<StatusLineItemId, boolean>;
}

/** Stores only choices that differ from the default, so a later default change reaches everyone else. */
export function setStatusLineItem(
  settings: StatusLineItemSettings,
  id: StatusLineItemId,
  visible: boolean,
): ClientSettings["composerStatusLineItems"] {
  const { [id]: _previous, ...rest } = settings.composerStatusLineItems;
  return visible ? rest : { ...rest, [id]: false };
}

/** Sum of every turn's reported cost. Null when no turn reported one. */
export function threadCostUsd(
  turns: ReadonlyArray<Pick<OrchestrationV2ProviderTurn, "turnTokenUsage">>,
): number | null {
  let total: number | null = null;
  for (const { turnTokenUsage } of turns) {
    const cost = turnTokenUsage?.costUsd;
    if (cost !== undefined) total = (total ?? 0) + cost;
  }
  return total;
}

const formats = new Map<string, Intl.NumberFormat>();

function formatFraction(value: number, locale: string | undefined): string {
  const key = locale ?? "";
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: false });
    formats.set(key, format);
  }
  return format.format(value);
}

// Callers pass `useFormattingLocale()` so the React Compiler re-formats on a language switch.
export function formatContextWindowTokens(
  value: number | null,
  locale: string | undefined,
): string {
  if (value === null || !Number.isFinite(value)) {
    return "0";
  }
  if (value < 1_000) {
    return `${Math.round(value)}`;
  }
  if (value < 10_000) {
    return `${formatFraction(Math.round(value / 100) / 10, locale)}k`;
  }
  if (value < 999_500) {
    return `${Math.round(value / 1_000)}k`;
  }
  return `${formatFraction(Math.round(value / 100_000) / 10, locale)}m`;
}

export type StatusLineTone = "success" | "warning" | "error" | null;

/** Warnings always show; `colorize` adds a green-to-amber scale below them. */
function statusLineUsageTone(usedPercent: number, colorize: boolean): StatusLineTone {
  if (usedPercent >= 90) return "error";
  if (usedPercent >= 80) return "warning";
  if (!colorize) return null;
  return usedPercent >= 50 ? "warning" : "success";
}

export interface StatusLineContext {
  readonly text: string;
  readonly tone: StatusLineTone;
}

/** "42% · 84k/200k", or just the used count when the window size is unknown. */
export function statusLineContext(
  usage: ContextWindowSnapshot | null,
  colorize = false,
  locale?: string,
): StatusLineContext | null {
  if (usage === null) return null;
  const used = formatContextWindowTokens(usage.usedTokens, locale);
  const max = usage.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  if (max === null || usage.usedPercentage === null) return { text: used, tone: null };
  const percent = Math.round(Math.max(0, Math.min(100, usage.usedPercentage)));
  const threshold = usage.autoCompactThreshold ?? null;
  const nearCompaction = threshold !== null && threshold > 0 && usage.usedTokens >= threshold * 0.9;
  const tone = statusLineUsageTone(percent, colorize);
  return {
    text: `${percent}% · ${used}/${formatContextWindowTokens(max, locale)}`,
    tone: nearCompaction && tone !== "error" ? "warning" : tone,
  };
}

export interface StatusLineLimitWindow {
  readonly label: string;
  readonly usedPercent: number;
  /** Spend and elapsed time of the window, when it has a reset clock. */
  readonly pace: { readonly usedPercent: number; readonly elapsedPercent: number } | null;
}

export function tightestStatusLineLimit(
  windows: readonly StatusLineLimitWindow[],
  colorize: boolean,
): { readonly label: string; readonly used: number; readonly tone: StatusLineTone } | null {
  const tightest = windows.reduce<StatusLineLimitWindow | null>(
    (worst, window) => (worst === null || window.usedPercent > worst.usedPercent ? window : worst),
    null,
  );
  if (tightest === null) return null;
  const used = Math.max(0, Math.min(100, tightest.usedPercent));
  return {
    label: tightest.label,
    used: Math.round(used),
    tone: statusLineUsageTone(used, colorize),
  };
}

// Early in a window any spend reads as a huge rate, so pace waits for some elapsed time.
const MIN_PACE_ELAPSED_PERCENT = 5;

/**
 * Spend rate against elapsed time for the window burning fastest: 1× spends the budget exactly as
 * the window ends, below 1× leaves headroom. Within 5 points of even counts as on pace, like the
 * usage panel's pace icon.
 */
export function statusLinePace(
  windows: readonly StatusLineLimitWindow[],
  colorize: boolean,
): { readonly label: string; readonly ratio: number; readonly tone: StatusLineTone } | null {
  let fastest: { label: string; ratio: number; gap: number } | null = null;
  for (const window of windows) {
    if (window.pace === null || window.pace.elapsedPercent < MIN_PACE_ELAPSED_PERCENT) continue;
    const ratio = window.pace.usedPercent / window.pace.elapsedPercent;
    if (fastest === null || ratio > fastest.ratio) {
      fastest = {
        label: window.label,
        ratio,
        gap: window.pace.usedPercent - window.pace.elapsedPercent,
      };
    }
  }
  if (fastest === null) return null;
  const tone: StatusLineTone =
    fastest.gap <= 5 ? (colorize ? "success" : null) : fastest.ratio >= 1.5 ? "error" : "warning";
  return { label: fastest.label, ratio: fastest.ratio, tone };
}

export function formatStatusLineCost(amountUsd: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: amountUsd < 1 ? 3 : 2,
  }).format(amountUsd);
}
