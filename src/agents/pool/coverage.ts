/**
 * Coverage_Gate (item-pool design "Coverage_Gate", FR-ITEM-9). Pure: no config
 * read, no clock, no database. The caller passes the minimum, the round and the
 * bound state. No literal for the minimum or a bound.
 */
import { formatCoveragePurpose, parseCoveragePurpose } from "./purpose";
import {
  activeCountByDimension,
  activeItems,
  effectiveDimensionOf,
  type PoolRecord,
} from "./record";
import type { CoverageDecision, NewPoolEntry } from "./schemas";
import { coverageDecisionSubject, itemStatusSubject } from "./subjects";

export type CoverageOption = "rewrite" | "merge" | "drop";
export type CoverageStage = "content_panel" | "structural_screening";
export interface DimensionRef {
  readonly id: string;
  readonly name: string;
}

/**
 * A `dropped_items` row without the two columns the gate cannot know
 * (`run_id`, `config_hash`); the calling stage adds them to make a
 * `DroppedItemRow`.
 */
export interface DroppedRowDraft {
  readonly itemRef: string; // "<itemId>@v<version>"
  readonly stage: CoverageStage;
  readonly reason: "dimension_dropped";
  readonly metricValues: Readonly<Record<string, unknown>> | null;
  readonly thresholdValue: number | null;
}

/** One `agent_decisions` row for a committee decision. The caller fills the rationale from `pool.committee_rationale`. */
export interface CommitteeRow {
  readonly dimensionId: string;
  readonly dimensionName: string;
  readonly choice: "rewrite" | "continue";
  readonly activeCount: number;
  readonly minimum: number;
  readonly round: number;
  readonly stage: CoverageStage;
}

export type CoveragePlan =
  | { kind: "pass" }
  | {
      kind: "ask";
      purpose: string;
      dimensionId: string;
      activeCount: number;
      minimum: number;
      step: "choice";
      options: readonly CoverageOption[];
    }
  | {
      kind: "ask";
      purpose: string;
      dimensionId: string;
      step: "merge_target";
      targets: readonly { dimensionId: string; name: string }[];
    }
  | {
      kind: "decided";
      outcome: "loop_back" | "pass";
      entries: readonly NewPoolEntry[];
      dropped: readonly DroppedRowDraft[];
      committee: readonly CommitteeRow[];
    };

export interface PlanCoverageArgs {
  record: PoolRecord;
  creatorRole: "scientist" | "business";
  minimum: number;
  /** `StageContext.boundReached !== undefined`, for ANY reason. */
  boundReached: boolean;
  round: number;
  stage: CoverageStage;
  dimensions: readonly DimensionRef[];
}

/** Dimensions that still count: not dropped and not merged into another one. */
function liveDimensions(
  record: PoolRecord,
  dimensions: readonly DimensionRef[],
): readonly DimensionRef[] {
  const gone: Record<string, true> = {};
  for (const e of record.entries) {
    if (e.kind !== "coverage_decision") continue;
    const p = e.payload;
    if (p.choice === "drop" || (p.choice === "merge" && p.toDimensionId !== null)) {
      gone[p.dimensionId] = true;
    }
  }
  return dimensions.filter((d) => gone[d.id] !== true);
}

function decisionOf(
  record: PoolRecord,
  dimensionId: string,
  round: number,
): CoverageDecision | undefined {
  for (const e of record.entries) {
    if (
      e.kind === "coverage_decision" &&
      e.payload.dimensionId === dimensionId &&
      e.payload.round === round
    ) {
      return e.payload;
    }
  }
  return undefined;
}

function decisionEntry(p: CoverageDecision): NewPoolEntry {
  return {
    kind: "coverage_decision",
    subject: coverageDecisionSubject(p),
    payload: p,
  };
}

function mergeTargets(
  live: readonly DimensionRef[],
  dimensionId: string,
): readonly { dimensionId: string; name: string }[] {
  return live
    .filter((d) => d.id !== dimensionId)
    .map((d) => ({ dimensionId: d.id, name: d.name }));
}

export function planCoverage(args: PlanCoverageArgs): CoveragePlan {
  const { record, creatorRole, minimum, boundReached, round, stage } = args;
  if (!Number.isFinite(minimum) || minimum < 0) {
    throw new Error(
      `planCoverage needs a finite, non-negative minimum; got ${String(minimum)}`,
    );
  }
  const counts = activeCountByDimension(record);
  const live = liveDimensions(record, args.dimensions);
  const deficient = live.filter((d) => (counts[d.id] ?? 0) < minimum);
  if (deficient.length === 0) return { kind: "pass" };

  const undecided = deficient.filter(
    (d) => decisionOf(record, d.id, round) === undefined,
  );

  if (creatorRole === "business" && undecided.length > 0) {
    const choice = boundReached ? "continue" : "rewrite"; // OD-IP-6 at the bound
    const entries: NewPoolEntry[] = [];
    const committee: CommitteeRow[] = [];
    for (const d of undecided) {
      entries.push(
        decisionEntry({
          dimensionId: d.id,
          choice,
          toDimensionId: null,
          decidedBy: "committee",
          round,
          stage,
          interruptId: null,
          decisionId: null,
        }),
      );
      committee.push({
        dimensionId: d.id,
        dimensionName: d.name,
        choice,
        activeCount: counts[d.id] ?? 0,
        minimum,
        round,
        stage,
      });
    }
    return {
      kind: "decided",
      outcome: boundReached ? "pass" : "loop_back",
      entries,
      dropped: [],
      committee,
    };
  }

  const first = undecided[0];
  if (creatorRole === "scientist" && first !== undefined) {
    const canMerge = mergeTargets(live, first.id).length > 0;
    const options: CoverageOption[] = [];
    if (!boundReached) options.push("rewrite");
    if (canMerge) options.push("merge");
    options.push("drop");
    return {
      kind: "ask",
      purpose: formatCoveragePurpose({ step: "choice", dimensionId: first.id }),
      dimensionId: first.id,
      activeCount: counts[first.id] ?? 0,
      minimum,
      step: "choice",
      options,
    };
  }

  // Every deficient dimension has a decision of this round.
  const anyRewrite = deficient.some(
    (d) => decisionOf(record, d.id, round)?.choice === "rewrite",
  );
  return {
    kind: "decided",
    // A loop_back while a bound is reached makes the orchestrator raise InvalidLoopBack.
    outcome: anyRewrite && !boundReached ? "loop_back" : "pass",
    entries: [],
    dropped: [],
    committee: [],
  };
}

