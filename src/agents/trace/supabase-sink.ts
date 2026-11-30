/**
 * SupabaseSink: writes one `agent_calls` row per Trace_Record (agent-foundation
 * design, "Trace record and sinks"; Requirements 8.3 to 8.8, 15.1 to 15.3).
 *
 * The client is injected by the caller. This module imports no service-role
 * module, no `server-only` and reads no environment variable.
 */
import { toAgentCallRow, SupabaseSinkError, type AgentCallRow } from "./row";
import type { TraceRecord } from "./record";
import { validateTraceRecord, type TraceSink } from "./sink";

export { SupabaseSinkError };
export type { AgentCallRow };

/** The part of a supabase-js client the sink uses. */
export interface AgentCallsClient {
  from(relation: "agent_calls"): {
    insert(row: AgentCallRow): PromiseLike<{ error: { message: string } | null }>;
  };
}

export class SupabaseSink implements TraceSink {
  private readonly client: AgentCallsClient;

  constructor(client: AgentCallsClient) {
    this.client = client;
  }

  async write(record: TraceRecord): Promise<void> {
    validateTraceRecord(record);
    const row = toAgentCallRow(record);
    const { error } = await this.client.from("agent_calls").insert(row);
    if (error !== null) {
      throw new SupabaseSinkError(`Insert into agent_calls failed: ${error.message}`);
    }
  }
}
