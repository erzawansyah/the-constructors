/**
 * Literature tool set (literature-agent design "Tool set"; Requirements 2.8,
 * 2.13, 2.14, 4.1, 6.1, 12.3, 13.1, 13.3; decisions LD10, LD11, E8 to E10).
 *
 * Four `FunctionTool`s. Arguments are validated inside the callback, so an
 * invalid call still produces one Tool_Call_Record. No callback throws: a
 * Research_Store failure, a config failure or any other unexpected error trips
 * the FatalLatch and the callback returns a short error result, so the
 * tool-loop helper stops the loop and rethrows the latched error.
 *
 * Records and results hold no header, key, contact address, URL or body text.
 */
import { FunctionTool } from "@strands-agents/sdk";
import { z } from "zod";

import { getByPath } from "@/lib/config/get";
import type { LoadOptions } from "@/lib/config/paths";

import type { Clock } from "../../decision/decide";
import type { FatalLatch } from "../../structured/tool-loop-call";
import { renderDataBlock } from "../data-block";
import { formatToolCallId, formatWorkKey, nextNumber } from "../ids";
import { normalizeDoi } from "../doi";
import { workDoi } from "../works-merge";
import type { ResearchStore } from "../research-store";
import {
  LITERATURE_TOOL_NAMES,
  type ResearchRecord,
  type ToolCallRecord,
  type Work,
} from "../schemas";
import {
  crossrefLookupInputSchema,
  crossrefLookupRequest,
  crossrefResponseSchema,
  mapCrossrefWork,
} from "./crossref";
import type {
  HttpClient,
  HttpEnv,
  HttpErrorCode,
  HttpOutcome,
} from "./http-client";
import {
  mapOpenAlexResults,
  openAlexSearchInputSchema,
  openAlexSearchRequest,
  openAlexSearchResponseSchema,
} from "./openalex";
import {
  mapSemanticScholarPaper,
  mapSemanticScholarSearch,
  semanticScholarPaperInputSchema,
  semanticScholarPaperRequest,
  semanticScholarPaperSchema,
  semanticScholarSearchInputSchema,
  semanticScholarSearchRequest,
  semanticScholarSearchResponseSchema,
} from "./semantic-scholar";
import type { GetJsonRequest, MappedResults, WorkDraft } from "./works";

export type LiteratureToolName = (typeof LITERATURE_TOOL_NAMES)[number];

/** A call before the recorder assigns its id and the Work_Keys. */
export interface PendingToolCall {
  readonly tool: LiteratureToolName;
  readonly initiatedBy: "model" | "code";
  readonly arguments: Readonly<Record<string, string>> | null;
  readonly startedAt: string;
  readonly durationMs: number;
  readonly outcome: ToolCallRecord["outcome"];
  readonly httpStatus: number | null;
  readonly errorCode: ToolCallRecord["errorCode"];
  readonly works: readonly WorkDraft[];
  readonly droppedResults: number;
}

export interface RecordedCall {
  readonly record: ToolCallRecord;
  readonly works: readonly Work[];
}

export interface ToolRecorder {
  /** Assigns the Tool_Call_Record id and Work_Keys synchronously, then persists; returns the record. */
  record(call: PendingToolCall): Promise<ToolCallRecord>;
  /** Same as `record`, and also returns the Works with their keys. */
  recordWithWorks(call: PendingToolCall): Promise<RecordedCall>;
}

/** Hands out 1-based entry seq numbers; start after the largest seq of the loaded record. */
export interface SeqAllocator {
  next(): number;
}

export function createSeqAllocator(record: ResearchRecord): SeqAllocator {
  let last = record.entries.reduce((max, e) => Math.max(max, e.seq), 0);
  return {
    next(): number {
      last += 1;
      return last;
    },
  };
}

/**
 * Numbers continue after the largest id and key of `initial` (a resumed
 * attempt). The numbers are assigned in the synchronous part of `record`, in
 * call order, before the store is awaited.
 */
