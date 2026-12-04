/**
 * Data schemas of the literature stage (literature-agent design "Data Models").
 *
 * The model writes statement text, names and Work_Keys only. No DOI, title,
 * author, year or free-text citation is written by the model, and there is no
 * field for item text. Imports are limited to zod, ids.ts, doi.ts and the
 * Interviewer brief schema.
 */
import { z } from "zod";
import {
  BRIEF_CHECKLIST_IDS,
  interviewBriefSchema,
} from "../interviewer/brief-schema";
import { DOI_SHAPE } from "./doi";
import { TOOL_CALL_ID_PATTERN, WORK_KEY_PATTERN } from "./ids";
import { workDoi } from "./works-merge";

export const LITERATURE_TOOL_NAMES = [
  "openalex_search_works",
  "crossref_lookup_doi",
  "semantic_scholar_search_papers",
  "semantic_scholar_get_paper",
] as const;

export const SEARCH_TOOLS = [
  "openalex_search_works",
  "semantic_scholar_search_papers",
] as const;

const workKeyText = z.string().regex(WORK_KEY_PATTERN);
const toolCallIdText = z.string().regex(TOOL_CALL_ID_PATTERN);

/** A Work as a tool returned it. `doi` is the Normalized_DOI; `rawDoi` is the tool's value. */
export const workSchema = z.strictObject({
  workKey: workKeyText,
  toolCallId: toolCallIdText,
  sourceTool: z.enum(LITERATURE_TOOL_NAMES),
  sourceId: z.string().min(1),
  title: z.string().min(1),
  authors: z.array(z.string().min(1)),
  year: z.number().int().nullable(),
  doi: z.string().regex(DOI_SHAPE).nullable(),
  rawDoi: z.string().nullable(),
  containerTitle: z.string().nullable(),
  abstract: z.string().nullable(),
});
export type Work = z.infer<typeof workSchema>;

/** One tool call. Holds no header, key, contact address or response body. */
export const toolCallRecordSchema = z.strictObject({
  id: toolCallIdText,
  tool: z.enum(LITERATURE_TOOL_NAMES),
  initiatedBy: z.enum(["model", "code"]),
  arguments: z.record(z.string(), z.string()).nullable(),
  startedAt: z.iso.datetime(),
  durationMs: z.number().int().min(0),
  outcome: z.enum(["ok", "not_found", "error"]),
  httpStatus: z.number().int().nullable(),
  errorCode: z
    .enum([
      "invalid_arguments",
      "base_url_unset",
      "timeout",
      "network",
      "http_status",
      "rate_limited",
      "invalid_body",
    ])
    .nullable(),
  workKeys: z.array(workKeyText),
  droppedResults: z.number().int().min(0),
});
export type ToolCallRecord = z.infer<typeof toolCallRecordSchema>;

const statementSchema = z.strictObject({
  text: z.string().min(1),
  citations: z.array(workKeyText),
  model_knowledge: z.boolean(),
  empty_search_basis: z.array(toolCallIdText),
});
export type Statement = z.infer<typeof statementSchema>;
export { statementSchema };

/** Checklist field of the Interview_Brief a Theory_Choice touches (a known checklist key). */
export const briefFieldSchema = z.enum(BRIEF_CHECKLIST_IDS);
export type BriefField = z.infer<typeof briefFieldSchema>;

/** A Theory_Choice alternative as the model writes it: a statement plus the brief mark. */
const theoryAlternativeSchema = statementSchema.extend({
  follows_brief: z.boolean(),
});

/** Marks of one Theory_Choice, as far as code validates them. */
export interface TheoryMarks {
  readonly brief_field: BriefField | null;
  readonly alternatives: readonly { readonly follows_brief: boolean }[];
}

/**
 * Brief-mark rule (literature-agent Requirement 17): a choice that touches a
 * checklist field has exactly one alternative that follows the brief; a choice
 * that touches none has no alternative marked. Returns the problem, or null.
 */
