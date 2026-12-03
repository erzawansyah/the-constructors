/**
 * Grounding_Check (literature-agent design "Grounding_Check", Requirement 4).
 *
 * Pure function of the draft and the Research_Record. Reads no message text of
 * a model or tool: only Work_Keys, Tool_Call_Record ids, tool names, outcomes,
 * Work lists and Normalized_DOIs.
 */
import { SEARCH_TOOLS } from "./schemas";
import { workDoi } from "./works-merge";
import type { DraftModelOutput, ResearchRecord, Statement } from "./schemas";

/** Readable path such as `framework.dimensions[2].definition`. */
export type StatementPath = string;

export type GroundingIssue =
  | { kind: "unknown_work_key"; statement: StatementPath; workKey: string }
  | { kind: "basis_missing"; statement: StatementPath }
  | {
      kind: "basis_invalid";
      statement: StatementPath;
      toolCallId: string;
      reason: "unknown" | "not_search" | "not_ok" | "returned_works";
    }
  | { kind: "flag_mismatch"; statement: StatementPath }
  | { kind: "too_few_citations"; statement: StatementPath; distinct: number }
  | { kind: "no_citation"; statement: StatementPath }
  | { kind: "scale_work_unknown"; entry: number; workKey: string };

/** The part of the Research_Record the check reads. */
export type ResearchRecordView = Pick<ResearchRecord, "works" | "toolCalls">;

const SEARCH_TOOL_SET: ReadonlySet<string> = new Set(SEARCH_TOOLS);

/** Identity of a Work: its Normalized_DOI when it has one, else its Work_Key (OD-L17). */
function identityOf(
  record: ResearchRecordView,
  workKey: string,
): string | null {
  const work = record.works.get(workKey);
  if (work === undefined) return null;
  // Normalized DOI of the stored value or of the tool's raw value (Requirement 18).
  const doi = workDoi(work);
  return doi !== null ? `doi:${doi}` : `key:${work.workKey}`;
}

/** Whether the Tool_Call_Record returned at least one Work (OD-L3). */
function returnedWorks(record: ResearchRecordView, callId: string): boolean {
  const call = record.toolCalls.get(callId);
  if (call !== undefined && call.workKeys.length > 0) return true;
  for (const work of record.works.values()) {
    if (work.toolCallId === callId) return true;
  }
  return false;
}

/** Pure. Empty list = accepted. Reads no message text. */
export function checkGrounding(
  draft: DraftModelOutput,
  record: ResearchRecordView,
  citationMinimum: number,
): readonly GroundingIssue[] {
  const issues: GroundingIssue[] = [];

  /**
   * Checks one statement. `minimum` is the number of distinct citation
   * identities needed when the statement is not a Model_Knowledge_Statement.
   */
  const checkStatement = (
    statement: Statement,
    path: StatementPath,
    minimum: number,
  ): void => {
    let statementValid = true;

    const known = new Set<string>();
    for (const key of statement.citations) {
      const identity = identityOf(record, key);
      if (identity === null) {
        issues.push({
          kind: "unknown_work_key",
          statement: path,
          workKey: key,
        });
        statementValid = false;
      } else {
        known.add(identity);
      }
    }

    if (statement.model_knowledge) {
      if (statement.citations.length > 0) {
        issues.push({ kind: "flag_mismatch", statement: path });
        statementValid = false;
      }
      if (statement.empty_search_basis.length === 0) {
        issues.push({ kind: "basis_missing", statement: path });
        statementValid = false;
      }
      for (const id of statement.empty_search_basis) {
        const call = record.toolCalls.get(id);
        let reason:
          | "unknown"
          | "not_search"
          | "not_ok"
          | "returned_works"
          | null = null;
        if (call === undefined) reason = "unknown";
        else if (!SEARCH_TOOL_SET.has(call.tool)) reason = "not_search";
        else if (call.outcome !== "ok") reason = "not_ok";
        else if (returnedWorks(record, id)) reason = "returned_works";
        if (reason !== null) {
          issues.push({
            kind: "basis_invalid",
            statement: path,
            toolCallId: id,
            reason,
          });
          statementValid = false;
        }
      }
      return; // counts as zero citations (4.9)
    }

    if (statement.empty_search_basis.length > 0) {
      issues.push({ kind: "flag_mismatch", statement: path });
      return;
    }
    if (!statementValid) return; // unknown keys already reported
    if (minimum <= 1) {
      if (known.size < 1) issues.push({ kind: "no_citation", statement: path });
    } else if (known.size < minimum) {
      issues.push({
        kind: "too_few_citations",
        statement: path,
        distinct: known.size,
      });
    }
  };

  // Definition and dimension definitions: citationMinimum (4.5). The minimum
  // is passed as given; a minimum below one still needs one citation or
  // model knowledge, because 4.7's floor applies to every statement.
  checkStatement(
    draft.framework.definition,
    "framework.definition",
    citationMinimum,
  );
  draft.framework.dimensions.forEach((dimension, i) => {
    checkStatement(
      dimension.definition,
      `framework.dimensions[${i}].definition`,
      citationMinimum,
    );
    dimension.indicators.forEach((indicator, j) => {
      checkStatement(
        indicator.description,
        `framework.dimensions[${i}].indicators[${j}].description`,
        1,
      );
    });
  });
  draft.orbiting_constructs.forEach((construct, i) => {
    checkStatement(
      construct.definition,
      `orbiting_constructs[${i}].definition`,
      1,
    );
  });
  draft.theory_choices.forEach((choice, i) => {
    choice.alternatives.forEach((alternative, j) => {
      checkStatement(alternative, `theory_choices[${i}].alternatives[${j}]`, 1);
    });
  });
  draft.existing_scales.forEach((scale, i) => {
    if (!record.works.has(scale.work_key)) {
      issues.push({
        kind: "scale_work_unknown",
        entry: i,
        workKey: scale.work_key,
      });
    }
  });

  return issues;
}