export function createToolRecorder(args: {
  store: ResearchStore;
  runId: string;
  stageResultId: string | null;
  initial: ResearchRecord;
  seq: SeqAllocator;
}): ToolRecorder {
  const usedCalls: number[] = [];
  for (const id of args.initial.toolCalls.keys()) {
    usedCalls.push(Number(id.slice(2)));
  }
  const usedWorks: number[] = [];
  for (const key of args.initial.works.keys()) {
    usedWorks.push(Number(key.slice(2)));
  }
  let nextCall = nextNumber(usedCalls);
  let nextWork = nextNumber(usedWorks);
  // Work_Key of each publication already in the record, by Normalized_DOI.
  // The first Work_Key of a DOI stays its key (Requirement 18).
  const keyByDoi = new Map<string, string>();
  for (const work of args.initial.works.values()) {
    const doi = workDoi(work);
    if (doi !== null && !keyByDoi.has(doi)) keyByDoi.set(doi, work.workKey);
  }

  async function recordWithWorks(call: PendingToolCall): Promise<RecordedCall> {
    // Synchronous: ids and keys are fixed before the first await.
    const id = formatToolCallId(nextCall);
    nextCall += 1;
    const works: Work[] = call.works.map((draft) => {
      const doi = workDoi(draft);
      // A Crossref lookup returns a publication the run already holds under a
      // Work_Key: it reuses that key instead of making a second one.
      const reused =
        call.tool === "crossref_lookup_doi" && doi !== null
          ? keyByDoi.get(doi)
          : undefined;
      if (reused !== undefined) {
        return { ...draft, workKey: reused, toolCallId: id };
      }
      const key = formatWorkKey(nextWork);
      nextWork += 1;
      if (doi !== null && !keyByDoi.has(doi)) keyByDoi.set(doi, key);
      return { ...draft, workKey: key, toolCallId: id };
    });
    const record: ToolCallRecord = {
      id,
      tool: call.tool,
      initiatedBy: call.initiatedBy,
      arguments: call.arguments === null ? null : { ...call.arguments },
      startedAt: call.startedAt,
      durationMs: call.durationMs,
      outcome: call.outcome,
      httpStatus: call.httpStatus,
      errorCode: call.errorCode,
      workKeys: works.map((w) => w.workKey),
      droppedResults: call.droppedResults,
    };
    const seq = args.seq.next();
    await args.store.appendToolCall(args.runId, args.stageResultId, {
      kind: "tool_call",
      seq,
      call: record,
      works,
    });
    return { record, works };
  }

  return {
    async record(call) {
      return (await recordWithWorks(call)).record;
    },
    recordWithWorks,
  };
}

export interface LiteratureToolSet {
  readonly tools: readonly FunctionTool[];
  /** Runs one Crossref lookup on behalf of code (Requirement 6.1); same recording path. */
  lookupDoi(doi: string): Promise<ToolCallRecord>;
}

export type ToolDescriptions = Readonly<Record<LiteratureToolName, string>>;

const MAX_RESULTS_KEY = "literature_tools.max_results_per_search";

/**
 * HttpClient reports `invalid_argument` (a "." or ".." path segment); the
 * stored enum has the plural `invalid_arguments`, which means the same thing
 * for the model (Requirement 13.3). The design adds no new enum value.
 */
function toRecordErrorCode(
  code: HttpErrorCode,
): NonNullable<ToolCallRecord["errorCode"]> {
  return code === "invalid_argument" ? "invalid_arguments" : code;
}

function readMaxResults(config: LoadOptions | undefined): number {
  // Throws ConfigError naming the key when null. No fallback.
  const value = getByPath("runtime", MAX_RESULTS_KEY, config);
  const isPositiveInteger =
    typeof value === "number" && Number.isInteger(value) && value >= 1;
  if (!isPositiveInteger) {
    throw new TypeError(
      `Config key ${MAX_RESULTS_KEY} is not a positive integer.`,
    );
  }
  return value as number;
}

function jsonSchemaOf(
  schema: z.ZodType,
): ConstructorParameters<typeof FunctionTool>[0]["inputSchema"] {
  return z.toJSONSchema(schema) as ConstructorParameters<
    typeof FunctionTool
  >[0]["inputSchema"];
}

function workView(w: Work) {
  return {
    work_key: w.workKey,
    title: w.title,
    authors: w.authors,
    year: w.year,
    doi: w.doi,
    container_title: w.containerTitle,
    abstract: w.abstract,
  };
}

