/**
 * Brief-settled Theory_Choices (literature-agent Requirements 17 to 19). Pure.
 *
 * A Theory_Choice is brief-settled when the research turn marked it with a
 * checklist field of the Interview_Brief and marked one alternative as the one
 * that follows the brief. A draft stored before the marks existed has none, so
 * none of its choices is brief-settled. No threshold: "evidence points away"
 * means another alternative has strictly more distinct supporting works than
 * the alternative that follows the brief.
 */
import type { BriefField, DraftReport } from "./schemas";
import { distinctWorkCount } from "./works-merge";

export type DraftChoice = DraftReport["theory_choices"][number];

export interface BriefMark {
  readonly field: BriefField;
  /** Index of the alternative that follows the brief. */
  readonly followsIndex: number;
}

/** The brief mark of a choice, or null when it is not brief-settled. */
export function briefMarkOf(choice: DraftChoice): BriefMark | null {
  if (choice.brief_field === undefined || choice.brief_field === null) {
    return null;
  }
  const following = choice.alternatives
    .map((a, i) => (a.follows_brief === true ? i : -1))
    .filter((i) => i >= 0);
  if (following.length !== 1) return null;
  return { field: choice.brief_field, followsIndex: following[0] as number };
}

/** Whether another alternative has more distinct supporting works than the brief-following one. */
export function evidencePointsAway(
  choice: DraftChoice,
  canonical: ReadonlyMap<string, string>,
): boolean {
  const mark = briefMarkOf(choice);
  if (mark === null) return false;
  const support = (index: number): number =>
    distinctWorkCount(choice.alternatives[index]?.citations ?? [], canonical);
  const own = support(mark.followsIndex);
  return choice.alternatives.some(
    (_, i) => i !== mark.followsIndex && support(i) > own,
  );
}

/** Ids of the brief-settled choices whose evidence points away from the brief. */
export function departingChoiceIds(
  choices: readonly DraftChoice[],
  canonical: ReadonlyMap<string, string>,
): Set<string> {
  return new Set(
    choices.filter((c) => evidencePointsAway(c, canonical)).map((c) => c.id),
  );
}

/** Canonical Work_Keys cited by alternatives other than the brief-following one, minus those it also cites. */
export function worksPointingAway(
  choice: DraftChoice,
  canonical: ReadonlyMap<string, string>,
): string[] {
  const mark = briefMarkOf(choice);
  if (mark === null) return [];
  const key = (k: string): string => canonical.get(k) ?? k;
  const own = new Set(
    (choice.alternatives[mark.followsIndex]?.citations ?? []).map(key),
  );
  const away: string[] = [];
  choice.alternatives.forEach((alt, i) => {
    if (i === mark.followsIndex) return;
    for (const k of alt.citations.map(key)) {
      if (!own.has(k) && !away.includes(k)) away.push(k);
    }
  });
  return away;
}

export interface BriefFollowingDecision {
  readonly alternativeIndex: number;
  readonly rationale: string;
  readonly field: BriefField;
}

/**
 * The decision code takes for a brief-settled choice that is not asked: the
 * alternative that follows the brief. The rationale says so and names the
 * works that pointed to another alternative.
 */
export function briefFollowingDecision(
  choice: DraftChoice,
  canonical: ReadonlyMap<string, string>,
): BriefFollowingDecision {
  const mark = briefMarkOf(choice);
  if (mark === null) {
    throw new Error(`Theory_Choice ${choice.id} is not brief-settled.`);
  }
  const away = worksPointingAway(choice, canonical);
  const tension =
    away.length === 0
      ? "No cited work points to another alternative."
      : `Works that point to another alternative: ${away.join(", ")}.`;
  return {
    alternativeIndex: mark.followsIndex,
    field: mark.field,
    rationale: `Follows the interview brief (${mark.field}); the committee does not depart from the brief on this point. ${tension}`,
  };
}
