import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  type FileMap,
  extractSpecifiers,
  findClientModules,
  findViolations,
  formatViolation,
  hasUseClientDirective,
  resolveSpecifier,
} from "./import-graph";

// Requirements 4.4, 15.1, 15.4, 15.5.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/** Files a client module must never reach (Requirement 15.4). */
const CLIENT_FORBIDDEN: ReadonlySet<string> = new Set([
  "src/agents/models/factory.ts",
  "src/agents/decision/decide.ts",
  "src/agents/trace/supabase-sink.ts",
  "src/lib/supabase/admin.ts",
  "src/lib/supabase/service-role.ts",
  // ui-shell Requirement 13.4: copy() reads the config loader, server only.
  "src/lib/copy/copy.ts",
  // pipeline-skeleton task 10.1: the worker side runs in plain Node and is
  // never reachable from a client module.
  "src/pipeline/traceability.ts",
  "src/pipeline/claim.ts",
  "src/pipeline/worker.ts",
  // structural-and-rehearsal: worker-safe server modules (no server-only, so
  // the worker and structural:live can import them in plain Node). They must
  // never be reachable from a 'use client' module.
  "src/lib/embeddings/client.ts",
  "src/lib/embeddings/providers.ts",
  "src/lib/r-service/client.ts",
]);

/** Nodes no module in `src/agents/` may reach (Requirement 15.1). */
const AGENTS_FORBIDDEN: ReadonlySet<string> = new Set([
  "server-only",
  "src/lib/supabase/admin.ts",
  "src/lib/supabase/service-role.ts",
]);

function collectSources(dir: string, out: Map<string, string>): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name === "__tests__") continue;
      collectSources(join(dir, entry.name), out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      const path = join(dir, entry.name);
      out.set(
        relative(ROOT, path).split("\\").join("/"),
        readFileSync(path, "utf8"),
      );
    }
  }
}

function loadSrc(): FileMap {
  const files = new Map<string, string>();
  collectSources(join(ROOT, "src"), files);
  return files;
}

/** run-screen Requirements 12.7, 13.3: server-only run-screen modules. */
const RUN_SCREEN_SERVER_ONLY: readonly string[] = [
  "src/pipeline/read-model.ts",
  "src/lib/run-screen/project.ts",
  "src/lib/run-screen/run-date.ts",
];

/** Every value module under src/pipeline/ plus the run-screen server modules. */
function runScreenForbidden(files: FileMap): Set<string> {
  return new Set<string>([
    ...CLIENT_FORBIDDEN,
    ...RUN_SCREEN_SERVER_ONLY,
    ...[...files.keys()].filter((p) => p.startsWith("src/pipeline/")),
  ]);
}

