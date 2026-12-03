/**
 * Catalog_Writer: the only catalog write path of the Literature_Stage
 * (Requirements 9.1, 9.3, 9.4, 9.6, 9.7, 9.9).
 *
 * `SupabaseCatalogWriter` calls the `upsert_external_scale` RPC. The memory
 * writer mirrors the RPC for tests and the live script. No network or
 * environment access at import time; the client is passed in.
 */
import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { normalizeDoi } from "./doi";

export interface CatalogEntryInput {
  readonly runId: string;
  /** Existing_Scale_Entry name. */
  readonly name: string;
  /** Existing_Scale_Entry constructMeasured. */
  readonly constructName: string;
  /** formatCitationText of the presenting Work. */
  readonly citation: string;
  /** DOI_Status `verified` only. */
  readonly normalizedDoi: string;
  /** ISO time of the Crossref `ok` call. */
  readonly verifiedAt: string;
}

export interface CatalogWriter {
  /** Returns the id of the new or existing external scale with this Normalized_DOI. */
  upsertExternalScale(input: CatalogEntryInput): Promise<string>;
}

const RPC = "upsert_external_scale";
const TABLE = "public.scales";

/** The slice of the supabase-js client the writer uses. */
export type CatalogWriterClient = Pick<SupabaseClient, "rpc">;

export class SupabaseCatalogWriter implements CatalogWriter {
  constructor(private readonly client: CatalogWriterClient) {}

  async upsertExternalScale(input: CatalogEntryInput): Promise<string> {
    const { data, error } = await this.client.rpc(RPC, {
      p_run_id: input.runId,
      p_name: input.name,
      p_construct_name: input.constructName,
      p_citation: input.citation,
      p_doi: input.normalizedDoi,
      p_verified_at: input.verifiedAt,
    });
    if (error) {
      throw new Error(
        `Writing ${TABLE} through rpc ${RPC} failed for DOI ${input.normalizedDoi}: ${error.message}`,
      );
    }
    if (typeof data !== "string" || data.length === 0) {
      throw new Error(
        `Rpc ${RPC} on ${TABLE} returned no scale id for DOI ${input.normalizedDoi}.`,
      );
    }
    return data;
  }
}

/** An external row as the RPC creates it. */
export interface MemoryCatalogRow {
  readonly id: string;
  readonly source_type: "external";
  readonly status: "draft";
  readonly name: string;
  readonly construct_name: string;
  readonly data_policy: "research";
  readonly items: readonly never[];
  readonly citation: string;
  readonly doi: string;
  readonly license_status: "unknown";
  /** JSON text with exactly kind, source, doi, verified_at, run_id. */
  readonly verification_note: string;
  readonly pipeline_run_id: string;
}

export class MemoryCatalogWriter implements CatalogWriter {
  private readonly byDoi = new Map<string, MemoryCatalogRow>();

  async upsertExternalScale(input: CatalogEntryInput): Promise<string> {
    const fields: Record<string, string> = {
      runId: input.runId,
      name: input.name,
      constructName: input.constructName,
      citation: input.citation,
      normalizedDoi: input.normalizedDoi,
      verifiedAt: input.verifiedAt,
    };
    for (const [key, value] of Object.entries(fields)) {
      if (typeof value !== "string") {
        throw new Error(`${RPC} on ${TABLE}: every parameter is required (${key}).`);
      }
    }
    if (normalizeDoi(input.normalizedDoi) !== input.normalizedDoi) {
      throw new Error(
        `${TABLE} check scales_external_doi_normalized: DOI ${input.normalizedDoi} is not in Normalized_DOI form.`,
      );
    }
    const verifiedAt = new Date(input.verifiedAt);
    if (Number.isNaN(verifiedAt.getTime())) {
      throw new Error(`${RPC} on ${TABLE}: verifiedAt is not a timestamp.`);
    }
    const existing = this.byDoi.get(input.normalizedDoi);
    if (existing !== undefined) return existing.id;
    const row: MemoryCatalogRow = {
      id: randomUUID(),
      source_type: "external",
      status: "draft",
      name: input.name,
      construct_name: input.constructName,
      data_policy: "research",
      items: [],
      citation: input.citation,
      doi: input.normalizedDoi,
      license_status: "unknown",
      verification_note: JSON.stringify({
        kind: "doi_verification",
        source: "crossref",
        doi: input.normalizedDoi,
        verified_at: verifiedAt.toISOString(),
        run_id: input.runId,
      }),
      pipeline_run_id: input.runId,
    };
    this.byDoi.set(input.normalizedDoi, row);
    return row.id;
  }

  /** External rows held, in insertion order. */
  rows(): readonly MemoryCatalogRow[] {
    return [...this.byDoi.values()];
  }
}
