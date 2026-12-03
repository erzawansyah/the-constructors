/**
 * SimStore: persistence of simulated data (design SC-SIM1). Writes only the
 * `sim_*` tables; simulated data never reaches the tables that hold real
 * respondent data, counts or feedback.
 *
 * Idempotency: persona (run, index), response (persona) and rehearsal
 * (run, round) are unique. A unique violation is read back as the existing
 * row; there is no retry loop. No `server-only` import: the worker loads this.
 * The Supabase client is passed in; nothing is created at import time.
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

export interface SimPersonaRow {
  id: string;
  index: number;
  latent: Record<string, number>;
}

export interface SimResponseRow {
  personaId: string;
  answers: Record<string, number>;
}

export interface SimStore {
  listPersonas(runId: string): Promise<SimPersonaRow[]>;
  /**
   * Returns the id. `latentParams` must be an object holding `latent` (dimension id to
   * number); it is stored as given. An existing (run, index) row is returned unchanged.
   */
  insertPersona(
    runId: string,
    p: { index: number; seed: number; latentParams: unknown },
  ): Promise<string>;
  listResponses(runId: string): Promise<SimResponseRow[]>;
  /** A second insert for the same persona keeps the stored row. */
  insertResponse(
    runId: string,
    personaId: string,
    answers: Record<string, number>,
    dimensionScores: Record<string, number>,
  ): Promise<void>;
  findRehearsal(
    runId: string,
    round: number,
  ): Promise<{ id: string; results: unknown } | null>;
  /** A second insert for the same (run, round) returns the stored id. */
  insertRehearsal(
    runId: string,
    row: {
      round: number;
      labelText: string;
      configHash: string;
      results: unknown;
    },
  ): Promise<string>;
}

const latentParamsSchema = z.looseObject({
  latent: z.record(z.string(), z.number()),
});
const numberRecordSchema = z.record(z.string(), z.number());

function parseLatent(raw: unknown, what: string): Record<string, number> {
  const parsed = latentParamsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `${what}: latent_params must be an object with a numeric "latent" record: ${parsed.error.message}`,
    );
  }
  return parsed.data.latent;
}

function parseAnswers(raw: unknown, what: string): Record<string, number> {
  const parsed = numberRecordSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `${what}: answers must be a numeric record: ${parsed.error.message}`,
    );
  }
  return parsed.data;
}

/** Same uniqueness rules as the migration, in memory. */
export class MemorySimStore implements SimStore {
  private readonly personas: {
    id: string;
    runId: string;
    index: number;
    seed: number;
    latentParams: unknown;
  }[] = [];
  private readonly responses: {
    runId: string;
    personaId: string;
    answers: Record<string, number>;
    dimensionScores: Record<string, number>;
  }[] = [];
  private readonly rehearsals: {
    id: string;
    runId: string;
    round: number;
    labelText: string;
    configHash: string;
    results: unknown;
  }[] = [];
  private counter = 0;

  private nextId(prefix: string): string {
    this.counter += 1;
    return `${prefix}-${this.counter}`;
  }

  async listPersonas(runId: string): Promise<SimPersonaRow[]> {
    return this.personas
      .filter((p) => p.runId === runId)
      .sort((a, b) => a.index - b.index)
      .map((p) => ({
        id: p.id,
        index: p.index,
        latent: parseLatent(p.latentParams, `Persona ${p.id}`),
      }));
  }

  async insertPersona(
    runId: string,
    p: { index: number; seed: number; latentParams: unknown },
  ): Promise<string> {
    const existing = this.personas.find(
      (r) => r.runId === runId && r.index === p.index,
    );
    if (existing !== undefined) return existing.id;
    parseLatent(p.latentParams, `Persona ${p.index}`);
    const id = this.nextId("persona");
    this.personas.push({
      id,
      runId,
      index: p.index,
      seed: p.seed,
      latentParams: p.latentParams,
    });
    return id;
  }

  async listResponses(runId: string): Promise<SimResponseRow[]> {
    return this.responses
      .filter((r) => r.runId === runId)
      .map((r) => ({ personaId: r.personaId, answers: { ...r.answers } }));
  }

  async insertResponse(
    runId: string,
    personaId: string,
    answers: Record<string, number>,
    dimensionScores: Record<string, number>,
  ): Promise<void> {
    if (!this.personas.some((p) => p.id === personaId && p.runId === runId)) {
      throw new Error(`Persona ${personaId} does not belong to run ${runId}`);
    }
    if (this.responses.some((r) => r.personaId === personaId)) return;
    this.responses.push({
      runId,
      personaId,
      answers: { ...answers },
      dimensionScores: { ...dimensionScores },
    });
  }

  async findRehearsal(
    runId: string,
    round: number,
  ): Promise<{ id: string; results: unknown } | null> {
    const r = this.rehearsals.find(
      (x) => x.runId === runId && x.round === round,
    );
    return r === undefined ? null : { id: r.id, results: r.results };
  }

  async insertRehearsal(
    runId: string,
    row: {
      round: number;
      labelText: string;
      configHash: string;
      results: unknown;
    },
  ): Promise<string> {
    const existing = this.rehearsals.find(
      (x) => x.runId === runId && x.round === row.round,
    );
    if (existing !== undefined) return existing.id;
    // simulationOutputSchema requires a UUID for rehearsalId.
    const id = randomUUID();
    this.rehearsals.push({ id, runId, ...row });
    return id;
  }
}

