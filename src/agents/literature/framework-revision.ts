/**
 * Framework_Revision (literature-agent Requirement 22, design "Framework
 * revision after theory").
 *
 * The research turn writes the framework before any Theory_Question. After
 * every Theory_Choice is resolved, one tool-less structured call revises the
 * framework so that it follows the resolutions. This module holds the pure
 * decision (`needsFrameworkRevision`), the data the call sees, the grounded
 * output schema and the call itself. It reads no psychometric config value:
 * the caller passes `literature.min_citations_per_decision`.
 */
import type { LoadOptions } from "@/lib/config";

import type { CallContext } from "../decision/decide";
import type { InterviewBrief } from "../interviewer/brief-schema";
import type { BuiltModel } from "../models/targets";
import type { RenderedPrompt } from "../prompt-registry/registry";
import type { TraceSink } from "../trace/sink";
import { runTracedStructuredCall } from "../structured/traced-structured-call";
import { briefMarkOf, type DraftChoice } from "./brief-settled";
import { renderDataBlock } from "./data-block";
import {
  checkGrounding,
  emptySearchCallIds,
  reportIssues,
  type ResearchRecordView,
} from "./grounding";
import type { TheoryResolution } from "./report";
import {
  frameworkRevisionOutputSchema,
  type DraftReport,
  type FrameworkRevisionOutput,
  type StoredFrameworkRevision,
} from "./schemas";
import { remapCitations } from "./works-merge";

/**
 * Whether the framework must be revised: some resolution picked an
 * alternative other than the one marked `follows_brief`, or resolved a choice
 * that has no `brief_field` (null, or absent in a draft stored before the
 * marks existed). A choice with a `brief_field` but no single brief-following
 * alternative cannot be shown to keep the brief, so it counts as changed.
 */
export function needsFrameworkRevision(
  choices: readonly DraftChoice[],
  resolutions: ReadonlyMap<string, TheoryResolution>,
): boolean {
  return choices.some((choice) => {
    const resolution = resolutions.get(choice.id);
    if (resolution === undefined) {
      throw new Error(`Theory_Choice ${choice.id} has no resolution.`);
    }
    if (choice.brief_field === undefined || choice.brief_field === null) {
      return true;
    }
    const mark = briefMarkOf(choice);
    return mark === null || resolution.alternativeIndex !== mark.followsIndex;
  });
}

/** One resolved choice as the Framework_Revision call sees it. */
export interface ResolutionView {
  readonly choice_id: string;
  readonly point: string;
  readonly brief_field: string | null;
  readonly decided_by: "creator" | "committee";
  readonly followed_brief_by_code: boolean;
  readonly chosen: {
    readonly text: string;
    readonly model_knowledge: boolean;
    readonly citations: readonly string[];
  };
  readonly brief_alternative_text: string | null;
  /** `kept` or `changed` for a choice with a `brief_field`; null otherwise. */
  readonly brief_outcome: "kept" | "changed" | null;
}

export function buildResolutionViews(
  choices: readonly DraftChoice[],
  resolutions: ReadonlyMap<string, TheoryResolution>,
): ResolutionView[] {
  return choices.map((choice) => {
    const resolution = resolutions.get(choice.id);
    if (resolution === undefined) {
      throw new Error(`Theory_Choice ${choice.id} has no resolution.`);
    }
    const chosen = choice.alternatives[resolution.alternativeIndex];
    if (chosen === undefined) {
      throw new Error(
        `Resolution of ${choice.id} names alternative ${resolution.alternativeIndex}, which does not exist.`,
      );
    }
    const mark = briefMarkOf(choice);
    const hasField = choice.brief_field !== undefined && choice.brief_field !== null;
    return {
      choice_id: choice.id,
      point: choice.point,
      brief_field: choice.brief_field ?? null,
      decided_by: resolution.by,
      followed_brief_by_code:
        resolution.by === "committee" && resolution.followedBrief === true,
      chosen: {
        text: chosen.text,
        model_knowledge: chosen.model_knowledge,
        citations: chosen.citations,
      },
      brief_alternative_text:
        mark === null ? null : (choice.alternatives[mark.followsIndex]?.text ?? null),
      brief_outcome: !hasField
        ? null
        : mark !== null && resolution.alternativeIndex === mark.followsIndex
          ? "kept"
          : "changed",
    };
  });
}