export function briefMarkProblem(choice: TheoryMarks): string | null {
  const following = choice.alternatives.filter((a) => a.follows_brief).length;
  if (choice.brief_field === null) {
    return following === 0
      ? null
      : "brief_field is null, so no alternative may have follows_brief true.";
  }
  return following === 1
    ? null
    : `brief_field is ${choice.brief_field}, so exactly one alternative must have follows_brief true; found ${following}.`;
}

/** The framework as the model writes it (research turn and Framework_Revision). */
const frameworkOutputSchema = z.strictObject({
  definition: statementSchema,
  dimensions: z
    .array(
      z.strictObject({
        name: z.string().min(1),
        definition: statementSchema,
        indicators: z
          .array(z.strictObject({ description: statementSchema }))
          .min(1),
      }),
    )
    .min(1),
});

const orbitingOutputSchema = z.array(
  z.strictObject({ name: z.string().min(1), definition: statementSchema }),
);

/** What the model writes. `.min(1)` and `.min(2)` are structural, not psychometric. */
export const draftModelOutputSchema = z
  .strictObject({
    framework: frameworkOutputSchema,
    existing_scales: z.array(
      z.strictObject({
        name: z.string().min(1),
        construct_measured: z.string().min(1),
        work_key: workKeyText,
        note: z.string().min(1).optional(),
      }),
    ),
    orbiting_constructs: orbitingOutputSchema,
    theory_choices: z.array(
      z.strictObject({
        point: z.string().min(1),
        brief_field: briefFieldSchema.nullable(),
        alternatives: z.array(theoryAlternativeSchema).min(2),
      }),
    ),
  })
  .superRefine((draft, ctx) => {
    draft.theory_choices.forEach((choice, i) => {
      const problem = briefMarkProblem(choice);
      if (problem !== null) {
        ctx.addIssue({
          code: "custom",
          message: `theory_choices[${i}]: ${problem}`,
          path: ["theory_choices", i, "alternatives"],
        });
      }
    });
  });
export type DraftModelOutput = z.infer<typeof draftModelOutputSchema>;

/** The stored draft: the model output plus code-assigned 1-based ids (LD15). */
export const draftReportSchema = z.strictObject({
  framework: z.strictObject({
    definition: statementSchema,
    dimensions: z
      .array(
        z.strictObject({
          id: z.string().regex(/^d[1-9][0-9]*$/),
          name: z.string().min(1),
          definition: statementSchema,
          indicators: z
            .array(
              z.strictObject({
                id: z.string().regex(/^d[1-9][0-9]*\.i[1-9][0-9]*$/),
                description: statementSchema,
              }),
            )
            .min(1),
        }),
      )
      .min(1),
  }),
  existing_scales: z.array(
    z.strictObject({
      id: z.string().regex(/^es[1-9][0-9]*$/),
      name: z.string().min(1),
      construct_measured: z.string().min(1),
      work_key: workKeyText,
      note: z.string().min(1).optional(),
    }),
  ),
  orbiting_constructs: z.array(
    z.strictObject({ name: z.string().min(1), definition: statementSchema }),
  ),
  theory_choices: z.array(
    z.strictObject({
      id: z.string().regex(/^tc[1-9][0-9]*$/),
      point: z.string().min(1),
      // Optional: a draft stored before the brief marks existed has neither.
      brief_field: briefFieldSchema.nullable().optional(),
      alternatives: z
        .array(
          statementSchema.extend({ follows_brief: z.boolean().optional() }),
        )
        .min(2),
    }),
  ),
});
export type DraftReport = z.infer<typeof draftReportSchema>;

/**
 * What the Framework_Revision call writes: the framework and the orbiting
 * constructs in the shape of the research turn. Grounding is added by the
 * caller (`framework-revision.ts`), closed over the Research_Record.
 */
export const frameworkRevisionOutputSchema = z.strictObject({
  framework: frameworkOutputSchema,
  orbiting_constructs: orbitingOutputSchema,
});
export type FrameworkRevisionOutput = z.infer<
  typeof frameworkRevisionOutputSchema
>;

