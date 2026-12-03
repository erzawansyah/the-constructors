// BILLABLE, owner-only entry: `npm run simulation:live -- --confirm-billable`.
// Without the flag this prints one line and exits before any config read.
// With it, the owner's persona model and the local R service rehearse the
// analysis on a six-item TEST ONLY pool held in memory. Nothing is written to
// Supabase. The Persona count follows `simulation.persona_multiplier` in the
// owner's config. No test imports this file. It does not import `server-only`.
export {};

const CONFIRM_FLAG = "--confirm-billable";

if (!process.argv.slice(2).includes(CONFIRM_FLAG)) {
  console.log(
    `Dry run. Nothing was called. This run is billable (real persona model calls) and calls the local R service; run it with ${CONFIRM_FLAG} to continue.`,
  );
  process.exit(2);
}

async function main(): Promise<number> {
  const { randomUUID } = await import("node:crypto");
  const { ConfigError, get } = await import("@/lib/config");
  const { createRClientFromEnv } = await import("@/lib/r-service");
  const { itemVersionSubject } = await import("../../pool/subjects");
  const { testLiteratureReport } =
    await import("../../item-writer/live/fixtures");
  const { structuralOutputSchema } = await import("../../structural/schemas");
  const { MemoryPoolStore, StoreSimPoolPort } = await import("../pool-port");
  const { MemorySimStore } = await import("../sim-store");
  const { MemorySink } = await import("../../trace/sink");
  const { buildStageModel } = await import("../../models/factory");
  const { loadPrompt } = await import("../../prompt-registry/registry");
  const { createSimulationCore, SimulationFailure } =
    await import("../rehearsal");
  const { rehearsalResultsSchema } = await import("../schemas");
  const { redactSecrets } = await import("../../smoke/plan");
  const { apiKeySecretsForRedaction } = await import("../../models/factory");

  const print = (text: string): void => {
    const secrets = apiKeySecretsForRedaction().map((e) => e.value);
    console.log(redactSecrets(text, secrets));
  };

  try {
    const runId = randomUUID();
    print(`Run id: ${runId}`);
    const label = get("copy", "labels.simulation");
    print(`Label: ${label}`);

    // TEST ONLY items: six obviously fake texts, three per dimension.
    const specs = [
      ["d1", "d1.i1", "TEST ONLY: I feel uneasy on Sunday evening about the week ahead."],
      ["d1", "d1.i1", "TEST ONLY: On Sunday I feel tense about the coming work week."],
      ["d1", "d1.i2", "TEST ONLY: I find it hard to stop thinking about work on Sunday."],
      ["d2", "d2.i1", "TEST ONLY: I doubt that I can handle my workload next week."],
      ["d2", "d2.i1", "TEST ONLY: I worry I will not cope with the demands of Monday."],
      ["d2", "d2.i1", "TEST ONLY: I expect the week ahead to be too much for me."],
    ] as const;
    const itemIds = specs.map((_, i) => `it-${i + 1}`);

    const poolStore = new MemoryPoolStore();
    await poolStore.append(
      runId,
      null,
      specs.map(([dimensionId, indicatorId, text], i) => {
        const payload = {
          itemId: `it-${i + 1}`,
          version: 1,
          text,
          dimensionId,
          indicatorId,
          direction: "aligned" as const,
          feature: "feeling" as const,
          context: "global" as const,
          origin: "ai_initial" as const,
          round: 0,
          basedOnVersion: null,
        };
        return {
          kind: "item_version" as const,
          subject: itemVersionSubject(payload),
          payload,
        };
      }),
    );

    const input = structuralOutputSchema.parse({
      report: testLiteratureReport("scientist"),
      responseFormat: {
        min_option: 1,
        max_option: 5,
        options: [
          { value: 1, label: "TEST ONLY: strongly disagree" },
          { value: 2, label: "TEST ONLY: disagree" },
          { value: 3, label: "TEST ONLY: neutral" },
          { value: 4, label: "TEST ONLY: agree" },
          { value: 5, label: "TEST ONLY: strongly agree" },
        ],
      },
      round: 0,
      selectedItemIds: itemIds,
      reserveItemIds: [],
      removed: { uva: [], bootega: [] },
      nmi: { initial: null, final: null },
      nmiDrop: false,
      embedding: { provider: "test-only", model: "test-only", dimensions: 1 },
      copyKeys: {
        label: "labels.structural_screening",
        statement: "statements.structural_screening",
      },
    });

    const store = new MemorySimStore();
    const core = createSimulationCore({
      buildModel: (config) => buildStageModel("persona_simulator", config),
      loadPrompt: (stage, config) =>
        loadPrompt(stage, config === undefined ? undefined : { config }),
      sink: new MemorySink(),
      store,
      pool: new StoreSimPoolPort(poolStore),
      rClient: createRClientFromEnv(),
    });
    const outcome = await core.run({ runId, input });
    const out = outcome.output;
    print(`Outcome: ${outcome.kind}${out.skipped ? " (skipped)" : ""}`);
    const r = out.rehearsal;
    if (r === null) return 0;
    print(`Rehearsal outcome: ${r.outcome}`);
    print(`Personas: ${r.personaCount}`);
    print(`Converged: ${String(r.converged)}`);
    print(
      `Loadings above zero: ${String(r.loadingsPositive)} of ${r.itemCount}`,
    );

    const row = await store.findRehearsal(runId, out.round);
    if (row !== null) {
      const results = rehearsalResultsSchema.parse(row.results);
      if (results.recovery !== null) {
        for (const item of results.recovery.items) {
          print(
            `Loading ${item.itemId} (${item.dimensionId}): ${String(item.loading)}`,
          );
        }
        for (const pair of results.recovery.pairs) {
          print(
            `Factor correlation ${pair.a} / ${pair.b}: planted ${pair.planted}, estimated ${String(pair.estimated)}`,
          );
        }
      } else if (results.cfa.status === "error") {
        print(`R message: ${results.cfa.message}`);
      }
    }
    print(
      `${label}: a technical rehearsal of the analysis code on simulated data. It is not evidence about real respondents.`,
    );
    return 0;
  } catch (error) {
    if (error instanceof ConfigError) {
      print(`Live simulation run stopped: ${error.message}`);
      return 3;
    }
    if (error instanceof SimulationFailure) {
      print(`Live simulation run stopped (${error.code}): ${error.message}`);
      return 3;
    }
    print(
      `Live simulation run failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }
}

main().then(
  (code) => {
    process.exitCode = code;
    process.exit();
  },
  (error: unknown) => {
    console.error(
      `Live simulation run setup failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
    process.exit();
  },
);