/** The revision with code-assigned 1-based ids, as the research turn's draft has them (LD15). */
export function assignFrameworkIds(
  output: FrameworkRevisionOutput,
): StoredFrameworkRevision {
  return {
    framework: {
      definition: output.framework.definition,
      dimensions: output.framework.dimensions.map((dimension, i) => {
        const id = `d${i + 1}`;
        return {
          id,
          name: dimension.name,
          definition: dimension.definition,
          indicators: dimension.indicators.map((indicator, j) => ({
            id: `${id}.i${j + 1}`,
            description: indicator.description,
          })),
        };
      }),
    },
    orbiting_constructs: output.orbiting_constructs.map((construct) => ({
      name: construct.name,
      definition: construct.definition,
    })),
  };
}

/** The output schema closed over the Research_Record: the same Grounding_Check as the research turn. */
export function groundedRevisionSchema(
  record: ResearchRecordView,
  citationMinimum: number,
) {
  return frameworkRevisionOutputSchema.superRefine((revision, ctx) => {
    reportIssues(
      checkGrounding(
        { ...revision, existing_scales: [], theory_choices: [] },
        record,
        citationMinimum,
      ),
      ctx,
    );
  });
}

/** The Research_Record parts the call reads: Works and Tool_Call_Records. */
export type RevisionRecordView = ResearchRecordView;

export interface FrameworkRevisionArgs {
  readonly built: BuiltModel;
  readonly prompt: RenderedPrompt;
  readonly brief: InterviewBrief;
  readonly draft: DraftReport;
  readonly choices: readonly DraftChoice[];
  readonly resolutions: ReadonlyMap<string, TheoryResolution>;
  readonly record: RevisionRecordView;
  /** Work_Key -> canonical Work_Key (Requirement 18). */
  readonly canonical: ReadonlyMap<string, string>;
  /** literature.min_citations_per_decision, read by the caller. */
  readonly citationMinimum: number;
  readonly context: CallContext;
  readonly sink: TraceSink;
  readonly config?: LoadOptions;
}

/**
 * One Framework_Revision call: no tools, no search. Throws the structured
 * call's error when the revision still fails after its attempts; it never
 * returns the unrevised framework.
 */
export async function runFrameworkRevision(
  args: FrameworkRevisionArgs,
): Promise<StoredFrameworkRevision> {
  const { record, canonical, draft } = args;
  const works = [...record.works.values()]
    .filter((work) => (canonical.get(work.workKey) ?? work.workKey) === work.workKey)
    .map((work) => ({
      work_key: work.workKey,
      title: work.title,
      authors: work.authors,
      year: work.year,
      doi: work.doi,
      container_title: work.containerTitle,
      abstract: work.abstract,
    }));
  const input = [
    renderDataBlock("framework_draft", {
      framework: draft.framework,
      orbiting_constructs: draft.orbiting_constructs,
    }),
    renderDataBlock(
      "theory_resolutions",
      buildResolutionViews(args.choices, args.resolutions),
    ),
    renderDataBlock("interview_brief", args.brief),
    renderDataBlock("available_works", {
      works,
      empty_searches: emptySearchCallIds(record),
    }),
  ].join("\n\n");

  const result = await runTracedStructuredCall({
    built: args.built,
    prompt: args.prompt,
    input,
    schema: groundedRevisionSchema(record, args.citationMinimum),
    callKind: "framework_revision",
    context: args.context,
    sink: args.sink,
    ...(args.config === undefined ? {} : { config: args.config }),
  });
  const merged = remapCitations(
    { ...result.value, existing_scales: [], theory_choices: [] },
    canonical,
  );
  return assignFrameworkIds({
    framework: merged.framework,
    orbiting_constructs: merged.orbiting_constructs,
  });
}
