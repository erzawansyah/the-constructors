/**
 * Pure planning and reporting helpers of the Live_Smoke_Test (agent-foundation
 * design, "Live_Smoke_Test"; Requirements 10.4 to 10.7, 10.9, 10.11, 10.13 to
 * 10.15, 10.20, 10.21, 10.23, 10.24).
 *
 * No I/O and no runtime imports: the entry file loads this module first so it
 * can still map a later module-load failure to `EXIT_CODES.setupError`.
 * Holds no configured value; vendor and model strings come from the input.
 */
import type { ModelTarget, StageKey } from "../models/targets";

/** Exit codes of the smoke script (design D1; documented in src/agents/README.md). */
export const EXIT_CODES = Object.freeze({
  allPassed: 0,
  pairFailed: 1,
  envFileMissing: 2,
  nothingConfigured: 3,
  setupError: 4,
} as const);

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

/**
 * Stage keys in model-config.yaml file order. Mirrors STAGE_KEYS in
 * `models/targets.ts` (a runtime import is not allowed here); the type check
 * below fails `npm run typecheck` if the two lists drift apart.
 */
const PLAN_STAGE_KEYS = [
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "persona_simulator",
  "reporter",
] as const satisfies readonly StageKey[];

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;
export type _PlanStageKeysMatch = Expect<
  Equal<(typeof PLAN_STAGE_KEYS)[number], StageKey>
>;

type FieldValue = string | number | null | undefined;

/** The five fields the Model_Factory reads for one target. */
interface TargetFields {
  readonly vendor?: FieldValue;
  readonly model?: FieldValue;
  readonly temperature?: FieldValue;
  readonly max_tokens?: FieldValue;
  readonly timeout_seconds?: FieldValue;
}

interface JudgeFields extends TargetFields {
  readonly id: string;
}

/** The part of the loaded model config the plan reads. `ModelConfig` fits it. */
export interface SmokeConfigInput {
  readonly stages: { readonly [K in StageKey]: TargetFields } & {
    readonly content_panel: { readonly judges: readonly JudgeFields[] };
  };
}

export interface SmokeTargetInfo {
  readonly target: ModelTarget;
  /** Printable name: the stage key, or `content_panel:<judge id>`. */
  readonly label: string;
}

export interface CalledPair extends SmokeTargetInfo {
  readonly vendor: string;
  readonly model: string;
  /** Labels of later targets with the same (vendor, model) pair. */
  readonly covers: readonly string[];
}

export interface SkippedTarget extends SmokeTargetInfo {
  /** Config keys of every Null_Value field the target depends on. */
  readonly nullKeys: readonly string[];
}

export interface SmokePlan {
  readonly called: readonly CalledPair[];
  readonly skipped: readonly SkippedTarget[];
}

const TARGET_FIELD_NAMES = [
  "vendor",
  "model",
  "temperature",
  "max_tokens",
  "timeout_seconds",
] as const;

/** Null_Value: null, absent or "" (config-structure Requirement 10.7). */
function isNullValue(value: FieldValue): boolean {
  return value === null || value === undefined || value === "";
}

function nullKeysOf(fields: TargetFields, prefix: string): string[] {
  return TARGET_FIELD_NAMES.filter((name) => isNullValue(fields[name])).map(
    (name) => `${prefix}.${name}`,
  );
}

/**
 * Builds the smoke plan: Stage_Keys in file order, then judges in list order
 * (10.4). A Stage_Key is fully configured when its five fields are set; a judge
 * target needs every field of every judge set, because the factory reads all
 * judges together (10.5). `structured_output_attempts` is global and not part
 * of this check (10.23). Skipped targets list their null keys (10.6). The first
 * target of each distinct (vendor, model) pair is called, later ones are
 * listed under `covers` of the first (10.7).
 */
