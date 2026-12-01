import fc from "fast-check";
import { describe, it } from "vitest";

import {
  type FileMap,
  findClientModules,
  findViolations,
} from "./import-graph";

// Feature: ui-shell, Property 9: Client components never reach privileged modules
// Validates: Requirements 13.4
//
// Pure test over synthetic in-memory file maps; no file system access.
// fast-check 4.x: fc.record, fc.array, fc.boolean, fc.integer, fc.constantFrom,
// fc.uniqueArray, fc.assert, fc.property (verified against the installed package types).

/** TEST ONLY: fixed seed so a failure reproduces. */
const SEED = 20260209;
const NUM_RUNS = 200;

const DIRS = ["a", "b", "c"] as const;

type Spec = {
  readonly size: number;
  readonly dirs: readonly number[];
  readonly tsx: readonly boolean[];
  readonly client: readonly boolean[];
  readonly forbidden: readonly boolean[];
  readonly edges: readonly (readonly [number, number, number])[];
};

const specArb: fc.Arbitrary<Spec> = fc
  .integer({ min: 1, max: 12 })
  .chain((size) =>
    fc.record({
      size: fc.constant(size),
      dirs: fc.array(fc.integer({ min: 0, max: DIRS.length - 1 }), {
        minLength: size,
        maxLength: size,
      }),
      tsx: fc.array(fc.boolean(), { minLength: size, maxLength: size }),
      client: fc.array(fc.boolean(), { minLength: size, maxLength: size }),
      forbidden: fc.array(fc.boolean(), { minLength: size, maxLength: size }),
      // [from, to, import style]; cycles, self-edges and duplicates allowed.
      edges: fc.array(
        fc.tuple(
          fc.integer({ min: 0, max: size - 1 }),
          fc.integer({ min: 0, max: size - 1 }),
          fc.integer({ min: 0, max: 1 }),
        ),
        { maxLength: size * 3 },
      ),
    }),
  );

function pathOf(spec: Spec, i: number): string {
  return `src/${DIRS[spec.dirs[i]]}/n${i}${spec.tsx[i] ? ".tsx" : ".ts"}`;
}

function build(spec: Spec): {
  files: FileMap;
  forbidden: Set<string>;
  clients: string[];
  reaches: (i: number) => boolean;
} {
  const out = new Map<string, string>();
  for (let i = 0; i < spec.size; i += 1) {
    const lines: string[] = [];
    if (spec.client[i]) lines.push('"use client";');
    for (const [from, to, style] of spec.edges) {
      if (from !== i) continue;
      const target = `n${to}`;
      const sameDir = spec.dirs[from] === spec.dirs[to];
      const spec2 =
        style === 0
          ? `@/${DIRS[spec.dirs[to]]}/${target}`
          : sameDir
            ? `./${target}`
            : `../${DIRS[spec.dirs[to]]}/${target}`;
      lines.push(`import { x${to} } from "${spec2}";`);
    }
    lines.push(`export const v${i} = ${i};`);
    out.set(pathOf(spec, i), lines.join("\n") + "\n");
  }
  const forbidden = new Set<string>();
  for (let i = 0; i < spec.size; i += 1) {
    if (spec.forbidden[i]) forbidden.add(pathOf(spec, i));
  }
  const clients: string[] = [];
  for (let i = 0; i < spec.size; i += 1) {
    if (spec.client[i]) clients.push(pathOf(spec, i));
  }
  clients.sort();

  // Independent oracle: iterative reachability over the raw edge list.
  const reaches = (start: number): boolean => {
    const seen = new Set<number>([start]);
    const stack = [start];
    while (stack.length > 0) {
      const node = stack.pop() as number;
      if (spec.forbidden[node]) return true;
      for (const [from, to] of spec.edges) {
        if (from === node && !seen.has(to)) {
          seen.add(to);
          stack.push(to);
        }
      }
    }
    return false;
  };
  return { files: out, forbidden, clients, reaches };
}

describe("Feature: ui-shell, Property 9: Client components never reach privileged modules", () => {
  it("flags a client module exactly when a forbidden module is reachable from it", () => {
    fc.assert(
      fc.property(specArb, (spec) => {
        const { files, forbidden, clients, reaches } = build(spec);

        // The directive scan finds exactly the generated client roots.
        if (
          JSON.stringify(findClientModules(files)) !== JSON.stringify(clients)
        ) {
          return false;
        }

        const violations = findViolations(files, clients, forbidden);
        const flagged = new Set(violations.map((v) => v.start));

        const expected = new Set<string>();
        for (let i = 0; i < spec.size; i += 1) {
          if (spec.client[i] && reaches(i)) expected.add(pathOf(spec, i));
        }
        if (flagged.size !== expected.size) return false;
        for (const p of expected) if (!flagged.has(p)) return false;

        // Each reported chain is a real import path ending at a forbidden node.
        const index = new Map<string, number>();
        for (let i = 0; i < spec.size; i += 1) index.set(pathOf(spec, i), i);
        for (const { start, chain } of violations) {
          if (chain[0] !== start) return false;
          if (!forbidden.has(chain[chain.length - 1])) return false;
          for (let k = 0; k + 1 < chain.length; k += 1) {
            const from = index.get(chain[k]);
            const to = index.get(chain[k + 1]);
            if (from === undefined || to === undefined) return false;
            if (!spec.edges.some(([f, t]) => f === from && t === to)) {
              return false;
            }
          }
        }
        return true;
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });

  it("never flags a graph whose forbidden set is empty", () => {
    fc.assert(
      fc.property(specArb, (spec) => {
        const { files, clients } = build(spec);
        return findViolations(files, clients, new Set()).length === 0;
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });
});
