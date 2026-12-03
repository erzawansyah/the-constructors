// CLI for the catalog seed. Only file of this folder with side effects; tests do not import it.
// Dry run unless --confirm-write is given. Run by the owner (catalog-respondent task 13).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkPublicEnv } from "@/lib/supabase/env";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import type { SeedInput } from "./plan";
import { runSeed } from "./run";
import { SupabaseSeedWriter } from "./writer";

function readFiles(dir: string): SeedInput[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .map((e) => e.name)
    .sort()
    .map((file) => {
      const text = readFileSync(join(dir, file), "utf8");
      try {
        return { file, raw: JSON.parse(text) as unknown };
      } catch (e) {
        return { file, raw: { __invalid_json: e instanceof Error ? e.message : String(e) } };
      }
    });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const confirmWrite = args.includes("--confirm-write");
  const dirIdx = args.indexOf("--dir");
  const dir = dirIdx >= 0 && args[dirIdx + 1] ? (args[dirIdx + 1] as string) : "catalog-seed";
  const host = new URL(checkPublicEnv().url).hostname;
  const writer = new SupabaseSeedWriter(createServiceRoleClient());
  const report = await runSeed({ dir, confirmWrite, host }, { readFiles, writer, log: (l) => console.log(l) });
  process.exitCode = report.exitCode;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});