export function collectSmokePlan(data: SmokeConfigInput): SmokePlan {
  const judges = data.stages.content_panel.judges;
  const judgeNullKeys = judges.flatMap((judge, index) =>
    nullKeysOf(judge, `stages.content_panel.judges.${index}`),
  );

  interface Candidate extends SmokeTargetInfo {
    readonly fields: TargetFields;
    readonly nullKeys: readonly string[];
  }
  const candidates: Candidate[] = [
    ...PLAN_STAGE_KEYS.map(
      (stage): Candidate => ({
        target: { kind: "stage", stage },
        label: stage,
        fields: data.stages[stage],
        nullKeys: nullKeysOf(data.stages[stage], `stages.${stage}`),
      }),
    ),
    ...judges.map(
      (judge, index): Candidate => ({
        target: { kind: "judge", id: judge.id, index },
        label: `content_panel:${judge.id}`,
        fields: judge,
        nullKeys: judgeNullKeys,
      }),
    ),
  ];

  const called: { info: SmokeTargetInfo; vendor: string; model: string; covers: string[] }[] = [];
  const skipped: SkippedTarget[] = [];
  const byPair = new Map<string, number>();

  for (const candidate of candidates) {
    const { vendor, model } = candidate.fields;
    if (
      candidate.nullKeys.length > 0 ||
      typeof vendor !== "string" ||
      typeof model !== "string"
    ) {
      skipped.push({
        target: candidate.target,
        label: candidate.label,
        nullKeys: candidate.nullKeys,
      });
      continue;
    }
    // Exact strings; the NUL separator cannot occur in a config value.
    const pairKey = `${vendor}\u0000${model}`;
    const existing = byPair.get(pairKey);
    if (existing === undefined) {
      byPair.set(pairKey, called.length);
      called.push({
        info: { target: candidate.target, label: candidate.label },
        vendor,
        model,
        covers: [],
      });
    } else {
      called[existing].covers.push(candidate.label);
    }
  }

  return {
    called: called.map((entry) => ({
      target: entry.info.target,
      label: entry.info.label,
      vendor: entry.vendor,
      model: entry.model,
      covers: entry.covers,
    })),
    skipped,
  };
}

export type DecisionOutcome = "honored" | "fallback" | "failed";
export type StructuredOutcome = "ok" | "failed";
export type PairOutcome = "succeeded" | "failed";

/** A pair fails when either probe failed; `fallback` counts as success (10.21). */
export function pairOutcome(
  decision: DecisionOutcome,
  structured: StructuredOutcome,
): PairOutcome {
  return decision === "failed" || structured === "failed"
    ? "failed"
    : "succeeded";
}

/**
 * Exit code of a finished run. Never returns `setupError`: that code belongs
 * to `runSmoke` steps 2 and 3 and to the entry file (10.13 to 10.15).
 */
export function selectExitCode(
  outcomes: readonly PairOutcome[],
): typeof EXIT_CODES.allPassed | typeof EXIT_CODES.pairFailed | typeof EXIT_CODES.nothingConfigured {
  if (outcomes.length === 0) return EXIT_CODES.nothingConfigured;
  return outcomes.includes("failed")
    ? EXIT_CODES.pairFailed
    : EXIT_CODES.allPassed;
}

/**
 * Replaces every occurrence of every non-empty secret with `***` in one
 * left-to-right pass, longest secret first at each position (10.11).
 */
export function redactSecrets(
  text: string,
  secrets: readonly string[],
): string {
  const ordered = [...new Set(secrets.filter((s) => s.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
  if (ordered.length === 0) return text;
  let result = "";
  let index = 0;
  while (index < text.length) {
    const match = ordered.find((secret) => text.startsWith(secret, index));
    if (match === undefined) {
      result += text[index];
      index += 1;
    } else {
      result += "***";
      index += match.length;
    }
  }
  return result;
}

export interface DecisionProbeReport {
  readonly outcome: DecisionOutcome;
  /** The answer as text; `null` when the probe failed. */
  readonly answer: string | null;
  readonly latencyMs: number | null;
  readonly error: string | null;
}

export interface StructuredProbeReport {
  readonly outcome: StructuredOutcome;
  readonly latencyMs: number | null;
  readonly error: string | null;
}

export interface PairReport {
  readonly targetLabel: string;
  readonly vendor: string;
  readonly model: string;
  readonly covers: readonly string[];
  readonly decision: DecisionProbeReport;
  readonly structured: StructuredProbeReport;
}

function formatLatency(latencyMs: number | null): string {
  return latencyMs === null ? "n/a" : `${latencyMs} ms`;
}

/**
 * One text block per called pair (10.9): target used, vendor, model, covered
 * targets, both probe outcomes with latency, the decision answer, and the error
 * text of each failed probe. The caller redacts the result before printing.
 */
export function formatPairReport(report: PairReport): string {
  const { decision, structured } = report;
  const lines = [
    `Target: ${report.targetLabel}`,
    `  vendor: ${report.vendor}`,
    `  model: ${report.model}`,
    `  covers: ${report.covers.length > 0 ? report.covers.join(", ") : "none"}`,
    `  decision: ${decision.outcome}, answer: ${decision.answer ?? "none"}, latency: ${formatLatency(decision.latencyMs)}`,
  ];
  if (decision.error !== null) {
    lines.push(`  decision error: ${decision.error}`);
  }
  lines.push(
    `  structured output: ${structured.outcome}, latency: ${formatLatency(structured.latencyMs)}`,
  );
  if (structured.error !== null) {
    lines.push(`  structured output error: ${structured.error}`);
  }
  lines.push(
    `  pair: ${pairOutcome(decision.outcome, structured.outcome)}`,
  );
  return lines.join("\n");
}
