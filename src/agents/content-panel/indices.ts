// Pure content-panel index functions (FR-PANEL-17 to FR-PANEL-21). No IO, no config reads.

export type UncertainRule = "count_as_not_relevant" | "exclude_from_denominator";
export type RatingAnswer = string; // an option, or the literal "uncertain"

export interface Tally {
  a: number;
  n: number;
  uncertain: number;
}

const UNCERTAIN = "uncertain";

/**
 * a: answers in `relevant`; "uncertain" never counts as relevant.
 * n: answers.length (count_as_not_relevant) or answers.length - uncertain (exclude_from_denominator).
 */
export function tally(
  answers: readonly RatingAnswer[],
  relevant: ReadonlySet<string>,
  rule: UncertainRule,
): Tally {
  let a = 0;
  let uncertain = 0;
  for (const answer of answers) {
    if (answer === UNCERTAIN) {
      uncertain += 1;
    } else if (relevant.has(answer)) {
      a += 1;
    }
  }
  const n = rule === "exclude_from_denominator" ? answers.length - uncertain : answers.length;
  return { a, n, uncertain };
}

export function iCvi(t: Tally): number | null {
  return t.n === 0 ? null : t.a / t.n;
}

// shortcut: n <= 50 keeps C(n, a) below 2^53; a Panel is a handful of Judges. Upgrade to BigInt if a panel ever exceeds 50.
// Source of the formula: Polit, Beck & Owen (2007) as cited by Almanasreh et al. (2019); owner verified it 4 Dec 2026 (OD-CP-2b, closed).
export function chanceAgreement(n: number, a: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(a)) {
    throw new RangeError(`chanceAgreement: n and a must be integers (n=${n}, a=${a})`);
  }
  if (n < 1 || n > 50) {
    throw new RangeError(`chanceAgreement: n must be between 1 and 50 (n=${n})`);
  }
  if (a < 0 || a > n) {
    throw new RangeError(`chanceAgreement: a must be between 0 and n (n=${n}, a=${a})`);
  }
  const k = Math.min(a, n - a);
  let binomial = 1;
  for (let i = 1; i <= k; i += 1) {
    // Each intermediate value is an exact integer: binomial * (n - k + i) is divisible by i.
    binomial = (binomial * (n - k + i)) / i;
  }
  return binomial * 0.5 ** n;
}

export function modifiedKappa(i: number, pc: number): number | null {
  return pc >= 1 ? null : (i - pc) / (1 - pc);
}

export function sCviAve(values: readonly (number | null)[]): number | null {
  const present = values.filter((v): v is number => v !== null);
  if (present.length === 0) return null;
  let sum = 0;
  for (const v of present) sum += v;
  return sum / present.length;
}

export function attainableICviValues(judgeCount: number): number[] {
  if (!Number.isInteger(judgeCount) || judgeCount < 1) {
    throw new RangeError(`attainableICviValues: judgeCount must be a positive integer (got ${judgeCount})`);
  }
  const values: number[] = [];
  for (let a = 0; a <= judgeCount; a += 1) values.push(a / judgeCount);
  return values;
}
