/**
 * Stage_Outcome and Stage_Implementation (pipeline-skeleton design,
 * "Stage_Outcome and Stage_Implementation").
 */
import { z } from "zod";

import type { StageKey } from "@/agents/models/targets";

import { STAGE_ORDER, type StageName } from "./registry";
import type { ResumeState } from "./resume-state";

export const LOOP_REASONS = ["panel_revision", "too_few_items"] as const;
export type LoopReason = (typeof LOOP_REASONS)[number];

/** The model-config stage key a stage uses, or null for none. */
export type StageModelKey = StageKey;

export const earlyEndOutcomeSchema = z.strictObject({
  /** Machine-readable code. */
  code: z.string().min(1),
  /** The Stage_Name that ended the run. */
  stage: z.enum(STAGE_ORDER),
  /** The data the early end rests on. */
  basis: z.record(z.string(), z.unknown()),
});
export type EarlyEndOutcome = z.infer<typeof earlyEndOutcomeSchema>;

export const stageOutcomeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("completed"), output: z.unknown() }),
  z.strictObject({
    kind: z.literal("ask"),
    question: z.string().min(1),
    options: z.array(z.string().min(1)).min(1).nullable(),
    /** Machine-readable purpose of the question, stored on the interrupt row. */
    purpose: z.string().min(1).optional(),
  }),
  z.strictObject({
    kind: z.literal("end_early"),
    outcome: earlyEndOutcomeSchema,
  }),
  z.strictObject({
    kind: z.literal("loop_back"),
    reason: z.enum(LOOP_REASONS),
  }),
]);
export type StageOutcome = z.infer<typeof stageOutcomeSchema>;

export interface StageContext {
  runId: string;
  creatorRole: "scientist" | "business";
  /** Parsed by this stage's Stage_Input_Schema. */
  input: unknown;
  /** Present only on resume after an ask. */
  answer?: unknown;
  /**
   * Set when this stage's earlier `loop_back` was refused because its
   * Loop_Bound was reached (Requirement 8.5); the stage records its decision
   * or asks the Creator.
   */
  boundReached?: { reason: LoopReason };
  /** Read-only view for the stage. */
  resumeState: Readonly<ResumeState>;
  /** Id of the current Stage_Attempt (the attempt id the orchestrator started). */
  stageResultId?: string;
}

/**
 * Thrown by a stage to end the run `failed` without a retry. The orchestrator
 * maps it to the run's failure reason: `{ code, copy_key: copyKey, stage, ...details }`.
 */
export class NonRetryableStageFailure extends Error {
  readonly code: string;
  readonly copyKey: string;
  readonly details: Readonly<Record<string, string>>;

  constructor(args: {
    code: string;
    copyKey: string;
    details?: Readonly<Record<string, string>>;
    message?: string;
  }) {
    super(args.message ?? `Non-retryable stage failure: ${args.code}`);
    this.name = "NonRetryableStageFailure";
    this.code = args.code;
    this.copyKey = args.copyKey;
    this.details = args.details ?? {};
  }
}

export interface StageImplementation {
  readonly name: StageName;
  readonly inputSchema: z.ZodType;
  readonly outputSchema: z.ZodType;
  /** persona_simulator for simulation, null for structural_screening and content_panel, else the Stage_Name. */
  readonly modelKey: StageModelKey | null;
  /** True for a Stub_Stage; recorded on every attempt. Real stages set false. */
  readonly isStub: boolean;
  /** True when the validated `completed` output is stored in `stage_results.metrics.output`. */
  readonly persistOutput?: true;
  run(ctx: StageContext): Promise<StageOutcome>;
}
