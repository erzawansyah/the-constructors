/**
 * SupabaseConversationSource (interviewer-agent design, "Real
 * Conversation_Source"). Reads the interviewer rows of one run from
 * `public.interrupts`. The only filter values are the run id and the stage
 * name `interviewer` (Requirement 2.19). No work at import time.
 */
import { z } from "zod";

import type { ConversationSource, InterruptRow } from "./interviewer";

const TABLE = "interrupts";
const INTERVIEWER_STAGE = "interviewer";
const COLUMNS =
  "id, stage, question, options, answer, purpose, created_at, answered_at";

/** Result of the query chain: awaiting it yields data or an error. */
export interface InterruptsQueryResult {
  data: unknown;
  error: { message: string } | null;
}

/** The part of a supabase-js query builder the source uses. */
export interface InterruptsQuery extends PromiseLike<InterruptsQueryResult> {
  eq(column: string, value: string): InterruptsQuery;
  order(column: string): InterruptsQuery;
}

/** The part of a supabase-js client the source uses. */
export interface InterruptsClient {
  from(relation: "interrupts"): {
    select(columns: string): InterruptsQuery;
  };
}

const rowSchema = z.object({
  id: z.string().min(1),
  stage: z.string(),
  question: z.string(),
  options: z.array(z.string()).nullable(),
  answer: z.unknown(),
  purpose: z.string().nullable(),
  created_at: z.string(),
  answered_at: z.string().nullable(),
});

const rowsSchema = z.array(rowSchema);

export class SupabaseConversationSource implements ConversationSource {
  private readonly client: InterruptsClient;

  constructor(client: InterruptsClient) {
    this.client = client;
  }

  async listInterviewerRows(runId: string): Promise<readonly InterruptRow[]> {
    const { data, error } = await this.client
      .from(TABLE)
      .select(COLUMNS)
      .eq("run_id", runId)
      .eq("stage", INTERVIEWER_STAGE)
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
