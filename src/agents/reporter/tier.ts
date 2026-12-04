/**
 * Validity tier from stored evidence (report-and-review task 2.1, FR-REP-07
 * to FR-REP-10). Pure: no IO, no config, no model.
 *
 * Until task 7.1 writes `source.ts`, the minimal source shape this file needs
 * is declared here (`ReportSourceLike`, `StageRow`). `ReportSource` of 7.1
 * satisfies it structurally; 7.1 replaces these declarations by `import type`.
 */

export interface Evidence {
  content: boolean;
  structural: boolean;
  rehearsal: boolean;
}

/** A `stage_results` row, the columns the latest-attempt pick reads. */
export interface StageRow {
  stage_name: string;
  status: string;
  loop_round: number;
  attempt: number;
}

export interface ReportSourceLike {
  input: {
    skipped: boolean;
    rehearsal: { rehearsalPassed: boolean } | null;
  };
  contentPanel: {
    attemptId: string;
    output: { activeItemIds: readonly string[] };
  } | null;
  structural: {
    attemptId: string;
    output: { selectedItemIds: readonly string[] };
  } | null;
  /** Id of the attempt the simulation input came from, or null. */
  simulationAttemptId?: string | null;
}

export interface RungEvidenceRow {
  rung: 1 | 2 | 3;
  stage: "content_panel" | "structural_screening" | "simulation";
  evidence: boolean;
  attemptId: string | null;
  /** Rung 3 only. */
  skipped?: boolean;
  /** Rung 3 only. */
  rehearsalPassed?: boolean;
}

/**
 * The highest rung r such that rungs 1..r all have evidence; 0 when rung 1 has
 * none. A rung above a missing rung does not count.
 * Rungs 4 and 5 come from human data only (PRD section 8); the bound 3 is the
 * structure of the ladder, not an owner value.
 */
export function computeTier(e: Evidence): 0 | 1 | 2 | 3 {
  if (!e.content) return 0;
  if (!e.structural) return 1;
  if (!e.rehearsal) return 2;
  return 3;
}

/**
 * Among rows with `status` "succeeded" and the given stage name, the row with
 * the highest `loop_round`, then the highest `attempt`; null when none.
 */
export function latestSucceeded<T extends StageRow>(
  rows: readonly T[],
  stageName: string,
): T | null {
  let best: T | null = null;
  for (const row of rows) {
    if (row.stage_name !== stageName || row.status !== "succeeded") continue;
    if (
      best === null ||
      row.loop_round > best.loop_round ||
      (row.loop_round === best.loop_round && row.attempt > best.attempt)
    ) {
      best = row;
    }
  }
  return best;
}

/** FR-REP-07. Rung 3 reads the boolean the simulation stage stored and decides nothing about fit. */
export function deriveEvidence(source: ReportSourceLike): {
  evidence: Evidence;
  rows: RungEvidenceRow[];
} {
  const content =
    source.contentPanel !== null &&
    source.contentPanel.output.activeItemIds.length > 0;
  const structural =
    source.structural !== null &&
    source.structural.output.selectedItemIds.length > 0;
  const skipped = source.input.skipped;
  const rehearsalPassed =
    !skipped &&
    source.input.rehearsal !== null &&
    source.input.rehearsal.rehearsalPassed === true;

  const rows: RungEvidenceRow[] = [
    {
      rung: 1,
      stage: "content_panel",
      evidence: content,
      attemptId: source.contentPanel?.attemptId ?? null,
    },
    {
      rung: 2,
      stage: "structural_screening",
      evidence: structural,
      attemptId: source.structural?.attemptId ?? null,
    },
    {
      rung: 3,
      stage: "simulation",
      evidence: rehearsalPassed,
      attemptId: source.simulationAttemptId ?? null,
      skipped,
      rehearsalPassed,
    },
  ];
  return {
    evidence: { content, structural, rehearsal: rehearsalPassed },
    rows,
  };
}
