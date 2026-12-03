// Seed writers (catalog-respondent design "Seed writer and CLI").
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SeedRow } from "./plan";

export interface SeedWriter {
  /** Normalized DOIs of every external scale. */
  existingDois(): Promise<ReadonlySet<string>>;
  insert(row: SeedRow): Promise<void>;
  updateByDoi(row: SeedRow): Promise<void>;
}

export class SupabaseSeedWriter implements SeedWriter {
  constructor(private readonly client: Pick<SupabaseClient, "from">) {}

  async existingDois(): Promise<ReadonlySet<string>> {
    const { data, error } = await this.client
      .from("scales")
      .select("doi")
      .eq("source_type", "external")
      .not("doi", "is", null);
    if (error) throw new Error(`reading existing DOIs from table scales failed: ${error.message}`);
    return new Set((data ?? []).map((r: { doi: string }) => r.doi));
  }

  async insert(row: SeedRow): Promise<void> {
    const { error } = await this.client.from("scales").insert(row);
    if (error) throw new Error(`insert into table scales failed for DOI ${row.doi}: ${error.message}`);
  }

  async updateByDoi(row: SeedRow): Promise<void> {
    const { error } = await this.client
      .from("scales")
      .update(row)
      .eq("source_type", "external")
      .eq("doi", row.doi);
    if (error) throw new Error(`update of table scales failed for DOI ${row.doi}: ${error.message}`);
  }
}

/** In-memory writer for tests. Enforces unique DOI like the database index. */
export class MemorySeedWriter implements SeedWriter {
  private readonly store = new Map<string, SeedRow>();

  constructor(private readonly failOnDoi: string | null = null) {}

  rows(): SeedRow[] {
    return [...this.store.values()];
  }

  async existingDois(): Promise<ReadonlySet<string>> {
    return new Set(this.store.keys());
  }

  async insert(row: SeedRow): Promise<void> {
    if (row.doi === this.failOnDoi) throw new Error(`insert failed for DOI ${row.doi}`);
    if (this.store.has(row.doi)) throw new Error(`duplicate DOI ${row.doi}`);
    this.store.set(row.doi, row);
  }

  async updateByDoi(row: SeedRow): Promise<void> {
    if (row.doi === this.failOnDoi) throw new Error(`update failed for DOI ${row.doi}`);
    if (!this.store.has(row.doi)) throw new Error(`no row for DOI ${row.doi}`);
    this.store.set(row.doi, row);
  }
}
