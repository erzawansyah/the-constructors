/**
 * Literature_Report assembly (literature-agent design "Literature_Report").
 * Pure. Copies Work metadata from the Research_Record, never from the model,
 * and keeps every statement as the draft stored it.
 */
import {
  literatureReportSchema,
  type DraftReport,
  type LiteratureReport,
  type ReportStatement,
  type ResearchRecord,
  type Statement,
} from "./schemas";
import { doiStatusOf } from "./verification";
import { briefMarkOf } from "./brief-settled";

export type TheoryResolution = LiteratureReport["theoryChoices"][number]["resolution"];

export interface BuildReportInput {
  readonly brief: LiteratureReport["brief"];
  readonly record: ResearchRecord;
  /** The draft that passed the Grounding_Check. */
  readonly draft: DraftReport;
  readonly gate: LiteratureReport["existingScaleGate"];
  /** Existing_Scale_Entry id -> catalog scale id. Used only for verified entries. */
  readonly catalogScaleIds: ReadonlyMap<string, string>;
  /** Theory_Choice id -> how it was resolved. Every choice needs one. */
  readonly resolutions: ReadonlyMap<string, TheoryResolution>;
  /**
   * True when `draft.framework` is the framework revised after the theory
   * choices (Requirement 22.8). The report then marks it `revisedAfterTheory`.
   */
  readonly revisedFramework?: boolean;
}

function toReportStatement(s: Statement): ReportStatement {
  return {
    text: s.text,
    citations: [...s.citations],
    modelKnowledge: s.model_knowledge,
    emptySearchBasis: [...s.empty_search_basis],
  };
}

export function buildReport(input: BuildReportInput): LiteratureReport {
  const { brief, record, draft, gate, catalogScaleIds, resolutions } = input;
  const revisedFramework = input.revisedFramework === true;

  const cited = new Set<string>();
  const collect = (s: Statement): void => {
    for (const key of s.citations) cited.add(key);
  };
  collect(draft.framework.definition);
  for (const d of draft.framework.dimensions) {
    collect(d.definition);
    for (const i of d.indicators) collect(i.description);
  }
  for (const e of draft.existing_scales) cited.add(e.work_key);
  for (const o of draft.orbiting_constructs) collect(o.definition);
  for (const t of draft.theory_choices) for (const a of t.alternatives) collect(a);

  const works = [...cited].map((workKey) => {
    const w = record.works.get(workKey);
    if (w === undefined) {
      throw new Error(`Work_Key ${workKey} is cited but absent from the Research_Record`);
    }
    return {
      workKey: w.workKey,
      title: w.title,
      authors: [...w.authors],
      year: w.year,
      doi: w.doi,
      containerTitle: w.containerTitle,
      sourceTool: w.sourceTool,
    };
  });

  const report: LiteratureReport = {
    brief,
    framework: {
      ...(revisedFramework ? { revisedAfterTheory: true as const } : {}),
      definition: toReportStatement(draft.framework.definition),
      dimensions: draft.framework.dimensions.map((d) => ({
        id: d.id,
        name: d.name,
        definition: toReportStatement(d.definition),
        indicators: d.indicators.map((i) => ({
          id: i.id,
          description: toReportStatement(i.description),
        })),
      })),
    },
    existingScales: draft.existing_scales.map((e) => {
      const doi = doiStatusOf(e, record);
      const catalogId = catalogScaleIds.get(e.id) ?? null;
      return {
        id: e.id,
        name: e.name,
        constructMeasured: e.construct_measured,
        ...(e.note === undefined ? {} : { note: e.note }),
        workKey: e.work_key,
        doi: doi.doi,
        doiStatus: doi.status,
        crossrefTitle: doi.crossrefWork?.title ?? null,
        licenseStatus: "unknown" as const,
        catalogScaleId: doi.status === "verified" ? catalogId : null,
        // "uncertain" when no scale_match entry exists: the match was not established.
        match: record.scaleMatches.get(e.id) ?? "uncertain",
      };
    }),
    existingScaleGate: { ...gate },
    orbitingConstructs: draft.orbiting_constructs.map((o, idx) => ({
      id: `oc${idx + 1}`,
      name: o.name,
      definition: toReportStatement(o.definition),
    })),
    theoryChoices: draft.theory_choices.map((t) => {
      const resolution = resolutions.get(t.id);
      if (resolution === undefined) {
        throw new Error(`Theory_Choice ${t.id} has no resolution`);
      }
      const mark = briefMarkOf(t);
      return {
        id: t.id,
        point: t.point,
        alternatives: t.alternatives.map(toReportStatement),
        // Absent for a draft stored before the brief marks existed.
        ...(t.brief_field === undefined
          ? {}
          : {
              briefField: t.brief_field,
              briefAlternativeIndex: mark === null ? null : mark.followsIndex,
            }),
        resolution: { ...resolution },
      };
    }),
    works,
  };
  return literatureReportSchema.parse(report);
}
