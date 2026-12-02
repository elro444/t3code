// @effect-diagnostics nodeBuiltinImport:off - Tests run real probe scripts written to a temp dir.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts";
import type { ProviderInstance } from "@t3tools/provider-core/server/driver";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import * as ProcessRunner from "../processRunner.ts";
import { runUsageLimitsCommand, withExternalUsageLimits } from "./externalUsageLimits.ts";
import { buildUnavailableProviderSnapshot } from "./unavailableProviderSnapshot.ts";

const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-usage-probe-"));
const script = (name: string, body: string) => {
  const path = NodePath.join(dir, name);
  NodeFS.writeFileSync(path, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return path;
};

const runnerLayer = ProcessRunner.layer.pipe(Layer.provideMerge(NodeServices.layer));

describe.skipIf(HostProcess.Platform.defaultValue() === "win32")(
  "external usage limits command",
  () => {
    it.live("maps windows and passes homePath as argv[1]", () =>
      Effect.gen(function* () {
        const command = script(
          "ok.sh",
          `printf '{"checkedAt":"2026-11-29T10:00:00Z","windows":[{"id":"w","label":"Weekly %s","kind":"weekly","usedPercent":120,"resetAt":"2026-12-01T00:00:00Z","windowDurationMins":10080},{"id":"s","label":"Five hour","kind":"hourly","usedPercent":12.5,"resetAt":null}]}' "$1"`,
        );
        const limits = yield* runUsageLimitsCommand({ command, homePath: "/home/x" });
        expect(limits).toEqual({
          checkedAt: "2026-11-29T10:00:00.000Z",
          windows: [
            {
              id: "w",
              label: "Weekly /home/x",
              kind: "weekly",
              usedPercent: 100,
              resetsAt: "2026-12-01T00:00:00.000Z",
              windowDurationMins: 10080,
            },
            { id: "s", label: "Five hour", kind: "other", usedPercent: 12.5 },
          ],
        });
      }).pipe(Effect.provide(runnerLayer)),
    );

    it.live("reports unavailable output", () =>
      Effect.gen(function* () {
        const command = script(
          "unavailable.sh",
          `echo '{"unavailable":{"reason":"unsupported","message":"API key account"}}'`,
        );
        const limits = yield* runUsageLimitsCommand({ command, homePath: "" });
        expect(limits.unavailable).toEqual({ reason: "unsupported", message: "API key account" });
      }).pipe(Effect.provide(runnerLayer)),
    );

    it.live("turns non-zero exit, bad JSON, missing command and timeouts into probeFailed", () =>
      Effect.gen(function* () {
        const commands = [
          script("exit.sh", `echo '{"windows":[]}'; exit 3`),
          script("garbage.sh", "echo not json"),
          script("shape.sh", `echo '{"windows":[{"id":"w"}]}'`),
          NodePath.join(dir, "missing.sh"),
          script("slow.sh", "sleep 5"),
        ];
        for (const command of commands) {
          const limits = yield* runUsageLimitsCommand({
            command,
            homePath: "",
            timeout: "300 millis",
          });
          expect(limits.windows).toEqual([]);
          expect(limits.unavailable?.reason).toBe("probeFailed");
        }
      }).pipe(Effect.provide(runnerLayer)),
    );

    it.effect("overrides the driver's usage limits and caches the command for 60 seconds", () =>
      Effect.gen(function* () {
        const counter = NodePath.join(dir, "count");
        const command = script(
          "counted.sh",
          `echo x >> '${counter}'; echo '{"windows":[{"id":"w","label":"Weekly","kind":"weekly","usedPercent":40}]}'`,
        );
        const base = yield* buildUnavailableProviderSnapshot({
          driverKind: "claudeAgent",
          instanceId: ProviderInstanceId.make("claude_work"),
          reason: "test",
        });
        const fake = {
          snapshot: { getSnapshot: Effect.succeed(base), refresh: Effect.succeed(base) },
        } as unknown as ProviderInstance;
        const decorated = yield* withExternalUsageLimits(fake, {
          homePath: "~/.claude-work",
          usageLimits: { kind: "command", command },
        });
        const first = yield* decorated.snapshot.getSnapshot;
        yield* decorated.snapshot.refresh;
        expect(first.usageLimits?.windows.map((window) => window.usedPercent)).toEqual([40]);
        expect(NodeFS.readFileSync(counter, "utf8").trim().split("\n")).toHaveLength(1);
        yield* TestClock.adjust("61 seconds");
        yield* decorated.snapshot.getSnapshot;
        expect(NodeFS.readFileSync(counter, "utf8").trim().split("\n")).toHaveLength(2);
      }).pipe(Effect.provide(NodeServices.layer)),
    );

    it.effect("leaves instances without the setting untouched", () =>
      Effect.gen(function* () {
        const fake = { snapshot: {} } as unknown as ProviderInstance;
        expect(yield* withExternalUsageLimits(fake, { homePath: "/x" })).toBe(fake);
      }),
    );
  },
);
