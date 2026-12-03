// runSeed: read, plan, print, optionally write (catalog-respondent design "Seed writer and CLI").
import { planSeed, type SeedFailure, type SeedInput } from "./plan";
import type { SeedWriter } from "./writer";

export interface RunOptions {
  dir: string;
  confirmWrite: boolean;
  host: string;
}

export interface RunReport {
  printed: string[];
  written: string[];
  failures: SeedFailure[];
  exitCode: 0 | 1;
}

export interface RunDeps {
  readFiles(dir: string): SeedInput[];
  writer: SeedWriter;
  log(line: string): void;
}

export async function runSeed(opts: RunOptions, deps: RunDeps): Promise<RunReport> {
  const printed: string[] = [];
  const written: string[] = [];
  const out = (line: string) => {
    printed.push(line);
    deps.log(line);
  };

  const inputs = deps.readFiles(opts.dir);
  const existing = await deps.writer.existingDois();
  const local = opts.host === "127.0.0.1" || opts.host === "localhost";
  const plan = planSeed(inputs, existing, { local });

  if (!plan.ok) {
    for (const f of plan.failures) out(`${f.file}: ${f.path}: ${f.message}`);
    return { printed, written, failures: plan.failures, exitCode: 1 };
  }

  out(`host: ${opts.host}`);
  for (const a of plan.actions) out(`${a.action} ${a.doi} ${a.name} (${a.file})`);
  if (!opts.confirmWrite) {
    out("dry run: nothing written. Add --confirm-write to write.");
    return { printed, written, failures: [], exitCode: 0 };
  }

  out(`writing to host: ${opts.host}`);
  for (const a of plan.actions) {
    try {
      if (a.action === "insert") await deps.writer.insert(a.row);
      else await deps.writer.updateByDoi(a.row);
      written.push(a.doi);
    } catch (e) {
      out(`write failed for DOI ${a.doi}: ${e instanceof Error ? e.message : String(e)}`);
      out(`scales already written: ${written.length > 0 ? written.join(", ") : "none"}`);
      return { printed, written, failures: [], exitCode: 1 };
    }
  }
  return { printed, written, failures: [], exitCode: 0 };
}
