/**
 * Derived placeholder values: numbers and lists computed from the config, so
 * the prose never repeats a count that a settings change would make stale.
 */
import { getByPath, getJudges, type LoadOptions } from "../../src/lib/config";

/** Joins values as "a, b, c and d"; one value stays alone, two read "a and b". */
export function formatList(values: readonly string[]): string {
  if (values.length <= 1) return values.join("");
  const head = values.slice(0, -1).join(", ");
  return `${head} and ${values[values.length - 1]}`;
}

function stringList(path: string, options?: LoadOptions): string[] {
  const value = getByPath("procedure", path, options);
  if (!Array.isArray(value)) throw new Error(`${path} is not a list`);
  return value.map(String);
}

/** Every I-CVI value a panel of `judges` judges can produce: k / n for k = 0..n. */
export function attainableICvi(judges: number): string {
  const values: string[] = [];
  for (let k = 0; k <= judges; k += 1) values.push((k / judges).toFixed(2));
  return formatList(values);
}

type Derive = (options?: LoadOptions) => string;

const DERIVED: Record<string, Derive> = {
  checklist_count: (o) => String(stringList("interview.checklist_items", o).length),
  judge_count: (o) => String(getJudges(o).length),
  response_points: (o) =>
    String(stringList("item_generation.response_format.options", o).length),
  active_flag_count: (o) =>
    String(stringList("language_review.active_flags", o).length),
  // Defect flags are the flags that make an item fail; only those that are
  // also active (checked by the reviewer) count here.
  defect_flag_count: (o) => {
    const active = stringList("language_review.active_flags", o);
    return String(
      stringList("language_review.defect_flags", o).filter((f) =>
        active.includes(f),
      ).length,
    );
  },
  attainable_i_cvi: (o) => {
    const judges = getJudges(o).length;
    if (judges < 1) throw new Error("the content panel has no judges");
    return attainableICvi(judges);
  },
};

/** The derived value `name`, or undefined for an unknown name. */
export function derived(name: string, options?: LoadOptions): string | undefined {
  return Object.hasOwn(DERIVED, name) ? DERIVED[name](options) : undefined;
}