/** The stored revision: the same parts with code-assigned ids (requirement 22.6). */
export const storedFrameworkRevisionSchema = z.strictObject({
  framework: draftReportSchema.shape.framework,
  orbiting_constructs: draftReportSchema.shape.orbiting_constructs,
});
export type StoredFrameworkRevision = z.infer<
  typeof storedFrameworkRevisionSchema
>;

/**
 * Theory_Question for a Theory_Choice with `alternatives` alternatives. The
 * model writes one option text per alternative, keyed by that alternative's
 * label (A, B, ...). Code puts them in label order (`orderedTheoryOptions`),
 * so stored option i is always alternative i, whatever order the model used.
 */
export function theoryQuestionSchema(alternatives: number) {
  const shape = Object.fromEntries(
    optionLabels(alternatives).map((label) => [label, z.string().min(1)]),
  );
  return z.strictObject({
    question: z.string().min(1),
    options: z.strictObject(shape).refine(
      (o) => {
        const texts = Object.values(o);
        return new Set(texts).size === texts.length;
      },
      { error: "options must be distinct" },
    ),
  });
}

/**
 * The option texts of a Theory_Question in alternative order: element i is
 * the text written for label `optionLabel(i)`. Throws naming a missing label.
 */
export function orderedTheoryOptions(
  options: Readonly<Record<string, unknown>>,
  alternatives: number,
): string[] {
  return optionLabels(alternatives).map((label) => {
    const text = Object.hasOwn(options, label) ? options[label] : undefined;
    if (typeof text !== "string" || text.length === 0) {
      throw new Error(`Theory_Question has no option text for label ${label}.`);
    }
    return text;
  });
}

/** Label of option `index` (0-based): A, B, ..., Z, AA, AB, ... */
export function optionLabel(index: number): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(
      `Option index ${String(index)} is not a non-negative integer.`,
    );
  }
  let n = index;
  let label = "";
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

/** The labels of `count` options, in order. */
export function optionLabels(count: number): string[] {
  return Array.from({ length: count }, (_, i) => optionLabel(i));
}

/** Position of `label` among the first `count` labels, or -1. */
export function optionIndexOfLabel(label: string, count: number): number {
  return optionLabels(count).indexOf(label);
}

/**
 * Committee decision for a Theory_Choice with `alternatives` alternatives. The
 * model names an option by label; code maps the label back to the index.
 */
export function committeeDecisionSchema(alternatives: number) {
  return z.strictObject({
    option: z.enum(optionLabels(alternatives) as [string, ...string[]]),
    rationale: z.string().min(1),
  });
}

const seqSchema = z.number().int().positive();
const answerSchema = z.enum(["true", "false", "uncertain"]);

export const researchEntrySchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("tool_call"),
    seq: seqSchema,
    call: toolCallRecordSchema,
    works: z.array(workSchema),
  }),
  z.strictObject({
    kind: z.literal("draft_report"),
    seq: seqSchema,
    draft: draftReportSchema,
  }),
  z.strictObject({
    kind: z.literal("scale_match"),
    seq: seqSchema,
    entryId: z.string().regex(/^es[1-9][0-9]*$/),
    answer: answerSchema,
  }),
  z.strictObject({
    kind: z.literal("key_decision_check"),
    seq: seqSchema,
    theoryChoiceId: z.string().regex(/^tc[1-9][0-9]*$/),
    answer: answerSchema,
  }),
  z.strictObject({
    kind: z.literal("framework_revision"),
    seq: seqSchema,
    revision: storedFrameworkRevisionSchema,
  }),
]);
export type ResearchEntry = z.infer<typeof researchEntrySchema>;

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json }
  | Json[];

export interface ResearchRecord {
  readonly entries: readonly ResearchEntry[];
  readonly works: ReadonlyMap<string, Work>;
  readonly toolCalls: ReadonlyMap<string, ToolCallRecord>;
  readonly draft: DraftReport | null;
  readonly scaleMatches: ReadonlyMap<string, "true" | "false" | "uncertain">;
  readonly keyChecks: ReadonlyMap<string, "true" | "false" | "uncertain">;
  /** The stored Framework_Revision, or null when none was written. */
  readonly frameworkRevision: StoredFrameworkRevision | null;
}

