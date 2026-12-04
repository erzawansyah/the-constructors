/**
 * Text scans of the committed config files (design "Testing Strategy",
 * `committed-text.test.ts`; Requirements 2.2, 3.18, 5.3, 6.7 and the
 * permanent comment requirements 3.2, 3.8, 3.16, 3.22, 3.23, 3.24, 3.25,
 * 4.4, 5.8).
 *
 * Every assertion here is a permanent invariant that survives Owner_Edits:
 * the tests read the committed files and never assert an Initial_Content
 * value. Comment checks look only at YAML comment text (extracted with the
 * `yaml` lexer), never at values.
 *
 * Deliberately NOT checked: that the literature reference values (.78, .90,
 * .74, .88, .35) are absent from field values. That holds for Initial_Content,
 * but the owner may legitimately decide, for example, `i_cvi_threshold: 0.78`,
 * so such a check would break on a valid Owner_Edit. It was confirmed by the
 * creation-time review instead.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML, { Lexer } from "yaml";
import { CONFIG_FILES, type ConfigFileId } from "../files";
import { COMMITTED_CONFIG_DIR } from "./fixtures";

const CONFIG_FILE_IDS = Object.keys(CONFIG_FILES) as ConfigFileId[];

function readCommitted(file: ConfigFileId): string {
  return fs.readFileSync(
    path.join(COMMITTED_CONFIG_DIR, CONFIG_FILES[file].fileName),
    "utf8",
  );
}

/** One source line with its dotted key path (if the line holds a key) and comment text. */
interface LineInfo {
  keyPath: string | null;
  comment: string | null;
  commentOnly: boolean;
}

/** Comment text of one line, using the yaml lexer so `#` inside quoted values is ignored. */
function lineComment(line: string): string | null {
  for (const token of new Lexer().lex(line)) {
    if (token.startsWith("#")) return token.slice(1).trim();
  }
  return null;
}

/**
 * Splits a block-style YAML file into lines with dotted key paths, computed
 * from indentation. List items (`- x`) carry no key of their own.
 */
function analyse(text: string): LineInfo[] {
  const stack: { indent: number; key: string }[] = [];
  return text.split(/\r?\n/).map((line) => {
    const comment = lineComment(line);
    const trimmed = line.trim();
    const commentOnly = trimmed.startsWith("#");
    const match = /^(\s*)([A-Za-z0-9_]+):/.exec(line);
    if (commentOnly || !match) return { keyPath: null, comment, commentOnly };
    const indent = match[1].length;
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    stack.push({ indent, key: match[2] });
    return {
      keyPath: stack.map((s) => s.key).join("."),
      comment,
      commentOnly,
    };
  });
}

/** All comment text in a file, one entry per line that has a comment. */
function allComments(text: string): string[] {
  return analyse(text)
    .map((l) => l.comment)
    .filter((c): c is string => c !== null);
}

/**
 * Comment text attached to a key: the trailing comment on the key line plus
 * the contiguous comment-only lines directly above it, joined and normalised
 * (whitespace collapsed, lower case).
 */
function commentsFor(text: string, keyPath: string): string {
  const lines = analyse(text);
  const index = lines.findIndex((l) => l.keyPath === keyPath);
  if (index < 0) throw new Error(`Key '${keyPath}' not found in file`);
  const parts: string[] = [];
  for (let i = index - 1; i >= 0 && lines[i].commentOnly; i--) {
    parts.unshift(lines[i].comment ?? "");
  }
  if (lines[index].comment !== null) parts.push(lines[index].comment ?? "");
  return parts.join(" ").replace(/\s+/g, " ").toLowerCase();
}

/** Walks parsed YAML and yields every [key, value] pair at any depth. */
function* entries(node: unknown): Generator<[string, unknown]> {
  if (Array.isArray(node)) {
    for (const item of node) yield* entries(item);
  } else if (node !== null && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      yield [k, v];
      yield* entries(v);
    }
  }
}

