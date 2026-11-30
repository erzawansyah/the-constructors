// Feature: agent-foundation, Property 15: Client-boundary reachability matches a reference walk
/**
 * Property 15 (Requirement 15.4). The import-graph functions are pure, so
 * they run on generated in-memory file maps. No file system access.
 *
 * Reference: the generator keeps the intended edges as data (the model), and
 * the expected result is computed from that model with an iterative
 * depth-first search. The reference never parses source text, so it is
 * independent of the specifier extraction and resolution under test.
 *
 * Arbitrary names checked against the installed fast-check 4.11.0 type
 * definitions (node_modules/fast-check/lib/**\/*.d.ts): `integer`, `boolean`,
 * `constantFrom`, `array`, `subarray`, `tuple`, `oneof`, `record`, `assert`,
 * `property`, `constant`, `chain` (Arbitrary method).
 *
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  buildGraph,
  findClientModules,
  findViolations,
  type FileMap,
} from "./import-graph";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

type Directive = "none" | "double" | "single" | "after-comment" | "late";
type Style = "named" | "side-effect" | "reexport" | "dynamic" | "type-only";
type Target =
  | { readonly kind: "file"; readonly index: number; readonly alias: boolean }
  | { readonly kind: "bare"; readonly name: string };
type EdgeSpec = { readonly target: Target; readonly style: Style };
type NodeSpec = { readonly directive: Directive; readonly edges: readonly EdgeSpec[] };
type Model = {
  readonly nodes: readonly NodeSpec[];
  readonly forbiddenFiles: readonly number[];
  readonly forbidBare: boolean;
};

const DIRS = ["a", "b", "a/c", "b/c/d"] as const;
const BARE_NAMES = ["server-only", "zod", "@strands-agents/sdk"] as const;

function pathOf(index: number): string {
  return `src/${DIRS[index % DIRS.length]}/m${index}.ts`;
}

function relative(from: string, to: string): string {
  const fromDir = from.split("/").slice(0, -1);
  const toParts = to.replace(/\.ts$/, "").split("/");
  let common = 0;
  while (
    common < fromDir.length &&
    common < toParts.length - 1 &&
    fromDir[common] === toParts[common]
  ) {
    common += 1;
  }
  const ups = fromDir.length - common;
  const rest = toParts.slice(common).join("/");
  return ups === 0 ? `./${rest}` : `${"../".repeat(ups)}${rest}`;
}

function specifierOf(from: string, target: Target): string {
  if (target.kind === "bare") return target.name;
  const to = pathOf(target.index);
  return target.alias ? `@/${to.slice("src/".length).replace(/\.ts$/, "")}` : relative(from, to);
}

function lineOf(from: string, edge: EdgeSpec): string {
  const spec = JSON.stringify(specifierOf(from, edge.target));
  switch (edge.style) {
    case "named":
      return `import { x } from ${spec};`;
    case "side-effect":
      return `import ${spec};`;
    case "reexport":
      return `export * from ${spec};`;
    case "dynamic":
      return `const lazy = () => import(${spec});`;
    case "type-only":
      return `import type { T } from ${spec};`;
  }
}

function sourceOf(index: number, node: NodeSpec): string {
  const from = pathOf(index);
  const lines = node.edges.map((edge) => lineOf(from, edge));
  const body = "export const value = 1;";
  switch (node.directive) {
    case "none":
      return [...lines, body].join("\n");
    case "double":
      return ['"use client";', ...lines, body].join("\n");
    case "single":
      return ["'use client'", ...lines, body].join("\n");
    case "after-comment":
      return ["// header", "/* block */", '"use client";', ...lines, body].join("\n");
    case "late":
      // Not the first statement, so not a directive.
      return ["export const first = 0;", '"use client";', ...lines, body].join("\n");
  }
}

function toFileMap(model: Model): FileMap {
  return new Map(model.nodes.map((node, i) => [pathOf(i), sourceOf(i, node)] as const));
}

function nodeName(target: Target): string {
  return target.kind === "bare" ? target.name : pathOf(target.index);
}

function isClient(node: NodeSpec): boolean {
  return node.directive !== "none" && node.directive !== "late";
}

/** Edges the checker is documented to follow: everything except type-only imports. */
function modelEdges(model: Model, name: string): string[] {
  const index = model.nodes.findIndex((_, i) => pathOf(i) === name);
  if (index === -1) return [];
  return model.nodes[index].edges
    .filter((edge) => edge.style !== "type-only")
    .map((edge) => nodeName(edge.target));
}

function forbiddenSet(model: Model): Set<string> {
  const set = new Set(model.forbiddenFiles.map(pathOf));
  if (model.forbidBare) set.add("server-only");
  return set;
}

/** Reference reachability: iterative DFS, true when a forbidden node is reachable (or is the start). */
function referenceReaches(model: Model, start: string, forbidden: Set<string>): boolean {
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length > 0) {
    const node = stack.pop() as string;
    if (seen.has(node)) continue;
    seen.add(node);
    if (forbidden.has(node)) return true;
    stack.push(...modelEdges(model, node));
  }
  return false;
}

const targetArb = (count: number): fc.Arbitrary<Target> =>
  fc.oneof(
    fc.record({
      kind: fc.constant("file" as const),
      index: fc.integer({ min: 0, max: count - 1 }),
      alias: fc.boolean(),
    }),
    fc.record({ kind: fc.constant("bare" as const), name: fc.constantFrom(...BARE_NAMES) }),
  );

const edgeArb = (count: number): fc.Arbitrary<EdgeSpec> =>
  fc.record({
    target: targetArb(count),
    style: fc.constantFrom<Style>("named", "side-effect", "reexport", "dynamic", "type-only"),
  });

const modelArb: fc.Arbitrary<Model> = fc.integer({ min: 1, max: 8 }).chain((count) =>
  fc.record({
    nodes: fc.array(
      fc.record({
        directive: fc.constantFrom<Directive>("none", "double", "single", "after-comment", "late"),
        edges: fc.array(edgeArb(count), { maxLength: 4 }),
      }),
      { minLength: count, maxLength: count },
    ),
    forbiddenFiles: fc.subarray(Array.from({ length: count }, (_, i) => i)),
    forbidBare: fc.boolean(),
  }),
);

describe("Property 15: client-boundary reachability matches a reference walk", () => {
  it("reports a violation exactly when a reference walk reaches a forbidden node, with valid chains", () => {
    fc.assert(
      fc.property(modelArb, (model) => {
        const files = toFileMap(model);
        const forbidden = forbiddenSet(model);

        const expectedClients = model.nodes
          .map((node, i) => (isClient(node) ? pathOf(i) : null))
          .filter((p): p is string => p !== null)
          .sort();
        const clients = findClientModules(files);
        expect(clients).toEqual(expectedClients);

        const violations = findViolations(files, clients, forbidden);
        const expectedStarts = expectedClients.filter((c) =>
          referenceReaches(model, c, forbidden),
        );
        expect(violations.map((v) => v.start)).toEqual(expectedStarts);

        const graph = buildGraph(files);
        for (const { start, chain } of violations) {
          expect(chain[0]).toBe(start);
          expect(forbidden.has(chain[chain.length - 1])).toBe(true);
          for (let i = 0; i + 1 < chain.length; i += 1) {
            expect(modelEdges(model, chain[i])).toContain(chain[i + 1]);
            expect(graph.get(chain[i])).toContain(chain[i + 1]);
          }
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });
});