function describeEntry(entry: ResearchEntry): string {
  switch (entry.kind) {
    case "tool_call":
      return `tool_call entry seq ${entry.seq} (${entry.call.id})`;
    case "draft_report":
      return `draft_report entry seq ${entry.seq}`;
    case "scale_match":
      return `scale_match entry seq ${entry.seq} (${entry.entryId})`;
    case "key_decision_check":
      return `key_decision_check entry seq ${entry.seq} (${entry.theoryChoiceId})`;
    case "framework_revision":
      return `framework_revision entry seq ${entry.seq}`;
  }
}

/**
 * Pure. Rejects a duplicate Work_Key, a duplicate Tool_Call_Record id or a
 * second draft, naming the entry.
 */
export function buildResearchRecord(
  entries: readonly ResearchEntry[],
): ResearchRecord {
  const works = new Map<string, Work>();
  const toolCalls = new Map<string, ToolCallRecord>();
  const scaleMatches = new Map<string, "true" | "false" | "uncertain">();
  const keyChecks = new Map<string, "true" | "false" | "uncertain">();
  let draft: DraftReport | null = null;
  let frameworkRevision: StoredFrameworkRevision | null = null;
  for (const entry of entries) {
    switch (entry.kind) {
      case "tool_call": {
        if (toolCalls.has(entry.call.id)) {
          throw new Error(
            `Duplicate Tool_Call_Record id ${entry.call.id} in ${describeEntry(entry)}`,
          );
        }
        toolCalls.set(entry.call.id, entry.call);
        for (const work of entry.works) {
          const existing = works.get(work.workKey);
          // A Crossref lookup reuses the Work_Key of a publication already in
          // the record (same Normalized_DOI); the first Work stays the stored one.
          if (
            existing !== undefined &&
            entry.call.tool === "crossref_lookup_doi" &&
            workDoi(existing) !== null &&
            workDoi(existing) === workDoi(work)
          ) {
            continue;
          }
          if (existing !== undefined) {
            throw new Error(
              `Duplicate Work_Key ${work.workKey} in ${describeEntry(entry)}`,
            );
          }
          works.set(work.workKey, work);
        }
        break;
      }
      case "draft_report": {
        if (draft !== null) {
          throw new Error(`Second draft_report in ${describeEntry(entry)}`);
        }
        draft = entry.draft;
        break;
      }
      case "scale_match":
        scaleMatches.set(entry.entryId, entry.answer);
        break;
      case "key_decision_check":
        keyChecks.set(entry.theoryChoiceId, entry.answer);
        break;
      case "framework_revision": {
        if (frameworkRevision !== null) {
          throw new Error(
            `Second framework_revision in ${describeEntry(entry)}`,
          );
        }
        frameworkRevision = entry.revision;
        break;
      }
    }
  }
  return {
    entries,
    works,
    toolCalls,
    draft,
    scaleMatches,
    keyChecks,
    frameworkRevision,
  };
}

/** JSON-safe payload, validated by the entry schema before it is written. */
export function serializeEntry(entry: ResearchEntry): Json {
  const parsed = researchEntrySchema.parse(entry);
  return JSON.parse(JSON.stringify(parsed)) as Json;
}

/**
 * Parses a stored row `{ seq, kind, payload }` (extra columns ignored). Throws
 * naming the row (its seq and kind) when it is malformed or its columns
 * disagree with the payload.
 */
