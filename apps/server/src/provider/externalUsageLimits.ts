import type { ServerProvider, ServerProviderUsageLimits } from "@t3tools/contracts";
import { ServerProviderUsageWindow, TrimmedNonEmptyString } from "@t3tools/contracts";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import {
  clampPercent,
  makeUnavailableUsageLimits,
  makeUsageLimits,
} from "@t3tools/provider-core/server/usageLimits";
import type { ProviderInstance } from "@t3tools/provider-core/server/driver";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as DateTime from "effect/DateTime";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ProcessRunner from "../processRunner.ts";

const PROBE_TTL = "60 seconds";
const PROBE_TIMEOUT = "10 seconds";
const MAX_OUTPUT_BYTES = 1024 * 1024;

const ExternalUsageLimitsConfig = Schema.Struct({
  kind: Schema.Literal("command"),
  command: TrimmedNonEmptyString,
});

const RawInstanceConfig = Schema.Struct({
  homePath: Schema.optional(Schema.String),
  usageLimits: Schema.optional(Schema.Unknown),
});

const ProbeWindow = Schema.Struct({
  id: TrimmedNonEmptyString,
  label: TrimmedNonEmptyString,
  kind: Schema.optional(Schema.NullOr(Schema.String)),
  usedPercent: Schema.Finite,
  resetAt: Schema.optional(Schema.NullOr(Schema.String)),
  windowDurationMins: Schema.optional(Schema.NullOr(Schema.Finite)),
});

const ProbeOutput = Schema.Union([
  Schema.Struct({
    unavailable: Schema.Struct({
      reason: Schema.optional(Schema.String),
      message: Schema.optional(Schema.String),
    }),
  }),
  Schema.Struct({
    windows: Schema.Array(ProbeWindow),
    checkedAt: Schema.optional(Schema.NullOr(Schema.String)),
  }),
]);
type ProbeOutput = typeof ProbeOutput.Type;

const decodeRawInstanceConfig = Schema.decodeUnknownOption(RawInstanceConfig);
const decodeExternalUsageLimitsConfig = Schema.decodeUnknownOption(ExternalUsageLimitsConfig);
const decodeProbeOutput = Schema.decodeUnknownOption(Schema.fromJsonString(ProbeOutput));

const isWindowKind = Schema.is(ServerProviderUsageWindow.fields.kind);

const isoOrUndefined = (value: string | null | undefined): string | undefined =>
  value ? Option.getOrUndefined(Option.map(DateTime.make(value), DateTime.formatIso)) : undefined;

function usageLimitsFromProbeOutput(output: ProbeOutput, now: string): ServerProviderUsageLimits {
  if ("unavailable" in output) {
    const message = output.unavailable.message?.trim();
    return makeUnavailableUsageLimits({
      checkedAt: now,
      reason: output.unavailable.reason === "unsupported" ? "unsupported" : "probeFailed",
      ...(message ? { message } : {}),
    });
  }
  return makeUsageLimits({
    checkedAt: isoOrUndefined(output.checkedAt) ?? now,
    windows: output.windows.map((window) => {
      const resetsAt = isoOrUndefined(window.resetAt);
      const duration = window.windowDurationMins;
      return {
        id: window.id,
        label: window.label,
        kind: isWindowKind(window.kind) ? window.kind : "other",
        usedPercent: clampPercent(window.usedPercent),
        ...(resetsAt ? { resetsAt } : {}),
        ...(typeof duration === "number" && duration >= 0
          ? { windowDurationMins: Math.round(duration) }
          : {}),
      };
    }),
  });
}

/** @internal Exported for tests. */
export const runUsageLimitsCommand = Effect.fn("ExternalUsageLimits.runCommand")(function* (input: {
  readonly command: string;
  readonly homePath: string;
  readonly timeout?: Duration.Input;
}) {
  const runner = yield* ProcessRunner.ProcessRunner;
  const now = DateTime.formatIso(yield* DateTime.now);
  const failed = (message: string) =>
    makeUnavailableUsageLimits({ checkedAt: now, reason: "probeFailed", message });
  const result = yield* runner
    .run({
      command: input.command,
      args: [input.homePath],
      timeout: input.timeout ?? PROBE_TIMEOUT,
      maxOutputBytes: MAX_OUTPUT_BYTES,
    })
    .pipe(Effect.result);
  if (result._tag === "Failure") {
    yield* Effect.logWarning("usage limits command failed", { cause: result.failure });
    return failed(
      result.failure._tag === "ProcessTimeoutError"
        ? "Usage limits command timed out."
        : "Usage limits command could not run.",
    );
  }
  if (result.success.code !== 0) {
    return failed(`Usage limits command exited with code ${String(result.success.code)}.`);
  }
  const output = decodeProbeOutput(result.success.stdout.trim());
  return Option.isSome(output)
    ? usageLimitsFromProbeOutput(output.value, now)
    : failed("Usage limits command printed invalid JSON.");
});

/**
 * `config.usageLimits = { kind: "command", command }` replaces the driver's own usage limits with
 * what the command prints, for any driver. The command receives the instance's homePath as argv[1].
 */
export const withExternalUsageLimits = Effect.fn("ExternalUsageLimits.decorate")(function* (
  instance: ProviderInstance,
  rawConfig: unknown,
) {
  const raw = decodeRawInstanceConfig(rawConfig ?? {});
  if (Option.isNone(raw) || raw.value.usageLimits === undefined) return instance;
  const config = decodeExternalUsageLimitsConfig(raw.value.usageLimits);
  const spawner = yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner);
  const home = yield* HostProcess.HomeDirectory;
  const homePath = expandHomePath(raw.value.homePath?.trim() ?? "", home);

  const probe: Effect.Effect<ServerProviderUsageLimits> =
    Option.isSome(config) && Option.isSome(spawner)
      ? yield* Effect.cachedWithTTL(
          runUsageLimitsCommand({ command: config.value.command, homePath }).pipe(
            Effect.provideServiceEffect(
              ProcessRunner.ProcessRunner,
              ProcessRunner.make().pipe(
                Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner.value),
              ),
            ),
          ),
          PROBE_TTL,
        )
      : Effect.map(DateTime.now, (now) =>
          makeUnavailableUsageLimits({
            checkedAt: DateTime.formatIso(now),
            reason: "probeFailed",
            message: Option.isNone(config)
              ? 'Invalid usageLimits config; expected {"kind":"command","command":"<path>"}.'
              : "Usage limits command cannot run here.",
          }),
        );

  const apply = <S extends ServerProvider>(snapshot: S) =>
    Effect.map(probe, (usageLimits): S => ({ ...snapshot, usageLimits }));
  const { snapshot, snapshotForCwd } = instance;
  return {
    ...instance,
    snapshot: {
      ...snapshot,
      getSnapshot: Effect.suspend(() => snapshot.getSnapshot).pipe(Effect.flatMap(apply)),
      refresh: Effect.suspend(() => snapshot.refresh).pipe(Effect.flatMap(apply)),
      // Drivers emit only on their own changes, so re-read the command on its cache interval too.
      streamChanges: Stream.suspend(() => snapshot.streamChanges).pipe(
        Stream.switchMap((next) => Stream.tick(PROBE_TTL).pipe(Stream.as(next))),
        Stream.mapEffect(apply),
        Stream.changes,
      ),
    },
    ...(snapshotForCwd
      ? { snapshotForCwd: (cwd: string) => Effect.flatMap(snapshotForCwd(cwd), apply) }
      : {}),
  } satisfies ProviderInstance;
});
