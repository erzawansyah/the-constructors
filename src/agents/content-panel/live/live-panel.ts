// BILLABLE, owner-only entry: `npm run panel:live -- --confirm-billable`.
// Without the flag this prints one line and exits before any config read or
// model build. With it, the owner's real Panel rates a four-item TEST ONLY
// pool held in memory. Nothing is written to Supabase. No test imports this file.
export {};

const CONFIRM_FLAG = "--confirm-billable";

if (!process.argv.slice(2).includes(CONFIRM_FLAG)) {
  console.log(
    `Dry run. Nothing was called. This run is billable (real Panel model calls); run it with ${CONFIRM_FLAG} to continue.`,
  );
  process.exit(2);
}

async function main(): Promise<number> {
  const { randomUUID } = await import("node:crypto");
  const { ConfigError } = await import("@/lib/config");
  const { MemoryDroppedItemWriter } = await import("../../pool/dropped-writer");
  const { MemoryPoolStore } = await import("../../pool/pool-store");
  const { itemVersionSubject } = await import("../../pool/subjects");
  const { MemorySink } = await import("../../trace/sink");
  const { testLiteratureReport } =
    await import("../../item-writer/live/fixtures");
  const { createContentPanelCore } = await import("../panel");
  const { MemoryPanelPoolPort } = await import("../pool-port");
  const { createRealContentPanelDeps } = await import("../real-deps");
  const { verdictSubject } = await import("../schemas");
  const { languageReviewOutputSchema } =
    await import("../../language-reviewer/schemas");
  const { redactSecrets } = await import("../../smoke/plan");
  const { apiKeySecretsForRedaction } = await import("../../models/factory");

  const print = (text: string): void => {
    const secrets = apiKeySecretsForRedaction().map((e) => e.value);
    console.log(redactSecrets(text, secrets));
  };

  try {
    const runId = randomUUID();
    print(`Run id: ${runId}`);
    // TEST ONLY items: four obviously fake texts.
    const specs = [
      {
        text: "TEST ONLY: item alpha about the first indicator.",
        dimensionId: "d1",
        indicatorId: "d1.i1",
        feature: "feeling",
      },
      {
        text: "TEST ONLY: item beta about the second indicator.",
        dimensionId: "d1",
        indicatorId: "d1.i2",
        feature: "behaviour",
      },
      {
        text: "TEST ONLY: item gamma about the third indicator.",
        dimensionId: "d2",
        indicatorId: "d2.i1",
        feature: "self_belief",
      },
      {
        text: "TEST ONLY: item delta about the third indicator.",
        dimensionId: "d2",
        indicatorId: "d2.i1",
        feature: "feeling",
      },
    ] as const;
    const store = new MemoryPoolStore();
    await store.append(
      runId,
      null,
      specs.map((spec, i) => {
        const payload = {
          itemId: `it-${i + 1}`,
          version: 1,
          ...spec,
          direction: "aligned" as const,
          context: "global" as const,
          origin: "ai_initial" as const,
          round: 1,
          basedOnVersion: null,
        };
        return {
          kind: "item_version" as const,
          subject: itemVersionSubject(payload),
          payload,
        };
      }),
    );
    const input = languageReviewOutputSchema.parse({
      report: testLiteratureReport("scientist"),
      responseFormat: {
        min_option: 1,
        max_option: 2,
        options: [
          { value: 1, label: "TEST ONLY: disagree" },
          { value: 2, label: "TEST ONLY: agree" },
        ],
      },
      plan: {
        dimensions: [
          {
            dimensionId: "d1",
            poolTarget: 2,
            indicators: [
              { indicatorId: "d1.i1", count: 1 },
              { indicatorId: "d1.i2", count: 1 },
            ],
          },
          {
            dimensionId: "d2",
            poolTarget: 2,
            indicators: [{ indicatorId: "d2.i1", count: 2 }],
          },
        ],
        total: 4,
      },
      round: 1,
      activeItemIds: ["it-1", "it-2", "it-3", "it-4"],
      reviewedItemIds: ["it-1", "it-2", "it-3", "it-4"],
      droppedItemIds: [],
      metrics: {
        decisions: 0,
        reused: 0,
        uncertain: 0,
        quotes: 0,
        skippedAfterDrop: 0,
      },
    });

    const sink = new MemorySink();
    const real = createRealContentPanelDeps({
      sink,
      pool: store,
      dropped: new MemoryDroppedItemWriter(),
      // Fake ports: no Supabase row, no answered question.
      decisions: { writeCommitteeOnce: () => Promise.resolve() },
      interrupts: { latestAnswered: () => Promise.resolve(null) },
    });
    const pool = new MemoryPanelPoolPort(store);
    const core = createContentPanelCore({ ...real, pool });
    const outcome = await core.run({
      runId,
      creatorRole: "scientist",
      input,
      resumeState: { loopRound: 0 },
    });
    print(`Outcome: ${outcome.kind}`);
    const loaded = await pool.load(runId);
    for (const id of ["it-1", "it-2", "it-3", "it-4"]) {
      const v = loaded.ratings[verdictSubject(id, 1)];
      if (v !== undefined) {
        print(
          `${id}: I-CVI ${String(v.iCvi)}, k* ${String(v.kappaStar)}, a ${String(v.a)}, n ${String(v.n)}, uncertain ${String(v.uncertain)}, verdict ${String(v.verdict)}, failed ${JSON.stringify(v.failed)}`,
        );
      }
    }
    if (outcome.kind === "completed") {
      print(`S-CVI/Ave: ${String(outcome.output.sCviAve)}`);
    }
    print("\nTrace_Records:");
    for (const record of sink.records()) print(JSON.stringify(record));
    return 0;
  } catch (error) {
    if (error instanceof ConfigError) {
      print(`Live panel run stopped: ${error.message}`);
      return 3;
    }
    print(
      `Live panel run failed: ${error instanceof Error ? error.message : String(error)}`,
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
      `Live panel run setup failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
    process.exit();
  },
);
