// BILLABLE, owner-only entry: `npm run structural:live -- --confirm-billable`.
// Without the flag this prints one line and exits before any config read.
// With it, the owner's embedding model and the local R service screen a
// twelve-item TEST ONLY pool held in memory. Nothing is written to Supabase.
// No test imports this file. It does not import `server-only`.
export {};

const CONFIRM_FLAG = "--confirm-billable";

if (!process.argv.slice(2).includes(CONFIRM_FLAG)) {
  console.log(
    `Dry run. Nothing was called. This run is billable (real embedding calls) and calls the local R service; run it with ${CONFIRM_FLAG} to continue.`,
  );
  process.exit(2);
}

async function main(): Promise<number> {
  const { randomUUID } = await import("node:crypto");
  const { ConfigError } = await import("@/lib/config");
  const { createEmbeddingClient } = await import("@/lib/embeddings/client");
  const { createRClientFromEnv } = await import("@/lib/r-service");
  const { MemoryDroppedItemWriter } = await import("../../pool/dropped-writer");
  const { itemVersionSubject } = await import("../../pool/subjects");
  const { contentPanelOutputSchema } =
    await import("../../content-panel/schemas");
  const { testLiteratureReport } =
    await import("../../item-writer/live/fixtures");
  const { MemoryStructuralPoolPort, applyCoverageAnswer, planCoverage } =
    await import("../pool-port");
  const { createStructuralCore } = await import("../screening");
  const { resultSubject, structuralResultPayloadSchema } =
    await import("../schemas");
  const { redactSecrets } = await import("../../smoke/plan");
  const { apiKeySecretsForRedaction } = await import("../../models/factory");

  const print = (text: string): void => {
    const secrets = apiKeySecretsForRedaction().map((e) => e.value);
    console.log(redactSecrets(text, secrets));
  };

  try {
    const runId = randomUUID();
    print(`Run id: ${runId}`);
    // TEST ONLY items: twelve obviously fake texts. it-2 and it-3 are a
    // planted near-duplicate pair, so UVA has something to find.
    const specs = [
      [
        "d1",
        "d1.i1",
        "TEST ONLY: I feel uneasy on Sunday evening about the week ahead.",
      ],
      [
        "d1",
        "d1.i1",
        "TEST ONLY: On Sunday I feel tense about the coming work week.",
      ],
      [
        "d1",
        "d1.i1",
        "TEST ONLY: On Sundays I feel tense about the coming work week.",
      ],
      ["d1", "d1.i2", "TEST ONLY: I check work messages during my Sunday."],
      [
        "d1",
        "d1.i2",
        "TEST ONLY: Thoughts about my job intrude on my Sunday afternoon.",
      ],
      [
        "d1",
        "d1.i2",
        "TEST ONLY: I find it hard to stop thinking about work on Sunday.",
      ],
      [
        "d2",
        "d2.i1",
        "TEST ONLY: I expect to struggle with what the week will bring.",
      ],
      [
        "d2",
        "d2.i1",
        "TEST ONLY: I doubt that I can handle my workload next week.",
      ],
      [
        "d2",
        "d2.i1",
        "TEST ONLY: I worry I will not cope with the demands of Monday.",
      ],
      [
        "d2",
        "d2.i1",
        "TEST ONLY: I am unsure I can keep up with the coming week.",
      ],
      [
        "d2",
        "d2.i1",
        "TEST ONLY: I expect the week ahead to be too much for me.",
      ],
      [
        "d2",
        "d2.i1",
        "TEST ONLY: I do not trust myself to manage the week ahead.",
      ],
    ] as const;
    const itemIds = specs.map((_, i) => `it-${i + 1}`);

    const pool = new MemoryStructuralPoolPort();
    await pool.memoryStore.append(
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

    const input = contentPanelOutputSchema.parse({
      report: testLiteratureReport("scientist"),
      responseFormat: {
        min_option: 1,
        max_option: 2,
        options: [
          { value: 1, label: "TEST ONLY: disagree" },
          { value: 2, label: "TEST ONLY: agree" },
        ],
      },
      round: 0,
      activeItemIds: itemIds,
      droppedItemIds: [],
      panel: [
        { judgeId: "judge_1", vendor: "test-only", modelId: "test-only" },
      ],
      uncertainRule: "count_as_not_relevant",
      attainableICviValues: [],
      revisionRoundsUsed: 0,
      sCviAve: null,
      sCviMeetsThreshold: null,
      items: [],
      copyKeys: {
        label: "labels.llm_content_screening",
        statement: "statements.llm_judges",
      },
    });

    const core = createStructuralCore({
      pool,
      dropped: new MemoryDroppedItemWriter(),
      // Fake ports: no Supabase row, no answered question.
      decisions: { writeCommitteeOnce: () => Promise.resolve() },
      interrupts: { latestAnswered: () => Promise.resolve(null) },
      embeddings: createEmbeddingClient(),
      rClient: createRClientFromEnv(),
      planCoverage,
      applyCoverageAnswer,
    });
    const outcome = await core.run({
      runId,
      creatorRole: "scientist",
      input,
      resumeState: { loopRound: 0 },
    });
    print(`Outcome: ${outcome.kind}`);
    if (outcome.kind === "ask") {
      print(`Question: ${outcome.question}`);
      print(`Options: ${JSON.stringify(outcome.options)}`);
    }

    const stored = await pool.findEntry(
      runId,
      "structural_result",
      resultSubject(0),
    );
    if (stored !== null) {
      const result = structuralResultPayloadSchema.parse(stored);
      const ega = result.response;
      print(
        `Embedding: ${result.embedding.provider} / ${result.embedding.model}, ${result.embedding.dimensions} dimensions, ${result.embedding.batchCount} batch(es), ${result.embedding.latencyMs} ms`,
      );
      print(`R call: ${result.rCall.durationMs} ms`);
      for (const id of ega.uva.removed_items) {
        const s = ega.uva.removed_wto_scores[id];
        print(
          `UVA removed ${id}: wTO ${String(s?.wto ?? null)}, redundant with ${String(s?.redundant_with ?? null)}`,
        );
      }
      for (const id of ega.bootega.removed_items) {
        print(
          `bootEGA removed ${id}: stability ${String(ega.bootega.removed_stability_scores[id] ?? null)}`,
        );
      }
      print(
        `NMI: initial ${String(ega.nmi.initial)}, final ${String(ega.nmi.final)}`,
      );
    }
    if (outcome.kind === "completed") {
      const out = outcome.output;
      print(`Selected: ${out.selectedItemIds.join(", ")}`);
      print(`Reserve: ${out.reserveItemIds.join(", ")}`);
      print(`NMI drop: ${String(out.nmiDrop)}`);
    }
    return 0;
  } catch (error) {
    if (error instanceof ConfigError) {
      print(`Live structural run stopped: ${error.message}`);
      return 3;
    }
    print(
      `Live structural run failed: ${error instanceof Error ? error.message : String(error)}`,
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
      `Live structural run setup failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
    process.exit();
  },
);
