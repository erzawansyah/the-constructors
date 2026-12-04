// BILLABLE, owner-only entry:
//   npm run structural:live -- --confirm-billable [--dump-ega <path>]
// Without --confirm-billable this prints one line and exits before any config
// read (--dump-ega is then ignored). With it, the owner's embedding model and
// the local R service screen a twelve-item TEST ONLY pool held in memory.
// Nothing is written to Supabase.
// --dump-ega <path> (or --dump-ega=<path>), off by default: writes the exact
// /ega request body (embeddings, item_ids, intended_dimensions, config) as
// JSON to <path> just before the R call, to reproduce a failure in R. Only
// that one file is written; its directory is created with mkdir -p. The body
// holds embedding vectors and config values only, no secrets.
// No test imports this file. It does not import `server-only`.
export {};

const CONFIRM_FLAG = "--confirm-billable";
const DUMP_FLAG = "--dump-ega";

const cliArgs = process.argv.slice(2);

if (!cliArgs.includes(CONFIRM_FLAG)) {
  console.log(
    `Dry run. Nothing was called. This run is billable (real embedding calls) and calls the local R service; run it with ${CONFIRM_FLAG} to continue.`,
  );
  process.exit(2);
}

/** Returns the dump path, null when the option is absent; exits with one line when the path is missing. */
function parseDumpPath(args: readonly string[]): string | null {
  let found: string | null = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] as string;
    let value: string | undefined;
    if (arg === DUMP_FLAG) {
      value = args[i + 1];
      i += 1;
    } else if (arg.startsWith(`${DUMP_FLAG}=`)) {
      value = arg.slice(DUMP_FLAG.length + 1);
    } else {
      continue;
    }
    if (value === undefined || value.trim() === "" || value.startsWith("--")) {
      console.log(
        `${DUMP_FLAG} needs a file path, e.g. ${DUMP_FLAG} /tmp/ega-request.json. Nothing was called.`,
      );
      process.exit(2);
    }
    found = value;
  }
  return found;
}

const dumpPath = parseDumpPath(cliArgs);

async function main(): Promise<number> {
  const { randomUUID } = await import("node:crypto");
  const { ConfigError } = await import("@/lib/config");
  const { createEmbeddingClient } = await import("@/lib/embeddings/client");
  const { createRClientFromEnv, RServiceError } =
    await import("@/lib/r-service");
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

  const { mkdir, writeFile } = await import("node:fs/promises");
  const { dirname, resolve } = await import("node:path");
  type RClientType = ReturnType<typeof createRClientFromEnv>;

  // Thin wrapper: on the ega call it writes the request the client receives,
  // then forwards the same object and returns the response untouched.
  const recordingRClient = (inner: RClientType): RClientType => {
    if (dumpPath === null) return inner;
    const target = resolve(dumpPath);
    return {
      health: () => inner.health(),
      cfa: (req) => inner.cfa(req),
      ega: async (req) => {
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, JSON.stringify(req), "utf8");
        console.log(`EGA request body written to ${target}`);
        return inner.ega(req);
      },
    };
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
      rClient: recordingRClient(createRClientFromEnv()),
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
    // The stage may wrap the R failure, so walk the cause chain.
    let cursor: unknown = error;
    for (let depth = 0; depth < 5 && cursor instanceof Error; depth += 1) {
      if (cursor instanceof RServiceError) {
        print(
          `R service error: endpoint ${cursor.endpoint}, HTTP ${String(cursor.httpStatus)}, request_id ${String(cursor.requestId)}`,
        );
        print(`R service message: ${String(cursor.serviceMessage)}`);
        break;
      }
      cursor = cursor.cause;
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