describe("client boundary on the real tree", () => {
  const files = loadSrc();

  it("scans a non-empty file list", () => {
    expect(files.size).toBeGreaterThan(0);
    const clients = findClientModules(files);
    console.info(
      `client-boundary: scanned ${files.size} files, ${clients.length} client modules`,
    );
  });

  it('no "use client" module reaches the server-side modules (15.4)', () => {
    const clients = findClientModules(files);
    const violations = findViolations(files, clients, CLIENT_FORBIDDEN);
    expect(violations.map(formatViolation)).toEqual([]);
  });

  it("no module in src/agents/ reaches server-only, admin.ts or service-role.ts (15.1)", () => {
    const agentFiles = [...files.keys()]
      .filter((p) => p.startsWith("src/agents/"))
      .sort();
    const violations = findViolations(files, agentFiles, AGENTS_FORBIDDEN);
    // interviewer-agent design, "Stage adapter / real deps": real-deps.ts uses
    // the worker-safe createServiceRoleClient (not admin.ts, which imports
    // server-only). Exactly this one edge to service-role.ts is allowed;
    // server-only and admin.ts stay forbidden for it.
    const allowed = new Set([
      "src/agents/interviewer/real-deps.ts -> src/lib/supabase/service-role.ts",
      "src/agents/literature/real-deps.ts -> src/lib/supabase/service-role.ts",
      "src/agents/item-writer/real-deps.ts -> src/lib/supabase/service-role.ts",
      "src/agents/language-reviewer/real-deps.ts -> src/lib/supabase/service-role.ts",
      "src/agents/content-panel/real-deps.ts -> src/lib/supabase/service-role.ts",
      "src/agents/structural/real-deps.ts -> src/lib/supabase/service-role.ts",
      "src/agents/simulation/real-deps.ts -> src/lib/supabase/service-role.ts",
      "src/agents/reporter/real-deps.ts -> src/lib/supabase/service-role.ts", // report-and-review
      "src/agents/reporter/backfill-deps.ts -> src/lib/supabase/service-role.ts", // worker-side wiring of report:backfill
      // The item-pool live smoke mains build their deps with createReal*Deps, so
      // their chains end in the same real-deps edge.
      "src/agents/item-writer/live/main.ts -> src/agents/item-writer/real-deps.ts -> src/lib/supabase/service-role.ts",
      "src/agents/item-writer/live/live-items.ts -> src/agents/item-writer/live/main.ts -> src/agents/item-writer/real-deps.ts -> src/lib/supabase/service-role.ts",
      "src/agents/language-reviewer/live/main.ts -> src/agents/language-reviewer/real-deps.ts -> src/lib/supabase/service-role.ts",
      "src/agents/language-reviewer/live/live-language.ts -> src/agents/language-reviewer/live/main.ts -> src/agents/language-reviewer/real-deps.ts -> src/lib/supabase/service-role.ts",
      "src/agents/content-panel/live/live-panel.ts -> src/agents/content-panel/real-deps.ts -> src/lib/supabase/service-role.ts",
    ]);
    expect(
      violations.map(formatViolation).filter((v) => !allowed.has(v)),
    ).toEqual([]);
  });
});

describe("ui-shell client boundary over the whole src tree (13.4, 6.9)", () => {
  const files = loadSrc();

  it('no "use client" module (.ts or .tsx) reaches copy(), any src/agents module, admin.ts or service-role.ts', () => {
    const forbidden = new Set<string>([
      "src/lib/copy/copy.ts",
      "src/lib/supabase/admin.ts",
      "src/lib/supabase/service-role.ts",
      ...[...files.keys()].filter((p) => p.startsWith("src/agents/")),
    ]);
    const violations = findViolations(
      files,
      findClientModules(files),
      forbidden,
    );
    expect(violations.map(formatViolation)).toEqual([]);
  });

  // pipeline-skeleton design, "Start_Path and Cancel_Path": Start and Cancel
  // are server actions that use the Service_Role_Client through admin.ts.
  it("admin.ts is imported only by server actions under src/app/actions (submit, pipeline-run)", () => {
    const adminPath = "src/lib/supabase/admin.ts";
    expect(files.has(adminPath)).toBe(true);
    const importers = [...files.entries()]
      .filter(
        ([path, source]) =>
          path !== adminPath &&
          extractSpecifiers(source).some(
            (s) => resolveSpecifier(s, path, files) === adminPath,
          ),
      )
      .map(([path]) => path)
      .sort();
    expect(importers).toEqual([
      "src/app/actions/pipeline-run.ts",
      "src/app/actions/submit.ts",
    ]);
  });
});

describe("run-screen client boundary (12.7, 13.3)", () => {
  const files = loadSrc();

  it("the run-screen server modules exist in the file map", () => {
    for (const p of RUN_SCREEN_SERVER_ONLY) expect(files.has(p)).toBe(true);
  });

  it("the whole-tree walk covers the run-screen client modules", () => {
    const clients = new Set(findClientModules(files));
    for (const p of [
      "src/components/organisms/MeasureBox.tsx",
      "src/components/organisms/SignOutButton.tsx",
      "src/components/organisms/RunScreen.tsx",
      "src/components/organisms/QuestionPanel.tsx",
      "src/components/organisms/CancelControl.tsx",
      "src/lib/run-screen/use-run-poller.ts",
    ]) {
      expect(clients.has(p), p).toBe(true);
    }
  });

  it("no client module reaches src/pipeline/**, project.ts or run-date.ts", () => {
    const violations = findViolations(
      files,
      findClientModules(files),
      runScreenForbidden(files),
    );
    expect(violations.map(formatViolation)).toEqual([]);
  });

  it("reports a client file that imports project.ts", () => {
    const mem: FileMap = new Map([
      [
        "src/components/organisms/Bad.tsx",
        '"use client";\nimport { project } from "@/lib/run-screen/project";\n',
      ],
      ["src/lib/run-screen/project.ts", "export const project = 1;\n"],
    ]);
    const violations = findViolations(
      mem,
      findClientModules(mem),
      runScreenForbidden(mem),
    );
    expect(violations.map((v) => v.chain)).toEqual([
      ["src/components/organisms/Bad.tsx", "src/lib/run-screen/project.ts"],
    ]);
  });
});

