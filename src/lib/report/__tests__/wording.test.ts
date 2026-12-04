/**
 * Source scan of the report and review code (report-and-review task 9.5,
 * FR-REP-41, FR-REP-42, FR-REP-43, FR-REV-25).
 * - No string literal holds valid, validated, validity, reliable, diagnosis,
 *   diagnostic or pilot (a copy key such as `validity_ladder.draft` is allowed).
 * - No `dangerouslySetInnerHTML`.
 * - No respondent table or count is read.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

const DIRS = [
  "src/components/organisms/report",
  "src/lib/report",
  "src/agents/reporter",
  "src/lib/review",
  "src/app/runs/[id]/report",
];
const FILES = [
  "src/components/molecules/ReportSection.tsx",
  "src/components/molecules/ReportTable.tsx",
  "src/components/molecules/MetricValue.tsx",
  "src/components/molecules/PrintButton.tsx",
  "src/components/molecules/ItemLabelChip.tsx",
  "src/components/molecules/ItemEditRow.tsx",
  "src/components/molecules/DimensionWarning.tsx",
  "src/components/molecules/RenameScaleForm.tsx",
  "src/components/organisms/ReviewItems.tsx",
  "src/components/organisms/ReviewHeader.tsx",
  "src/components/organisms/PublishForm.tsx",
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "__tests__" || name === "node_modules") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

const files = [...DIRS.flatMap((d) => walk(join(ROOT, d))), ...FILES.map((f) => join(ROOT, f))];

const BANNED = /\b(valid|validated|validity|reliable|diagnosis|diagnostic|pilot)\b/i;
const LITERAL = /(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
/** A copy key or an identifier-like value: no whitespace. */
const KEY_LIKE = /^[A-Za-z0-9_.@/-]+$/;

function codeOnly(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line))
    .join("\n");
}

describe("report and review wording scan", () => {
  it("scans a non-empty file set", () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it("no string literal writes a banned word (FR-REP-41)", () => {
    const hits: string[] = [];
    for (const file of files) {
      for (const m of codeOnly(readFileSync(file, "utf8")).matchAll(LITERAL)) {
        const value = m[2];
        if (BANNED.test(value) && !KEY_LIKE.test(value)) {
          hits.push(`${relative(ROOT, file)}: ${value}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("no file uses dangerouslySetInnerHTML (FR-REP-42)", () => {
    const hits = files.filter((f) => /dangerouslySetInnerHTML/.test(codeOnly(readFileSync(f, "utf8"))));
    expect(hits.map((f) => relative(ROOT, f))).toEqual([]);
  });

  it("no file reads human_responses or response_count (FR-REP-43)", () => {
    const hits = files.filter((f) => /human_responses|response_count/.test(codeOnly(readFileSync(f, "utf8"))));
    expect(hits.map((f) => relative(ROOT, f))).toEqual([]);
  });
});
