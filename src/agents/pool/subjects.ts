/**
 * The only place that builds Pool_Entry subjects (item-pool design
 * "Entry schemas", subject table).
 */
import { ITEM_ID_PATTERN } from "./ids";
import type {
  CoverageDecision,
  ItemStatusPayload,
  ItemVersion,
  LanguageFlagPayload,
  NewPoolEntry,
  PoolEntry,
  RevisionRequest,
} from "./schemas";

export function itemVersionSubject(
  p: Pick<ItemVersion, "itemId" | "version">,
): string {
  return `${p.itemId}@v${p.version}`;
}

export function itemStatusSubject(p: ItemStatusPayload): string {
  return `${p.itemId}:${p.status}:${p.stage}:r${p.round}`;
}

export function languageFlagSubject(p: LanguageFlagPayload): string {
  if (p.part === "quote") {
    return `${p.itemId}@v${p.version}:${p.decisionKey}:quote`;
  }
  switch (p.scope) {
    case "item":
      if (p.itemId === null || p.version === null) {
        throw new Error(
          "language_flag decision with scope item needs itemId and version",
        );
      }
      return `${p.itemId}@v${p.version}:${p.decisionKey}`;
    case "dimension":
      if (p.dimensionId === null) {
        throw new Error(
          "language_flag decision with scope dimension needs dimensionId",
        );
      }
      return `dimension:${p.dimensionId}#r${p.round}:${p.decisionKey}`;
    case "scale":
      return `scale#r${p.round}:${p.decisionKey}`;
  }
}

export function revisionRequestSubject(
  p: Pick<RevisionRequest, "itemId" | "version">,
): string {
  return `${p.itemId}@v${p.version}`;
}

export function coverageDecisionSubject(
  p: Pick<CoverageDecision, "dimensionId" | "round">,
): string {
  return `${p.dimensionId}#r${p.round}`;
}

export function judgeRatingSubject(
  judge: number,
  itemId: string,
  version: number,
  criterion: string,
): string {
  return `judge_${judge}:${itemId}@v${version}:${criterion}`;
}

export function panelVerdictSubject(itemId: string, version: number): string {
  return `panel:${itemId}@v${version}:verdict`;
}

const JUDGE_SUBJECT = /^judge_[1-9][0-9]*:(it-[1-9][0-9]*)@v[1-9][0-9]*:.+$/;
const PANEL_SUBJECT = /^panel:(it-[1-9][0-9]*)@v[1-9][0-9]*:verdict$/;

function label(entry: { kind: string; subject: string }): string {
  const seq = "seq" in entry ? String(entry.seq) : "unassigned";
  return `entry (seq ${seq}, kind ${entry.kind}, subject ${entry.subject})`;
}

/**
 * The subject the entry must carry. For `structural_result` and `selection`
 * (payloads owned by later specs) the stored subject is returned unchanged.
 * A `panel_rating` is accepted only in one of the two subject forms; any
 * other subject throws naming the entry.
 */
export function expectedSubject(entry: PoolEntry | NewPoolEntry): string {
  switch (entry.kind) {
    case "item_version":
      return itemVersionSubject(entry.payload);
    case "item_status":
      return itemStatusSubject(entry.payload);
    case "language_flag":
      return languageFlagSubject(entry.payload);
    case "revision_request":
      return revisionRequestSubject(entry.payload);
    case "coverage_decision":
      return coverageDecisionSubject(entry.payload);
    case "panel_rating": {
      const s = entry.subject;
      if (
        (JUDGE_SUBJECT.test(s) || PANEL_SUBJECT.test(s)) &&
        ITEM_ID_PATTERN.test(
          (JUDGE_SUBJECT.exec(s) ?? PANEL_SUBJECT.exec(s))?.[1] ?? "",
        )
      ) {
        return s;
      }
      throw new Error(
        `panel_rating ${label(entry)} has a subject that is neither judge_<n>:<itemId>@v<version>:<criterion> nor panel:<itemId>@v<version>:verdict`,
      );
    }
    case "structural_result":
    case "selection":
      return entry.subject;
  }
}
