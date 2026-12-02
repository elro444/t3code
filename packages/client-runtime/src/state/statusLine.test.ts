import { describe, expect, it } from "vite-plus/test";

import type { ContextWindowSnapshot } from "./contextWindow.ts";
import {
  formatContextWindowTokens,
  resolveStatusLineVisibility,
  setStatusLineItem,
  statusLineContext,
  statusLinePace,
  threadCostUsd,
  tightestStatusLineLimit,
} from "./statusLine.ts";

function snapshot(overrides: Partial<ContextWindowSnapshot>): ContextWindowSnapshot {
  return {
    usedTokens: 0,
    totalProcessedTokens: null,
    maxTokens: null,
    remainingTokens: null,
    usedPercentage: null,
    remainingPercentage: null,
    inputTokens: null,
    cachedInputTokens: null,
    outputTokens: null,
    reasoningOutputTokens: null,
    lastUsedTokens: null,
    lastInputTokens: null,
    lastCachedInputTokens: null,
    lastOutputTokens: null,
    lastReasoningOutputTokens: null,
    toolUses: null,
    durationMs: null,
    compactsAutomatically: null,
    autoCompactThreshold: null,
    cost: null,
    updatedAt: "2026-11-25T00:00:00.000Z",
    ...overrides,
  };
}

describe("status line", () => {
  it("shows every segment until one is hidden, and stores only hidden ones", () => {
    expect(resolveStatusLineVisibility({ composerStatusLineItems: {} })).toEqual({
      model: true,
      branch: true,
      context: true,
      cost: true,
      limits: true,
      pace: true,
    });
    const hidden = setStatusLineItem({ composerStatusLineItems: {} }, "cost", false);
    expect(hidden).toEqual({ cost: false });
    expect(resolveStatusLineVisibility({ composerStatusLineItems: hidden }).cost).toBe(false);
    expect(setStatusLineItem({ composerStatusLineItems: hidden }, "cost", true)).toEqual({});
  });

  it("sums reported turn costs and stays unknown when none reported", () => {
    const turn = (costUsd?: number) => ({
      turnTokenUsage: {
        usageStatus: "unavailable" as const,
        usageScope: "main_agent" as const,
        hasSubagents: false,
        ...(costUsd === undefined ? {} : { costUsd }),
      },
    });
    expect(threadCostUsd([{}, turn()])).toBeNull();
    expect(threadCostUsd([turn(0.25), {}, turn(), turn(0.5)])).toBeCloseTo(0.75);
  });

  it("formats context use and warns near the window or auto-compaction", () => {
    expect(statusLineContext(null)).toBeNull();
    expect(statusLineContext(snapshot({ usedTokens: 1_500 }))).toEqual({
      text: "1.5k",
      tone: null,
    });
    expect(
      statusLineContext(snapshot({ usedTokens: 84_000, maxTokens: 200_000, usedPercentage: 42 })),
    ).toEqual({ text: "42% · 84k/200k", tone: null });
    expect(
      statusLineContext(
        snapshot({
          usedTokens: 120_000,
          maxTokens: 200_000,
          usedPercentage: 60,
          autoCompactThreshold: 130_000,
        }),
      )?.tone,
    ).toBe("warning");
    expect(
      statusLineContext(snapshot({ usedTokens: 190_000, maxTokens: 200_000, usedPercentage: 95 }))
        ?.tone,
    ).toBe("error");
    expect(formatContextWindowTokens(1_250_000, "en")).toBe("1.3m");
  });

  it("colors usage only on request, but always warns when near the limit", () => {
    const windows = [
      { label: "Session", usedPercent: 30, pace: null },
      { label: "Weekly", usedPercent: 85, pace: null },
    ];
    expect(tightestStatusLineLimit(windows, false)).toEqual({
      label: "Weekly",
      used: 85,
      tone: "warning",
    });
    expect(tightestStatusLineLimit([windows[0]!], false)?.tone).toBeNull();
    expect(tightestStatusLineLimit([windows[0]!], true)?.tone).toBe("success");
    expect(tightestStatusLineLimit([], true)).toBeNull();
    expect(
      statusLineContext(
        snapshot({ usedTokens: 20_000, maxTokens: 200_000, usedPercentage: 10 }),
        true,
      )?.tone,
    ).toBe("success");
  });

  it("rates pace by the window spending fastest against elapsed time", () => {
    const window = (label: string, usedPercent: number, elapsedPercent: number) => ({
      label,
      usedPercent,
      pace: { usedPercent, elapsedPercent },
    });
    // Half the time gone with a third spent: headroom.
    expect(statusLinePace([window("Weekly", 33, 50)], false)).toEqual({
      label: "Weekly",
      ratio: 0.66,
      tone: null,
    });
    expect(statusLinePace([window("Weekly", 33, 50)], true)?.tone).toBe("success");
    const fastest = statusLinePace([window("Weekly", 33, 50), window("Session", 60, 40)], false);
    expect(fastest).toMatchObject({ label: "Session", ratio: 1.5, tone: "error" });
    expect(statusLinePace([window("Session", 50, 40)], false)?.tone).toBe("warning");
    // Too early in the window, and windows without a reset clock, have no pace.
    expect(statusLinePace([window("Session", 3, 1)], false)).toBeNull();
    expect(statusLinePace([{ label: "Monthly", usedPercent: 50, pace: null }], false)).toBeNull();
  });
});