function resultBlock(args: {
  toolCallId: string | null;
  outcome: string;
  httpStatus: number | null;
  error: { code: string; message: string } | null;
  works: readonly Work[];
}): string {
  return renderDataBlock("tool_result", {
    tool_call_id: args.toolCallId,
    outcome: args.outcome,
    http_status: args.httpStatus,
    error: args.error,
    works: args.works.map(workView),
  });
}

const FATAL_RESULT = resultBlock({
  toolCallId: null,
  outcome: "error",
  httpStatus: null,
  error: {
    code: "internal",
    message: "The tool could not complete and the run is stopping.",
  },
  works: [],
});

type Executed = {
  outcome: PendingToolCall["outcome"];
  httpStatus: number | null;
  errorCode: PendingToolCall["errorCode"];
  errorMessage: string | null;
  mapped: MappedResults;
};

const EMPTY: MappedResults = { works: [], droppedResults: 0 };

function toExecuted<T>(
  outcome: HttpOutcome<T>,
  map: (body: T) => MappedResults,
): Executed {
  switch (outcome.kind) {
    case "ok":
      return {
        outcome: "ok",
        httpStatus: outcome.status,
        errorCode: null,
        errorMessage: null,
        mapped: map(outcome.body),
      };
    case "not_found":
      return {
        outcome: "not_found",
        httpStatus: outcome.status,
        errorCode: null,
        errorMessage: null,
        mapped: EMPTY,
      };
    case "error":
      return {
        outcome: "error",
        httpStatus: outcome.status,
        errorCode: toRecordErrorCode(outcome.code),
        errorMessage: outcome.message,
        mapped: EMPTY,
      };
  }
}

function single(work: WorkDraft | null): MappedResults {
  return work === null
    ? { works: [], droppedResults: 1 }
    : { works: [work], droppedResults: 0 };
}

