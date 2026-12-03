/**
 * Pure import-graph functions over a virtual file map (Requirements 15.1, 15.4).
 *
 * Keys of a file map are POSIX paths relative to the repository root
 * (for example `src/agents/models/factory.ts`); values are file sources.
 * Nothing here touches the file system, so the same code runs on the real
 * tree and on small in-memory graphs.
 *
 * Node names in the graph are either file-map keys or, for specifiers that
 * match no file (bare packages such as `server-only`), the specifier itself.
 * Those unresolved names are leaves: they have no outgoing edges.
 *
 * Type-only imports (`import type`, `export type ... from`) are erased at
 * compile time and cannot put code in a bundle, so they create no edge.
 */

export type FileMap = ReadonlyMap<string, string>;

export type Violation = {
  /** File the walk started from. */
  readonly start: string;
  /** Import chain from `start` to the forbidden node, both ends included. */
  readonly chain: readonly string[];
};

const RESOLVE_SUFFIXES = [".ts", ".tsx", "/index.ts", "/index.tsx"] as const;

/**
 * Replace comments with spaces, keeping string and template literals intact
 * so `//` inside a URL string is not mistaken for a comment.
 */
export function stripComments(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
    } else if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
      out += " ";
    } else if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < source.length && source[i] !== quote) {
        if (source[i] === "\\" && i + 1 < source.length) {
          out += source[i];
          i += 1;
        }
        out += source[i];
        i += 1;
      }
      if (i < source.length) {
        out += quote;
        i += 1;
      }
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

/**
 * True when the first statement, after comments, blank lines and a BOM, is
 * the directive `"use client"` or `'use client'`.
 */
export function hasUseClientDirective(source: string): boolean {
  let i = 0;
  const n = source.length;
  if (source.charCodeAt(0) === 0xfeff) i = 1;
  for (;;) {
    while (i < n && /\s/.test(source[i])) i += 1;
    if (source.startsWith("//", i)) {
      while (i < n && source[i] !== "\n") i += 1;
    } else if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      if (end === -1) return false;
      i = end + 2;
    } else {
      break;
    }
  }
  const match = /^(["'])use client\1/.exec(source.slice(i));
  return match !== null;
}

const IMPORT_FROM =
  /\bimport\s+(?!type\b)[^'"();]*?\bfrom\s*(["'])([^"'\n]+)\1/g;
const SIDE_EFFECT_IMPORT = /\bimport\s*(["'])([^"'\n]+)\1/g;
const EXPORT_FROM =
  /\bexport\s+(?!type\b)[^'"();]*?\bfrom\s*(["'])([^"'\n]+)\1/g;
const DYNAMIC_IMPORT = /\bimport\s*\(\s*(["'])([^"'\n]+)\1\s*\)/g;

/** Specifiers of static imports, side-effect imports, re-exports and string-literal `import()`. */
export function extractSpecifiers(source: string): string[] {
  const code = stripComments(source);
  const found = new Set<string>();
  for (const pattern of [
    IMPORT_FROM,
    SIDE_EFFECT_IMPORT,
    EXPORT_FROM,
    DYNAMIC_IMPORT,
  ]) {
    for (const match of code.matchAll(pattern)) {
      found.add(match[2]);
    }
  }
  return [...found];
}

function dirname(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

/** Join and normalize POSIX segments; `..` above the root is dropped. */
function normalize(path: string): string {
  const parts: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return parts.join("/");
}

/**
 * Resolve a specifier imported from `fromPath`. Relative specifiers and the
 * `@/` alias (tsconfig `paths`: `@/*` to `src/*`) resolve to a key of `files`
 * via `x`, `x.ts`, `x.tsx`, `x/index.ts`, `x/index.tsx`. Anything else, and
 * any relative or alias specifier with no matching file, is returned
 * unchanged (relative ones normalized) as a leaf name.
 */
export function resolveSpecifier(
  specifier: string,
  fromPath: string,
  files: FileMap,
): string {
  let base: string;
  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    base = normalize(`${dirname(fromPath)}/${specifier}`);
  } else if (specifier.startsWith("@/")) {
    base = normalize(`src/${specifier.slice(2)}`);
  } else {
    return specifier;
  }
  if (files.has(base)) return base;
  for (const suffix of RESOLVE_SUFFIXES) {
    if (files.has(`${base}${suffix}`)) return `${base}${suffix}`;
  }
  return base;
}

/** Adjacency list: every file maps to the resolved nodes it imports. */
export function buildGraph(files: FileMap): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  for (const [path, source] of files) {
    const edges = new Set<string>();
    for (const specifier of extractSpecifiers(source)) {
      edges.add(resolveSpecifier(specifier, path, files));
    }
    graph.set(path, [...edges]);
  }
  return graph;
}

/** Paths of every file whose first statement is the `"use client"` directive, sorted. */
export function findClientModules(files: FileMap): string[] {
  return [...files]
    .filter(([, source]) => hasUseClientDirective(source))
    .map(([path]) => path)
    .sort();
}

/**
 * Breadth-first walk from `start`. Returns the shortest import chain
 * (start first, forbidden node last) or `null` when no forbidden node is reachable.
 * A forbidden `start` yields a one-element chain.
 */
export function findChain(
  graph: ReadonlyMap<string, readonly string[]>,
  start: string,
  forbidden: ReadonlySet<string>,
): string[] | null {
  if (forbidden.has(start)) return [start];
  const parent = new Map<string, string>();
  const seen = new Set<string>([start]);
  const queue: string[] = [start];
  for (let head = 0; head < queue.length; head += 1) {
    const node = queue[head];
    for (const next of graph.get(node) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      parent.set(next, node);
      if (forbidden.has(next)) {
        const chain = [next];
        let cursor = node;
        for (;;) {
          chain.unshift(cursor);
          const up = parent.get(cursor);
          if (up === undefined) break;
          cursor = up;
        }
        return chain;
      }
      queue.push(next);
    }
  }
  return null;
}

/** One violation per start that reaches a forbidden node, in `starts` order. */
export function findViolations(
  files: FileMap,
  starts: readonly string[],
  forbidden: ReadonlySet<string>,
): Violation[] {
  const graph = buildGraph(files);
  const violations: Violation[] = [];
  for (const start of starts) {
    const chain = findChain(graph, start, forbidden);
    if (chain !== null) violations.push({ start, chain });
  }
  return violations;
}

export function formatViolation(violation: Violation): string {
  return violation.chain.join(" -> ");
}