export function parseEntry(row: unknown): ResearchEntry {
  const label = (): string => {
    if (typeof row === "object" && row !== null) {
      const r = row as Record<string, unknown>;
      return `literature_research_entries row (seq ${String(r.seq)}, kind ${String(r.kind)})`;
    }
    return `literature_research_entries row (${String(row)})`;
  };
  if (typeof row !== "object" || row === null) {
    throw new Error(`Malformed ${label()}: not an object`);
  }
  const r = row as Record<string, unknown>;
  const parsed = researchEntrySchema.safeParse(r.payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `Malformed ${label()}: ${issue ? `${issue.path.join(".")}: ${issue.message}` : "invalid payload"}`,
    );
  }
  if (parsed.data.kind !== r.kind || parsed.data.seq !== r.seq) {
    throw new Error(
      `Malformed ${label()}: payload kind ${parsed.data.kind} seq ${parsed.data.seq} disagrees with the row`,
    );
  }
  return parsed.data;
}

const reportStatementSchema = z.strictObject({
  text: z.string().min(1),
  citations: z.array(workKeyText),
  modelKnowledge: z.boolean(),
  emptySearchBasis: z.array(toolCallIdText),
});
export type ReportStatement = z.infer<typeof reportStatementSchema>;

const citedWorkSchema = z.strictObject({
  workKey: workKeyText,
  title: z.string().min(1),
  authors: z.array(z.string().min(1)),
  year: z.number().int().nullable(),
  doi: z.string().regex(DOI_SHAPE).nullable(),
  containerTitle: z.string().nullable(),
  sourceTool: z.enum(LITERATURE_TOOL_NAMES),
});

export const literatureReportSchema = z.strictObject({
  brief: interviewBriefSchema,
  framework: z.strictObject({
    // Present (true) only when the Framework_Revision ran (Requirement 22.8).
    revisedAfterTheory: z.literal(true).optional(),
    definition: reportStatementSchema,
    dimensions: z
      .array(
        z.strictObject({
          id: z.string().min(1),
          name: z.string().min(1),
          definition: reportStatementSchema,
          indicators: z
            .array(
              z.strictObject({
                id: z.string().min(1),
                description: reportStatementSchema,
              }),
            )
            .min(1),
        }),
      )
      .min(1),
  }),
  existingScales: z.array(
    z.strictObject({
      id: z.string().min(1),
      name: z.string().min(1),
      constructMeasured: z.string().min(1),
      // The committee's assessment of the scale; never part of `name`.
      note: z.string().min(1).optional(),
      workKey: workKeyText,
      // Normalized_DOI, or the tool's raw DOI when unverified and not normalizable.
      doi: z.string().nullable(),
      doiStatus: z.enum(["verified", "unverified"]),
      crossrefTitle: z.string().nullable(),
      licenseStatus: z.literal("unknown"),
      catalogScaleId: z.uuid().nullable(),
      match: answerSchema,
    }),
  ),
  existingScaleGate: z.strictObject({
    asked: z.boolean(),
    choice: z.literal("build_new").nullable(),
    interruptId: z.uuid().nullable(),
  }),
  orbitingConstructs: z.array(
    z.strictObject({
      id: z.string().min(1),
      name: z.string().min(1),
      definition: reportStatementSchema,
    }),
  ),
  theoryChoices: z.array(
    z.strictObject({
      id: z.string().min(1),
      point: z.string().min(1),
      alternatives: z.array(reportStatementSchema).min(2),
      // Checklist field of the brief this choice touches, and the alternative
      // that follows the brief. Absent in a report built from an older draft.
      briefField: briefFieldSchema.nullable().optional(),
      briefAlternativeIndex: z.number().int().min(0).nullable().optional(),
      resolution: z.discriminatedUnion("by", [
        z.strictObject({
          by: z.literal("creator"),
          alternativeIndex: z.number().int().min(0),
          interruptId: z.uuid(),
        }),
        z.strictObject({
          by: z.literal("committee"),
          alternativeIndex: z.number().int().min(0),
          decisionId: z.uuid(),
          // Present only when code resolved the choice to the alternative
          // that follows the brief (Requirement 19).
          followedBrief: z.literal(true).optional(),
          rationale: z.string().min(1).optional(),
        }),
      ]),
    }),
  ),
  works: z.array(citedWorkSchema),
});
export type LiteratureReport = z.infer<typeof literatureReportSchema>;