export function buildLiteratureTools(args: {
  clients: {
    openalex: HttpClient;
    crossref: HttpClient;
    semanticScholar: HttpClient;
  };
  env: HttpEnv;
  recorder: ToolRecorder;
  descriptions: ToolDescriptions;
  latch: FatalLatch;
  clock: Clock;
  config?: LoadOptions;
}): LiteratureToolSet {
  const { clients, env, recorder, latch, clock, config } = args;

  /** One call: validate, run, record, render. Never throws; failures trip the latch. */
  async function run<S extends z.ZodType>(spec: {
    tool: LiteratureToolName;
    initiatedBy: "model" | "code";
    schema: S;
    input: unknown;
    argumentsOf: (parsed: z.output<S>) => Record<string, string>;
    execute: (parsed: z.output<S>) => Promise<Executed>;
  }): Promise<{ text: string; record: ToolCallRecord | null }> {
    const startedAt = clock.isoNow();
    const t0 = clock.now();
    let pending: PendingToolCall;
    let errorMessage: string | null = null;
    try {
      const parsed = spec.schema.safeParse(spec.input);
      if (!parsed.success) {
        errorMessage = `Invalid arguments: ${parsed.error.issues
          .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
          .join("; ")}`;
        pending = {
          tool: spec.tool,
          initiatedBy: spec.initiatedBy,
          arguments: null,
          startedAt,
          durationMs: 0,
          outcome: "error",
          httpStatus: null,
          errorCode: "invalid_arguments",
          works: [],
          droppedResults: 0,
        };
      } else {
        const executed = await spec.execute(parsed.data);
        errorMessage = executed.errorMessage;
        pending = {
          tool: spec.tool,
          initiatedBy: spec.initiatedBy,
          arguments: spec.argumentsOf(parsed.data),
          startedAt,
          durationMs: Math.max(0, Math.round(clock.now() - t0)),
          outcome: executed.outcome,
          httpStatus: executed.httpStatus,
          errorCode: executed.errorCode,
          works: executed.mapped.works,
          droppedResults: executed.mapped.droppedResults,
        };
      }
    } catch (error) {
      // Config failure or any unexpected error: stop the run, do not hide it.
      latch.trip(error);
      return { text: FATAL_RESULT, record: null };
    }

    let recorded: RecordedCall;
    try {
      recorded = await recorder.recordWithWorks(pending);
    } catch (error) {
      latch.trip(error);
      return { text: FATAL_RESULT, record: null };
    }
    const { record, works } = recorded;
    return {
      record,
      text: resultBlock({
        toolCallId: record.id,
        outcome: record.outcome,
        httpStatus: record.httpStatus,
        error:
          record.errorCode === null
            ? null
            : {
                code: record.errorCode,
                message: errorMessage ?? "The call failed.",
              },
        works,
      }),
    };
  }

  const searchArgs = (p: { query: string }) => ({ query: p.query });

  const runOpenAlex = (initiatedBy: "model", input: unknown) =>
    run({
      tool: "openalex_search_works",
      initiatedBy,
      schema: openAlexSearchInputSchema,
      input,
      argumentsOf: searchArgs,
      execute: async (p) => {
        const perPage = readMaxResults(config);
        const request: GetJsonRequest = openAlexSearchRequest(
          { query: p.query, perPage },
          env,
        );
        const outcome = await clients.openalex.getJson({
          ...request,
          schema: openAlexSearchResponseSchema,
        });
        return toExecuted(outcome, mapOpenAlexResults);
      },
    });

  const runCrossref = (initiatedBy: "model" | "code", input: unknown) =>
    run({
      tool: "crossref_lookup_doi",
      initiatedBy,
      schema: crossrefLookupInputSchema,
      input,
      argumentsOf: (p) => ({ doi: p.doi }),
      execute: async (p) => {
        const normalized = normalizeDoi(p.doi);
        if (normalized === null)
          throw new Error("Crossref lookup needs a DOI that normalizes.");
        const request = crossrefLookupRequest({ doi: p.doi }, env);
        const outcome = await clients.crossref.getJson({
          ...request,
          schema: crossrefResponseSchema,
        });
        return toExecuted(outcome, (body) =>
          single(mapCrossrefWork(body, normalized)),
        );
      },
    });

  const runSsSearch = (input: unknown) =>
    run({
      tool: "semantic_scholar_search_papers",
      initiatedBy: "model",
      schema: semanticScholarSearchInputSchema,
      input,
      argumentsOf: searchArgs,
      execute: async (p) => {
        const limit = readMaxResults(config);
        const request = semanticScholarSearchRequest(
          { query: p.query, limit },
          env,
        );
        const outcome = await clients.semanticScholar.getJson({
          ...request,
          schema: semanticScholarSearchResponseSchema,
        });
        return toExecuted(outcome, mapSemanticScholarSearch);
      },
    });

  const runSsPaper = (input: unknown) =>
    run({
      tool: "semantic_scholar_get_paper",
      initiatedBy: "model",
      schema: semanticScholarPaperInputSchema,
      input,
      argumentsOf: (p) => ({ paper_id: p.paper_id }),
      execute: async (p) => {
        const request = semanticScholarPaperRequest(
          { paperId: p.paper_id },
          env,
        );
        const outcome = await clients.semanticScholar.getJson({
          ...request,
          schema: semanticScholarPaperSchema,
        });
        return toExecuted(outcome, (body) =>
          single(mapSemanticScholarPaper(body, "semantic_scholar_get_paper")),
        );
      },
    });

  const tool = (
    name: LiteratureToolName,
    schema: z.ZodType,
    handler: (input: unknown) => Promise<{ text: string }>,
  ) =>
    new FunctionTool({
      name,
      description: args.descriptions[name],
      inputSchema: jsonSchemaOf(schema),
      callback: async (input) => (await handler(input)).text,
    });

  const tools: FunctionTool[] = [
    tool("openalex_search_works", openAlexSearchInputSchema, (i) =>
      runOpenAlex("model", i),
    ),
    tool("crossref_lookup_doi", crossrefLookupInputSchema, (i) =>
      runCrossref("model", i),
    ),
    tool(
      "semantic_scholar_search_papers",
      semanticScholarSearchInputSchema,
      runSsSearch,
    ),
    tool(
      "semantic_scholar_get_paper",
      semanticScholarPaperInputSchema,
      runSsPaper,
    ),
  ];

  return {
    tools,
    async lookupDoi(doi: string): Promise<ToolCallRecord> {
      const result = await runCrossref("code", { doi });
      if (result.record === null) {
        // The latch holds the cause; code callers see the failure here too.
        const cause = latch.error;
        throw cause instanceof Error
          ? cause
          : new Error(
              "Crossref lookup by code failed and the run is stopping.",
            );
      }
      return result.record;
    },
  };
}