const UNIQUE_VIOLATION = "23505";

/** The slice of the supabase-js client the store uses. */
export type SimStoreClient = Pick<SupabaseClient, "from">;

const idRowSchema = z.object({ id: z.string().min(1) });
const personaRowSchema = z.object({
  id: z.string().min(1),
  persona_index: z.number().int().nullable(),
  latent_params: z.unknown(),
});
const responseRowSchema = z.object({
  persona_id: z.string().min(1),
  answers: z.unknown(),
});
const rehearsalRowSchema = z.object({
  id: z.string().min(1),
  results: z.unknown(),
});

/** Supabase twin; pass the service-role client (`createServiceRoleClient()`). */
export class SupabaseSimStore implements SimStore {
  constructor(private readonly client: SimStoreClient) {}

  async listPersonas(runId: string): Promise<SimPersonaRow[]> {
    const { data, error } = await this.client
      .from("sim_personas")
      .select("id, persona_index, latent_params")
      .eq("run_id", runId)
      .order("persona_index", { ascending: true });
    if (error) throw new Error(`Reading sim_personas failed: ${error.message}`);
    return (data ?? []).map((raw) => {
      const r = personaRowSchema.parse(raw);
      if (r.persona_index === null) {
        throw new Error(`sim_personas row ${r.id} has no persona_index`);
      }
      return {
        id: r.id,
        index: r.persona_index,
        latent: parseLatent(r.latent_params, `sim_personas row ${r.id}`),
      };
    });
  }

  async insertPersona(
    runId: string,
    p: { index: number; seed: number; latentParams: unknown },
  ): Promise<string> {
    parseLatent(p.latentParams, `Persona ${p.index}`);
    const { data, error } = await this.client
      .from("sim_personas")
      .insert({
        run_id: runId,
        persona_index: p.index,
        sampling_seed: p.seed,
        latent_params: p.latentParams,
      })
      .select("id")
      .single();
    if (error) {
      if (error.code === UNIQUE_VIOLATION) {
        const { data: found, error: readError } = await this.client
          .from("sim_personas")
          .select("id")
          .eq("run_id", runId)
          .eq("persona_index", p.index)
          .maybeSingle();
        if (readError) {
          throw new Error(`Reading sim_personas failed: ${readError.message}`);
        }
        if (found === null) {
          throw new Error(
            `sim_personas unique violation for run ${runId} index ${p.index}, but no row was found`,
          );
        }
        return idRowSchema.parse(found).id;
      }
      throw new Error(`Writing sim_personas failed: ${error.message}`);
    }
    return idRowSchema.parse(data).id;
  }

  async listResponses(runId: string): Promise<SimResponseRow[]> {
    const { data, error } = await this.client
      .from("sim_responses")
      .select("persona_id, answers")
      .eq("run_id", runId);
    if (error)
      throw new Error(`Reading sim_responses failed: ${error.message}`);
    return (data ?? []).map((raw) => {
      const r = responseRowSchema.parse(raw);
      return {
        personaId: r.persona_id,
        answers: parseAnswers(
          r.answers,
          `sim_responses row of ${r.persona_id}`,
        ),
      };
    });
  }

  async insertResponse(
    runId: string,
    personaId: string,
    answers: Record<string, number>,
    dimensionScores: Record<string, number>,
  ): Promise<void> {
    const { error } = await this.client.from("sim_responses").insert({
      run_id: runId,
      persona_id: personaId,
      answers,
      dimension_scores: dimensionScores,
    });
    // A stored response for this persona stays as it is.
    if (error && error.code !== UNIQUE_VIOLATION) {
      throw new Error(`Writing sim_responses failed: ${error.message}`);
    }
  }

  async findRehearsal(
    runId: string,
    round: number,
  ): Promise<{ id: string; results: unknown } | null> {
    const { data, error } = await this.client
      .from("sim_cfa_rehearsals")
      .select("id, results")
      .eq("run_id", runId)
      .eq("round", round)
      .maybeSingle();
    if (error) {
      throw new Error(`Reading sim_cfa_rehearsals failed: ${error.message}`);
    }
    if (data === null) return null;
    const r = rehearsalRowSchema.parse(data);
    return { id: r.id, results: r.results };
  }

  async insertRehearsal(
    runId: string,
    row: {
      round: number;
      labelText: string;
      configHash: string;
      results: unknown;
    },
  ): Promise<string> {
    const { data, error } = await this.client
      .from("sim_cfa_rehearsals")
      .insert({
        run_id: runId,
        round: row.round,
        label_text: row.labelText,
        config_hash: row.configHash,
        results: row.results,
      })
      .select("id")
      .single();
    if (error) {
      if (error.code === UNIQUE_VIOLATION) {
        const existing = await this.findRehearsal(runId, row.round);
        if (existing === null) {
          throw new Error(
            `sim_cfa_rehearsals unique violation for run ${runId} round ${row.round}, but no row was found`,
          );
        }
        return existing.id;
      }
      throw new Error(`Writing sim_cfa_rehearsals failed: ${error.message}`);
    }
    return idRowSchema.parse(data).id;
  }
}
