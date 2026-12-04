// Owner script: `npm run report:backfill -- <runId>`.
// Rebuilds the reporter output of a succeeded run from the stored simulation
// output (no model call) and writes it to metrics.output of the reporter row.
// The report is regenerated now, so its timestamp is the backfill time.
// Thin wrapper: all decisions live in src/agents/reporter/backfill.ts.
// No test imports this file.
export {};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function main(): Promise<number> {
  const runId = process.argv[2];
  if (runId === undefined || !UUID.test(runId)) {
    console.error("Usage: npm run report:backfill -- <runId>  (runId must be a UUID)");
    return 2;
  }
  try {
    const { backfillReporterOutput, describeBackfillResult } = await import(
      "@/agents/reporter/backfill"
    );
    const { createSupabaseBackfillDeps } = await import(
      "@/agents/reporter/backfill-deps"
    );
    const result = await backfillReporterOutput(createSupabaseBackfillDeps(), runId);
    console.log(describeBackfillResult(result));
    return result.kind === "written" ? 0 : 1;
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    console.error(`Backfill failed: ${text.split("\n")[0]}`);
    return 1;
  }
}

main().then((code) => {
  process.exitCode = code;
  process.exit();
});