export interface ApplyCoverageAnswerArgs {
  record: PoolRecord;
  purpose: string;
  answer: string;
  round: number;
  stage: CoverageStage;
  interruptId: string;
  /** The option texts that were shown, in order. */
  options: readonly string[];
  dimensions: readonly DimensionRef[];
  /**
   * The option kinds that were shown, in order (`plan.options`). Optional:
   * without it the kinds are inferred from the count (three options are
   * rewrite, merge, drop; one option is drop); two options are ambiguous and throw.
   */
  optionKinds?: readonly CoverageOption[];
}

export interface ApplyCoverageAnswerResult {
  entries: readonly NewPoolEntry[];
  dropped: readonly DroppedRowDraft[];
  /**
   * Set when the answer was `merge` at the choice step: the merge-target
   * question to ask next. A merge choice leaves no entry in the pool, so the
   * next `planCoverage` cannot know it; the stage asks this plan instead.
   */
  followUp: CoveragePlan | null;
}

function kindsFor(args: ApplyCoverageAnswerArgs): readonly CoverageOption[] {
  if (args.optionKinds !== undefined) {
    if (args.optionKinds.length !== args.options.length) {
      throw new Error(
        `Coverage answer for purpose ${args.purpose}: optionKinds and options differ in length`,
      );
    }
    return args.optionKinds;
  }
  if (args.options.length === 3) return ["rewrite", "merge", "drop"];
  if (args.options.length === 1) return ["drop"];
  throw new Error(
    `Coverage answer for purpose ${args.purpose}: ${args.options.length} shown options do not say which kinds they are; pass optionKinds`,
  );
}

export function applyCoverageAnswer(
  args: ApplyCoverageAnswerArgs,
): ApplyCoverageAnswerResult {
  const { record, purpose, answer, round, stage, interruptId } = args;
  const parsed = parseCoveragePurpose(purpose, interruptId);
  const index = args.options.indexOf(answer);
  if (index < 0) {
    throw new Error(
      `Coverage answer ${JSON.stringify(answer)} is not one of the shown options for purpose ${purpose}`,
    );
  }
  if (decisionOf(record, parsed.dimensionId, round) !== undefined) {
    throw new Error(
      `Coverage question ${purpose} already has a coverage_decision in round ${round}`,
    );
  }
  const base = {
    dimensionId: parsed.dimensionId,
    decidedBy: "creator" as const,
    round,
    stage,
    interruptId,
    decisionId: null,
  };
  const live = liveDimensions(record, args.dimensions);

  if (parsed.step === "merge_target") {
    const targets = mergeTargets(live, parsed.dimensionId);
    const target = targets[index];
    if (target === undefined || target.name !== answer) {
      throw new Error(
        `Coverage answer ${JSON.stringify(answer)} is not a merge target for purpose ${purpose}`,
      );
    }
    return {
      entries: [
        decisionEntry({
          ...base,
          choice: "merge",
          toDimensionId: target.dimensionId,
        }),
      ],
      dropped: [],
      followUp: null,
    };
  }

  const choice = kindsFor(args)[index];
  if (choice === "rewrite") {
    return {
      entries: [decisionEntry({ ...base, choice, toDimensionId: null })],
      dropped: [],
      followUp: null,
    };
  }
  if (choice === "merge") {
    const targets = mergeTargets(live, parsed.dimensionId);
    if (targets.length === 0) {
      throw new Error(
        `Coverage answer merge for purpose ${purpose}: no other dimension exists`,
      );
    }
    return {
      entries: [],
      dropped: [],
      followUp: {
        kind: "ask",
        purpose: formatCoveragePurpose({
          step: "merge_target",
          dimensionId: parsed.dimensionId,
        }),
        dimensionId: parsed.dimensionId,
        step: "merge_target",
        targets,
      },
    };
  }
  if (choice === "drop") {
    const entries: NewPoolEntry[] = [];
    const dropped: DroppedRowDraft[] = [];
    for (const item of activeItems(record)) {
      if (effectiveDimensionOf(record, item) !== parsed.dimensionId) continue;
      const payload = {
        itemId: item.itemId,
        status: "dropped" as const,
        stage,
        reason: "dimension_dropped",
        round,
      };
      entries.push({
        kind: "item_status",
        subject: itemStatusSubject(payload),
        payload,
      });
      dropped.push({
        itemRef: `${item.itemId}@v${item.current.version}`,
        stage,
        reason: "dimension_dropped",
        metricValues: { dimension_id: parsed.dimensionId },
        thresholdValue: null,
      });
    }
    entries.push(decisionEntry({ ...base, choice, toDimensionId: null }));
    return { entries, dropped, followUp: null };
  }
  throw new Error(
    `Coverage answer ${JSON.stringify(answer)} has no option kind for purpose ${purpose}`,
  );
}
