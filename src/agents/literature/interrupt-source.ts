/**
 * Literature interrupt source (literature-agent design, "Interrupts").
 * Reads the `literature` rows of one run from `public.interrupts`, ordered by
 * `created_at` then `id`. The only filter values are the run id and the stage
 * name `literature` (Requirement 11.5). No work at import time.
 */
import { randomUUID } from "node:crypto";

import { z } from "zod";

import type { InterruptsClient } from "../interviewer/interrupt-source";
import type { LiteratureInterruptRow } from "./interrupts";

// Single row type: defined in interrupts.ts, re-exported for callers of the source.
export type { LiteratureInterruptRow } from "./interrupts";

const TABLE = "interrupts";
const LITERATURE_STAGE = "literature";
const COLUMNS =
  "id, stage, question, options, answer, purpose, created_at, answered_at";

export interface LiteratureInterruptSource {
  /** Rows of `runId` whose stage is `literature`, ordered by created_at then id. */
  listLiteratureRows(runId: string): Promise<readonly LiteratureInterruptRow[]>;
}

const rowsSchema = z.array(
  z.object({
    id: z.string().min(1),
    stage: z.string(),
    question: z.string(),
    options: z.array(z.string()).nullable(),
    answer: z.unknown().optional(),
    purpose: z.string().nullable(),
    created_at: z.string(),
    answered_at: z.string().nullable(),
  }),
);

export class SupabaseLiteratureInterruptSource implements LiteratureInterruptSource {
  constructor(private readonly client: InterruptsClient) {}

  async listLiteratureRows(
    runId: string,
  ): Promise<readonly LiteratureInterruptRow[]> {
    const { data, error } = await this.client
      .from(TABLE)
      .select(COLUMNS)
      .eq("run_id", runId)
      .eq("stage", LITERATURE_STAGE)
      .order("created_at")
      .order("id");
    if (error !== null) {
      throw new Error(`Query on table ${TABLE} failed: ${error.message}`);
    }
    const parsed = rowsSchema.safeParse(data ?? []);
    if (!parsed.success) {
      throw new Error(
        `Malformed row from table ${TABLE}: ${parsed.error.message}`,
      );
    }
    return parsed.data.map((r) => ({
      id: r.id,
      stage: r.stage,
      question: r.question,
      options: r.options,
      answer: r.answer === undefined ? null : r.answer,
      purpose: r.purpose,
      createdAt: r.created_at,
      answeredAt: r.answered_at,
    }));
  }
}

/** In-memory source for tests; `open` appends a row the way `open_interrupt` does. */
export class MemoryLiteratureInterruptSource implements LiteratureInterruptSource {
  private readonly rows: { runId: string; row: LiteratureInterruptRow }[] = [];

  constructor(private readonly now: () => Date = () => new Date()) {}

  /** Appends an unanswered literature row and returns it. */
  open(
    runId: string,
    question: string,
    options: readonly string[] | null,
    purpose: string | null,
  ): LiteratureInterruptRow {
    const row: LiteratureInterruptRow = {
      id: randomUUID(),
      stage: LITERATURE_STAGE,
      question,
      options,
      answer: null,
      purpose,
      createdAt: this.now().toISOString(),
      answeredAt: null,
    };
    this.rows.push({ runId, row });
    return row;
  }

  /** Stores the answer of row `id`, as `answer_interrupt` does. */
  answer(id: string, answer: unknown): void {
    const entry = this.rows.find((r) => r.row.id === id);
    if (entry === undefined) {
      throw new Error(`No Interrupt_Row ${id} in the memory source.`);
    }
    entry.row = {
      ...entry.row,
      answer,
      answeredAt: this.now().toISOString(),
    };
  }

  async listLiteratureRows(
    runId: string,
  ): Promise<readonly LiteratureInterruptRow[]> {
    // Random ids carry no order; ties on createdAt keep insertion order
    // (Array.prototype.sort is stable).
    return this.rows
      .filter((r) => r.runId === runId)
      .map((r) => r.row)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
}