describe("import graph functions", () => {
  it("detects the directive after comments and blank lines, in either quote style", () => {
    expect(hasUseClientDirective('"use client";\nexport const a = 1;')).toBe(
      true,
    );
    expect(hasUseClientDirective("// c\n\n/* b */\n'use client'\n")).toBe(true);
    expect(hasUseClientDirective('import x from "y";\n"use client";')).toBe(
      false,
    );
    expect(hasUseClientDirective("export const a = 1;")).toBe(false);
  });

  it("extracts the four import forms and skips comments and type-only imports", () => {
    const source = [
      'import a from "./a";',
      'import { b,\n  c } from "@/b";',
      'import "side-effect";',
      'export * from "./d";',
      'export { e } from "./e";',
      'const f = import("./f");',
      '// import z from "./commented";',
      'import type { T } from "./types-only";',
    ].join("\n");
    expect(extractSpecifiers(source).sort()).toEqual(
      ["./a", "@/b", "side-effect", "./d", "./e", "./f"].sort(),
    );
  });

  it("resolves relative and @/ specifiers and leaves bare packages as leaves", () => {
    const files: FileMap = new Map([
      ["src/a/x.ts", ""],
      ["src/a/y/index.tsx", ""],
    ]);
    expect(resolveSpecifier("./x", "src/a/main.ts", files)).toBe("src/a/x.ts");
    expect(resolveSpecifier("./y", "src/a/main.ts", files)).toBe(
      "src/a/y/index.tsx",
    );
    expect(resolveSpecifier("@/a/x", "src/app/p.tsx", files)).toBe(
      "src/a/x.ts",
    );
    expect(resolveSpecifier("../a/x", "src/app/p.tsx", files)).toBe(
      "src/a/x.ts",
    );
    expect(resolveSpecifier("server-only", "src/a/main.ts", files)).toBe(
      "server-only",
    );
  });
});

describe("failure path on an in-memory graph with a known violation", () => {
  const files: FileMap = new Map([
    [
      "src/app/widget.tsx",
      '"use client";\nimport { helper } from "@/lib/helper";\n',
    ],
    [
      "src/lib/helper.ts",
      'import { build } from "../agents/models/factory";\nexport const helper = build;\n',
    ],
    [
      "src/agents/models/factory.ts",
      'import "server-only";\nexport const build = 1;\n',
    ],
    [
      "src/app/server-page.tsx",
      'import { build } from "@/agents/models/factory";\n',
    ],
  ]);

  it("reports the import chain from the client module to the forbidden file", () => {
    const violations = findViolations(
      files,
      findClientModules(files),
      CLIENT_FORBIDDEN,
    );
    expect(violations).toHaveLength(1);
    expect(violations[0].chain).toEqual([
      "src/app/widget.tsx",
      "src/lib/helper.ts",
      "src/agents/models/factory.ts",
    ]);
  });

  it("reports a module in src/agents/ that reaches server-only", () => {
    const violations = findViolations(
      files,
      ["src/agents/models/factory.ts"],
      AGENTS_FORBIDDEN,
    );
    expect(violations.map(formatViolation)).toEqual([
      "src/agents/models/factory.ts -> server-only",
    ]);
  });

  it("does not flag a server module that is not reachable from a client module", () => {
    const clean: FileMap = new Map([
      ["src/app/widget.tsx", '"use client";\nimport "./other";\n'],
      ["src/app/other.ts", "export const o = 1;\n"],
      ["src/app/server-page.tsx", 'import "@/agents/models/factory";\n'],
      ["src/agents/models/factory.ts", "export const build = 1;\n"],
    ]);
    expect(
      findViolations(clean, findClientModules(clean), CLIENT_FORBIDDEN),
    ).toEqual([]);
  });
});