/** Splits `a.b[2].c` into `["a", "b", 2, "c"]`. */
function toZodPath(path: string): (string | number)[] {
  const out: (string | number)[] = [];
  for (const m of path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)) {
    if (m[2] !== undefined) out.push(Number(m[2]));
    else if (m[1] !== undefined) out.push(m[1]);
  }
  return out;
}

/** Minimal shape of a Zod refinement context. */
export interface IssueSink {
  addIssue(issue: {
    code: "custom";
    message: string;
    path: (string | number)[];
  }): void;
}

function describe(issue: GroundingIssue): { path: string; message: string } {
  switch (issue.kind) {
    case "unknown_work_key":
      return {
        path: issue.statement,
        message: `Statement ${issue.statement} cites ${issue.workKey}, which is not a Work_Key of this run's research record. Cite only Work_Keys returned by the tools.`,
      };
    case "basis_missing":
      return {
        path: issue.statement,
        message: `Statement ${issue.statement} is marked model_knowledge but names no search in empty_search_basis. Name the search calls that returned no Works, or cite a Work_Key.`,
      };
    case "basis_invalid": {
      const why = {
        unknown: "is not a Tool_Call_Record of this run",
        not_search: "is not a search call",
        not_ok: "did not end with outcome ok",
        returned_works: "returned one or more Works",
      }[issue.reason];
      return {
        path: issue.statement,
        message: `Statement ${issue.statement} names ${issue.toolCallId} in empty_search_basis, which ${why}.`,
      };
    }
    case "flag_mismatch":
      return {
        path: issue.statement,
        message: `Statement ${issue.statement} has a model_knowledge flag that disagrees with its citations or empty_search_basis. A model_knowledge statement has no citations and a non-empty basis; any other statement has an empty basis.`,
      };
    case "too_few_citations":
      return {
        path: issue.statement,
        message: `Statement ${issue.statement} has ${issue.distinct} distinct cited publications, fewer than the required minimum. Cite more distinct Works or mark it model_knowledge with the searches that returned no Works.`,
      };
    case "no_citation":
      return {
        path: issue.statement,
        message: `Statement ${issue.statement} has no citation. Cite a Work_Key or mark it model_knowledge with the searches that returned no Works.`,
      };
    case "scale_work_unknown":
      return {
        path: `existing_scales[${issue.entry}].work_key`,
        message: `Existing scale entry ${issue.entry} names ${issue.workKey}, which is not a Work_Key of this run's research record.`,
      };
  }
}

/** Adds one Zod custom issue per GroundingIssue, with its path and a message naming the statement and the Work_Key or Tool_Call_Record id. */
export function reportIssues(
  issues: readonly GroundingIssue[],
  ctx: IssueSink,
): void {
  for (const issue of issues) {
    const { path, message } = describe(issue);
    ctx.addIssue({ code: "custom", message, path: toZodPath(path) });
  }
}

/**
 * Ids of the search calls that ended `ok` and returned no Works: the calls a
 * Model_Knowledge_Statement may name in `empty_search_basis`.
 */
export function emptySearchCallIds(record: ResearchRecordView): string[] {
  const ids: string[] = [];
  for (const [id, call] of record.toolCalls) {
    if (
      SEARCH_TOOL_SET.has(call.tool) &&
      call.outcome === "ok" &&
      !returnedWorks(record, id)
    ) {
      ids.push(id);
    }
  }
  return ids;
}