describe("psychometric-procedure.yaml text", () => {
  const text = readCommitted("procedure");

  it("contains no cfa_reference_fit and no CFI, TLI, RMSEA or SRMR (3.18)", () => {
    for (const word of ["cfa_reference_fit", "CFI", "TLI", "RMSEA", "SRMR"]) {
      expect(text, word).not.toMatch(new RegExp(`\\b${word}\\b`, "i"));
    }
  });

  it("contains no persona demographics and no sampling_strategy (5.3)", () => {
    const forbiddenKeys = new Set([
      "name",
      "persona_name",
      "occupation",
      "age",
      "age_range",
      "gender",
      "demographics",
      "sampling_strategy",
    ]);
    const keys = [...entries(YAML.parse(text))].map(([k]) => k.toLowerCase());
    expect(keys.filter((k) => forbiddenKeys.has(k))).toEqual([]);
    expect(text).not.toMatch(/\bsampling_strategy\b/i);
    for (const word of ["occupation", "gender", "age_range", "demographic"]) {
      expect(text, word).not.toMatch(new RegExp(`\\b${word}`, "i"));
    }
  });

  it("marks target_items_per_dimension as a reference, not a quota (3.2)", () => {
    const c = commentsFor(text, "item_generation.target_items_per_dimension");
    expect(c).toMatch(/\breference\b/);
    expect(c).toMatch(/\bnot a quota\b/);
  });

  it("cites PRD FR-ITEM-9 on min_items_per_dimension (3.8)", () => {
    const c = commentsFor(text, "content_panel.min_items_per_dimension");
    expect(c).toMatch(/owner decision/);
    expect(c).toMatch(/\bfr-item-9\b/);
  });

  it("keeps the literature reference values in comments on the panel thresholds (3.16)", () => {
    const expected: [string, RegExp][] = [
      ["content_panel.i_cvi_threshold", /i-cvi\s*(>=|≥|>)\s*0?\.78\b/],
      ["content_panel.s_cvi_ave_threshold", /s-cvi\/ave\s*(>=|≥|>)\s*0?\.90\b/],
      ["content_panel.kappa_star_threshold", /k\*\s*(>=|≥|>)\s*0?\.74\b/],
      [
        "content_panel.definitional_correspondence_threshold",
        /\bc\s*(>=|≥|>)\s*0?\.88\b/,
      ],
      ["content_panel.distinctiveness_threshold", /\bd\s*(>=|≥|>)\s*0?\.35\b/],
    ];
    for (const [key, pattern] of expected) {
      expect(commentsFor(text, key), key).toMatch(pattern);
    }
    for (const key of [
      "content_panel.i_cvi_threshold",
      "content_panel.s_cvi_ave_threshold",
    ]) {
      expect(commentsFor(text, key), key).toMatch(/polit\s*&\s*beck\s*\(?2006/);
    }
    expect(commentsFor(text, "content_panel.kappa_star_threshold")).toMatch(
      /polit,\s*beck\s*&\s*owen\s*\(?2007/i,
    );
    for (const key of [
      "content_panel.definitional_correspondence_threshold",
      "content_panel.distinctiveness_threshold",
    ]) {
      const c = commentsFor(text, key);
      expect(c, key).toMatch(/colquitt et al\.?\s*\(?2019/);
      expect(c, key).toMatch(/pending owner verification/);
    }
  });

  it("cites the reference formats on the panel option lists (3.22, 3.23)", () => {
    const relevance = commentsFor(text, "content_panel.relevance_options");
    expect(relevance).toMatch(/reference format/);
    expect(relevance).toMatch(/4-point relevance scale/);
    expect(relevance).toMatch(/i-cvi/);
    expect(relevance).toMatch(/polit\s*&\s*beck\s*\(?2006/);

    const distinct = commentsFor(text, "content_panel.distinctiveness_options");
    expect(distinct).toMatch(/reference format/);
    expect(distinct).toMatch(/colquitt et al\.?\s*\(?2019/);
    expect(distinct).toMatch(/pending owner verification/);
  });

  it("documents that Uncertain is never coerced (3.24)", () => {
    const c = commentsFor(text, "content_panel");
    expect(c).toMatch(/"?uncertain"? rating is recorded as "?uncertain"?/);
    expect(c).toMatch(/never coerced/);
  });

  it("documents that uva_method accepts only mbr (4.4)", () => {
    const c = commentsFor(text, "structural_screening.uva_method");
    expect(c).toMatch(/accepts only "?mbr"?/);
  });

  it("names Appendix A as the source of the interview checklist (3.25)", () => {
    const c = commentsFor(text, "interview.checklist_items");
    expect(c).toMatch(/\bappendix a\b/i);
    expect(c).toMatch(/interviewer-agent requirements/);
  });

  it("labels simulation as technical rehearsal, not validation (5.8)", () => {
    const c = commentsFor(text, "simulation");
    expect(c).toMatch(
      /technical rehearsal \(smoke test\)\s*[—–-]+\s*not validation/,
    );
  });

  it("documents the uncertain_handling choices (5.4)", () => {
    const c = commentsFor(text, "simulation.uncertain_handling");
    expect(c).toMatch(/\bdisabled\b/);
    expect(c).toMatch(/\bmissing\b/);
    expect(c).toMatch(/\bfr-sim-3\b/);
  });
});

describe("model-config.yaml text (6.7)", () => {
  /*
   * Vendor and model names may not be written in code or tests (core rules),
   * so a blocklist of names is not possible. Instead the check is
   * self-referential: once the owner names vendors and models as values, none
   * of those values may appear in a comment of the same file. With every
   * value null (Initial_Content) the check passes trivially; it bites after
   * the Owner_Edit that names a vendor or model.
   */
  const text = readCommitted("model");

  it("has no vendor, model or provider value repeated in a comment", () => {
    const names = new Set<string>();
    for (const [k, v] of entries(YAML.parse(text))) {
      if (
        ["vendor", "model", "provider"].includes(k) &&
        typeof v === "string"
      ) {
        const name = v.trim().toLowerCase();
        if (name !== "") names.add(name);
      }
    }
    const comments = allComments(text).map((c) => c.toLowerCase());
    for (const name of names) {
      for (const comment of comments) {
        expect(comment.includes(name), `'${name}' in comment: ${comment}`).toBe(
          false,
        );
      }
    }
  });
});

describe("no secrets in config files (2.2)", () => {
  // Patterns target secret values, not words: model-config.yaml has
  // `max_tokens`, and comments say "API keys come from environment variables".
  const secretValuePatterns: RegExp[] = [
    /sk-[A-Za-z0-9_-]{20,}/,
    /sb_secret_[A-Za-z0-9_-]{8,}/,
    /sb_publishable_[A-Za-z0-9_-]{8,}/,
  ];

  for (const file of CONFIG_FILE_IDS) {
    const text = readCommitted(file);

    it(`${CONFIG_FILES[file].fileName} contains no secret-like value`, () => {
      for (const pattern of secretValuePatterns) {
        expect(text, String(pattern)).not.toMatch(pattern);
      }
    });

    it(`${CONFIG_FILES[file].fileName} has no *_api_key or *_secret key holding a string`, () => {
      const offenders = [...entries(YAML.parse(text))].filter(
        ([k, v]) =>
          /(^|_)(api_key|secret)$/i.test(k) &&
          typeof v === "string" &&
          v.trim() !== "",
      );
      expect(offenders.map(([k]) => k)).toEqual([]);
    });
  }
});
