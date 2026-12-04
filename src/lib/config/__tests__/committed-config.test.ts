/**
 * Structural tests of the committed config files in `app-config/`.
 *
 * Feature: config-structure. Validates: Requirements 14.10 (with 3.2, 3.4, 3.6,
 * 3.8, 3.10, 3.12, 3.14, 3.19, 3.20, 4.1, 5.1, 5.4, 5.6, 6.2, 6.5, 6.8, 7.1).
 *
 * Only permanent structural invariants are asserted, so every test stays green
 * after an Owner_Edit that replaces a `null` with a schema-valid value. No test
 * here checks that a value is `null` or equals a specific number, and
 * `getJudges` is never called on the committed file.
 *
 * "Key exists" means the key is present in the YAML mapping itself, checked on
 * the raw `YAML.parse` output with `Object.hasOwn`. The schemas accept absent
 * nullish keys, so schema validation alone would not prove presence.
 *
 * The committed files are only read, never written.
 */
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { EGA_CONTRACT_FIELDS } from "../ega";
import type { ConfigFileId } from "../files";
import { parseConfigText } from "../parse";
import {
  configFilePath,
  COMMITTED_CONFIG_DIR,
  readCommittedConfigText,
} from "./fixtures";

type Mapping = Record<string, unknown>;

function isMapping(value: unknown): value is Mapping {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Raw YAML document of a committed file, before schema validation. */
function readRaw(fileId: ConfigFileId): Mapping {
  const raw: unknown = YAML.parse(readCommittedConfigText(fileId), {
    uniqueKeys: true,
  });
  if (!isMapping(raw)) {
    throw new Error(`Committed ${fileId} config is not a YAML mapping`);
  }
  return raw;
}

/** True when every segment of the dotted path is an own key of a mapping in the document. */
function hasKeyPath(doc: Mapping, keyPath: string): boolean {
  let node: unknown = doc;
  for (const segment of keyPath.split(".")) {
    if (!isMapping(node) || !Object.hasOwn(node, segment)) {
      return false;
    }
    node = node[segment];
  }
  return true;
}

function getMapping(doc: Mapping, keyPath: string): Mapping {
  let node: unknown = doc;
  for (const segment of keyPath.split(".")) {
    if (!isMapping(node)) {
      throw new Error(`'${keyPath}' does not resolve to a mapping`);
    }
    node = node[segment];
  }
  if (!isMapping(node)) {
    throw new Error(`'${keyPath}' is not a mapping`);
  }
  return node;
}

function missingKeys(doc: Mapping, keyPaths: readonly string[]): string[] {
  return keyPaths.filter((keyPath) => !hasKeyPath(doc, keyPath));
}

// FR-LANG-2 split, copied from the procedure YAML sketch in design.md (D14).
const EXPECTED_DEFECT_FLAGS = [
  "double_barreled",
  "negation_multiple",
  "ambiguous_reference",
  "jargon",
  "identity_bias",
  "format_mismatch",
] as const;

const EXPECTED_ATTRIBUTE_FLAGS = [
  "negation_single",
  "direction",
  "absolute_term",
  "endorsement_extreme",
  "colloquial_or_dated",
  "wordy",
  "reading_load",
  "time_frame",
  "negative_affect_term",
  "evaluative_loading",
  "affect_without_object",
  "hypothetical",
  "indicator_fit",
  "surface_redundancy",
  "direction_mixed",
  "published_item_similarity",
] as const;

const PROCEDURE_REQUIRED_KEYS = [
  // 3.2, 3.4, 3.6
  "item_generation.target_items_per_dimension",
  "feedback_tiers.tier3_min",
  "feedback_tiers.tier2_min",
  "item_generation.pool_multiplier",
  "item_generation.max_pool_size",
  "simulation.persona_multiplier",
  // 3.8, 3.10
  "content_panel.min_items_per_dimension",
  "content_panel.i_cvi_threshold",
  "content_panel.s_cvi_ave_threshold",
  "content_panel.kappa_star_threshold",
  "content_panel.definitional_correspondence_threshold",
  "content_panel.distinctiveness_threshold",
  // 3.12, 3.14
  "content_panel.max_revision_rounds",
  "rewrite.max_rounds_business",
  "rewrite.max_rounds_scientist",
  "interview.max_iterations",
  "literature.max_iterations",
  "literature.min_citations_per_decision",
  // 3.20
  "content_panel.relevance_options",
  "content_panel.distinctiveness_options",
  // 5.1, 5.4, 5.6
  "simulation.latent_trait_distribution",
  "simulation.latent_trait_mean",
  "simulation.latent_trait_sd",
  "simulation.latent_factor_correlation",
  "simulation.sampling_seed",
  "simulation.uncertain_handling",
] as const;

const GENERATION_STAGES = [
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "persona_simulator",
  "reporter",
] as const;
const GENERATION_KEYS = [
  "vendor",
  "model",
  "temperature",
  "max_tokens",
  "timeout_seconds",
] as const;
const EMBEDDING_KEYS = ["provider", "model", "dimensions"] as const;
const JUDGE_KEYS = [
  "id",
  "vendor",
  "model",
  "temperature",
  "max_tokens",
  "timeout_seconds",
] as const;

const COPY_REQUIRED_KEYS = [
  "informed_consent.body",
  "clinical_warning.scientist.body",
  "clinical_warning.business.redirect_message",
] as const;

describe("committed config files: parse and schema validation (14.10)", () => {
  it.each<ConfigFileId>(["procedure", "model", "copy", "runtime"])(
    "%s file parses and validates",
    (fileId) => {
      const text = readCommittedConfigText(fileId);
      const sourcePath = configFilePath(COMMITTED_CONFIG_DIR, fileId);
      expect(() => parseConfigText(fileId, text, sourcePath)).not.toThrow();
    },
  );
});

describe("committed psychometric-procedure.yaml structure", () => {
  it("structural_screening keys in the file equal EGA_CONTRACT_FIELDS plus selection_order (4.1, 4.2)", () => {
    const section = getMapping(readRaw("procedure"), "structural_screening");
    expect(Object.keys(section).sort()).toEqual(
      [...EGA_CONTRACT_FIELDS, "selection_order"].sort(),
    );
  });

  it("selection_order is not an /ega contract field (never sent to R)", () => {
    expect(
      (EGA_CONTRACT_FIELDS as readonly string[]).includes("selection_order"),
    ).toBe(false);
  });

  it("contains every required key (3.2-3.14, 3.20, 5.1, 5.4, 5.6)", () => {
    expect(missingKeys(readRaw("procedure"), PROCEDURE_REQUIRED_KEYS)).toEqual(
      [],
    );
  });

  it("language_review flag lists match the FR-LANG-2 split (3.19)", () => {
    const review = getMapping(readRaw("procedure"), "language_review");
    expect(review.defect_flags).toEqual([...EXPECTED_DEFECT_FLAGS]);
    expect(review.attribute_flags).toEqual([...EXPECTED_ATTRIBUTE_FLAGS]);
    expect(review.defect_flags).toContain("negation_multiple");
    expect(review.attribute_flags).toContain("negation_single");
  });

  it("defect and attribute flag lists are disjoint and duplicate-free", () => {
    const review = getMapping(readRaw("procedure"), "language_review");
    const defects = review.defect_flags;
    const attributes = review.attribute_flags;
    if (!Array.isArray(defects) || !Array.isArray(attributes)) {
      throw new Error("language_review flag lists must be YAML sequences");
    }
    expect(defects.filter((flag) => attributes.includes(flag))).toEqual([]);
    expect(new Set(defects).size).toBe(defects.length);
    expect(new Set(attributes).size).toBe(attributes.length);
  });
});

describe("committed model-config.yaml structure", () => {
  it.each(GENERATION_STAGES)(
    "stages.%s has the generation keys (6.2)",
    (stage) => {
      const doc = readRaw("model");
      expect(
        missingKeys(
          doc,
          GENERATION_KEYS.map((key) => `stages.${stage}.${key}`),
        ),
      ).toEqual([]);
    },
  );

  it("embedding has provider, model and dimensions (6.5)", () => {
    expect(
      missingKeys(
        readRaw("model"),
        EMBEDDING_KEYS.map((key) => `embedding.${key}`),
      ),
    ).toEqual([]);
  });

  it("has the top-level structured_output_attempts key (17.1)", () => {
    expect(
      missingKeys(readRaw("model"), ["structured_output_attempts"]),
    ).toEqual([]);
  });

  it("every judge entry has id, vendor, model, temperature, max_tokens and timeout_seconds keys (6.8, 13.1)", () => {
    const judges = getMapping(readRaw("model"), "stages.content_panel").judges;
    if (!Array.isArray(judges)) {
      throw new Error("stages.content_panel.judges must be a YAML sequence");
    }
    expect(judges.length).toBeGreaterThan(0);
    judges.forEach((judge: unknown, index) => {
      if (!isMapping(judge)) {
        throw new Error(
          `stages.content_panel.judges.${index} must be a mapping`,
        );
      }
      expect(JUDGE_KEYS.filter((key) => !Object.hasOwn(judge, key))).toEqual(
        [],
      );
    });
  });
});

/** Value of a dotted key path in a raw document, or `undefined`. */
function valueAt(doc: Mapping, keyPath: string): unknown {
  let node: unknown = doc;
  for (const segment of keyPath.split(".")) {
    if (!isMapping(node)) return undefined;
    node = node[segment];
  }
  return node;
}

/** Inline comment text of the line that holds `leaf:` at the given YAML indent, within `text`. */
function inlineComment(text: string, leaf: string, indent: number): string {
  const prefix = `${" ".repeat(indent)}${leaf}:`;
  const line = text.split("\n").find((l) => l.startsWith(prefix));
  if (line === undefined) throw new Error(`no line starts with '${prefix}'`);
  const hash = line.indexOf(" #");
  return hash === -1 ? "" : line.slice(hash + 2);
}

// literature-agent Requirements 14.1-14.6, 14.9.
const NEW_RUNTIME_KEYS: readonly {
  path: string;
  leaf: string;
  indent: number;
}[] = [
  {
    path: "stages.literature_attempt_timeout_seconds",
    leaf: "literature_attempt_timeout_seconds",
    indent: 2,
  },
  {
    path: "literature_tools.openalex.timeout_seconds",
    leaf: "timeout_seconds",
    indent: 4,
  },
  {
    path: "literature_tools.openalex.min_interval_seconds",
    leaf: "min_interval_seconds",
    indent: 4,
  },
  {
    path: "literature_tools.crossref.timeout_seconds",
    leaf: "timeout_seconds",
    indent: 4,
  },
  {
    path: "literature_tools.crossref.min_interval_seconds",
    leaf: "min_interval_seconds",
    indent: 4,
  },
  {
    path: "literature_tools.semantic_scholar.timeout_seconds",
    leaf: "timeout_seconds",
    indent: 4,
  },
  {
    path: "literature_tools.semantic_scholar.min_interval_seconds",
    leaf: "min_interval_seconds",
    indent: 4,
  },
  {
    path: "literature_tools.max_results_per_search",
    leaf: "max_results_per_search",
    indent: 2,
  },
];

const NEW_COPY_OWNER_KEYS: readonly {
  path: string;
  leaf: string;
  indent: number;
}[] = [
  {
    path: "literature.existing_scale_question",
    leaf: "existing_scale_question",
    indent: 2,
  },
  { path: "literature.license_status.unknown", leaf: "unknown", indent: 4 },
  {
    path: "literature.doi_unverified_label",
    leaf: "doi_unverified_label",
    indent: 2,
  },
  {
    path: "pipeline_run.failed_literature_incomplete",
    leaf: "failed_literature_incomplete",
    indent: 2,
  },
];

// Design "Approved Drafted_Chrome_Key texts" (OD-L14, OD-L15), typed from the design.
const APPROVED_DRAFTED_CHROME_TEXTS: Readonly<Record<string, string>> = {
  "literature.option_use_existing_scale": "Use an existing scale",
  "literature.option_build_new_scale": "Build a new scale",
  "literature.doi_verified_label": "DOI found in Crossref",
  "literature.doi_missing_label": "no DOI",
  "literature.scale_list_item_template":
    "{scale_name}: {citation}. DOI: {doi} ({doi_status}). License: {license_status}",
};

const OWNER_RUNTIME_VALUES: Readonly<Record<string, number>> = {
  "stages.literature_attempt_timeout_seconds": 900,
  "literature_tools.openalex.timeout_seconds": 20,
  "literature_tools.openalex.min_interval_seconds": 1,
  "literature_tools.crossref.timeout_seconds": 20,
  "literature_tools.crossref.min_interval_seconds": 1,
  "literature_tools.semantic_scholar.timeout_seconds": 20,
  "literature_tools.semantic_scholar.min_interval_seconds": 3,
  "literature_tools.max_results_per_search": 10,
};
const OWNER_COPY_TEXTS: Readonly<Record<string, string>> = {
  "literature.existing_scale_question":
    "The committee found published scales that may already measure what you asked for:\n{scale_list}\nTheir licenses are unknown, so check them or contact the authors or publishers before use. Use an existing scale, or build a new one?",
  "literature.license_status.unknown": "License unknown",
  "literature.doi_unverified_label": "DOI not verified",
  "pipeline_run.failed_literature_incomplete":
    "The literature search did not finish within its step limit, so the run stopped. You can start a new run.",
};
describe("committed literature-agent keys (14.1-14.6, 14.9)", () => {
  it.each(NEW_RUNTIME_KEYS)(
    "runtime key $path equals the owner's value with no number in its comment",
    ({ path: keyPath, leaf, indent }) => {
      expect(valueAt(readRaw("runtime"), keyPath)).toBe(
        OWNER_RUNTIME_VALUES[keyPath],
      );
      expect(
        inlineComment(readCommittedConfigText("runtime"), leaf, indent),
      ).not.toMatch(/\d/);
    },
  );

  it.each(NEW_COPY_OWNER_KEYS)(
    "Owner_Wording_Key $path equals the owner's text with no number in its comment",
    ({ path: keyPath, leaf, indent }) => {
      expect(valueAt(readRaw("copy"), keyPath)).toBe(OWNER_COPY_TEXTS[keyPath]);
      expect(
        inlineComment(readCommittedConfigText("copy"), leaf, indent),
      ).not.toMatch(/\d/);
    },
  );

  it.each(Object.entries(APPROVED_DRAFTED_CHROME_TEXTS))(
    "Drafted_Chrome_Key %s equals its approved text",
    (keyPath, expected) => {
      expect(valueAt(readRaw("copy"), keyPath)).toBe(expected);
    },
  );
});

describe("committed copy-text.yaml structure", () => {
  it("has the consent and clinical warning body keys (7.1)", () => {
    expect(missingKeys(readRaw("copy"), COPY_REQUIRED_KEYS)).toEqual([]);
  });
});

// item-pool Requirements FR-ITEM-14.1, FR-ITEM-14.2, FR-ITEM-14.3, FR-LANG-7.3.
const ITEM_POOL_RUNTIME_KEYS: readonly {
  path: string;
  leaf: string;
  indent: number;
}[] = [
  {
    path: "stages.item_writer_attempt_timeout_seconds",
    leaf: "item_writer_attempt_timeout_seconds",
    indent: 2,
  },
  {
    path: "stages.language_reviewer_attempt_timeout_seconds",
    leaf: "language_reviewer_attempt_timeout_seconds",
    indent: 2,
  },
  { path: "decisions.max_concurrent", leaf: "max_concurrent", indent: 2 },
];

const ITEM_POOL_COPY_KEYS = [
  "pool.coverage_question",
  "pool.merge_question",
  "pool.committee_rationale",
  "pool.option_rewrite",
  "pool.option_merge",
  "pool.option_drop",
  "pool.option_continue",
  "pipeline_run.failed_pool_too_large",
  "pipeline_run.failed_language_flag_invalid",
] as const;

/** Flag criteria rewritten to name a context block (item-pool D-IP12). */
const REWRITTEN_FLAG_STAGES: ReadonlySet<string> = new Set([
  "language_flag_direction",
  "language_flag_direction_mixed",
  "language_flag_jargon",
  "language_flag_reading_load",
  "language_flag_endorsement_extreme",
]);
const ITEM_POOL_PROMPT_STAGES = [
  "item_writer_examples",
  "item_writer_revision",
  "language_trigger",
  "language_flag_double_barreled",
  "language_flag_negation",
  "language_flag_ambiguous_reference",
  "language_flag_jargon",
  "language_flag_identity_bias",
  "language_flag_format_mismatch",
  "language_flag_direction",
  "language_flag_absolute_term",
  "language_flag_endorsement_extreme",
  "language_flag_colloquial_or_dated",
  "language_flag_wordy",
  "language_flag_reading_load",
  "language_flag_time_frame",
  "language_flag_negative_affect_term",
  "language_flag_evaluative_loading",
  "language_flag_affect_without_object",
  "language_flag_hypothetical",
  "language_flag_indicator_fit",
  "language_flag_surface_redundancy",
  "language_flag_direction_mixed",
] as const;

describe("committed item-pool keys (FR-ITEM-14.1-14.3, FR-LANG-7.3)", () => {
  it.each(ITEM_POOL_RUNTIME_KEYS)(
    "runtime key $path is null or a positive number, with no number in its comment",
    ({ path: keyPath, leaf, indent }) => {
      expect(hasKeyPath(readRaw("runtime"), keyPath)).toBe(true);
      const value = valueAt(readRaw("runtime"), keyPath);
      expect(value === null || (typeof value === "number" && value > 0)).toBe(
        true,
      );
      expect(
        inlineComment(readCommittedConfigText("runtime"), leaf, indent),
      ).not.toMatch(/\d/);
    },
  );

  it.each(ITEM_POOL_COPY_KEYS)(
    "copy key %s is present and null or a non-empty string",
    (keyPath) => {
      expect(hasKeyPath(readRaw("copy"), keyPath)).toBe(true);
      const value = valueAt(readRaw("copy"), keyPath);
      expect(
        value === null || (typeof value === "string" && value.length > 0),
      ).toBe(true);
    },
  );

  it("every language_flags key is present and null or a non-empty string", () => {
    const flags = getMapping(readRaw("copy"), "language_flags");
    expect(Object.keys(flags).length).toBeGreaterThan(0);
    for (const [key, value] of Object.entries(flags)) {
      expect(
        value === null || (typeof value === "string" && value.length > 0),
        key,
      ).toBe(true);
    }
  });

  it("no comment in the item-pool copy sections or on the new pipeline_run keys holds a number", () => {
    const lines = readCommittedConfigText("copy").split("\n");
    const start = lines.findIndex((l) => l.startsWith("# Item pool coverage"));
    expect(start).toBeGreaterThanOrEqual(0);
    const poolComments = lines
      .slice(start)
      .filter((l) => l.includes("#"))
      .map((l) => l.slice(l.indexOf("#")))
      // The simulation band-text comment belongs to structural-and-rehearsal and cites FR-SIM-33.
      .filter((c) => !c.startsWith("# Simulation band texts"));
    expect(poolComments.length).toBeGreaterThan(0);
    for (const comment of poolComments) expect(comment).not.toMatch(/\d/);
    for (const leaf of [
      "failed_pool_too_large",
      "failed_language_flag_invalid",
    ]) {
      const index = lines.findIndex((l) => l.startsWith(`  ${leaf}:`));
      expect(index).toBeGreaterThan(0);
      expect(lines[index - 1]).toMatch(/^\s*#/);
      expect(lines[index - 1]).not.toMatch(/\d/);
      expect(inlineComment(lines.join("\n"), leaf, 2)).not.toMatch(/\d/);
    }
  });

  it.each(ITEM_POOL_PROMPT_STAGES)(
    "model-config prompt_versions.%s is the approved version string",
    (stage) => {
      expect(valueAt(readRaw("model"), `prompt_versions.${stage}`)).toBe(
        stage === "item_writer_examples" || REWRITTEN_FLAG_STAGES.has(stage)
          ? "0.2.0"
          : "0.1.0",
      );
    },
  );
});

// catalog-respondent FR-CAT-27, FR-CAT-28, FR-CAT-30: committed as null until the owner decides.
const CATALOG_RESPONDENT_COPY_KEYS = [
  "catalog.search_label",
  "catalog.search_placeholder",
  "catalog.search_button",
  "catalog.search_empty",
  "catalog.citation_label",
  "catalog.doi_label",
  "catalog.license_label",
  "catalog.license_status.open",
  "catalog.license_status.closed",
  "catalog.license_status.unknown",
  "respondent.intro_template",
] as const;

describe("committed catalog-respondent keys", () => {
  it.each(CATALOG_RESPONDENT_COPY_KEYS)(
    "copy key %s is present and null or a non-empty string",
    (keyPath) => {
      expect(hasKeyPath(readRaw("copy"), keyPath)).toBe(true);
      const value = valueAt(readRaw("copy"), keyPath);
      expect(
        value === null || (typeof value === "string" && value.length > 0),
      ).toBe(true);
    },
  );

  it("runtime key ui.catalog_search_max_chars is present and null or a positive integer", () => {
    expect(hasKeyPath(readRaw("runtime"), "ui.catalog_search_max_chars")).toBe(
      true,
    );
    const value = valueAt(readRaw("runtime"), "ui.catalog_search_max_chars");
    expect(
      value === null ||
        (typeof value === "number" && Number.isInteger(value) && value > 0),
    ).toBe(true);
  });
});

// Stage retry backoff after a transient provider error.
describe("committed stage retry backoff key", () => {
  it("runtime key stages.retry_backoff_seconds is null or a positive number, with no number in its comment", () => {
    const keyPath = "stages.retry_backoff_seconds";
    expect(hasKeyPath(readRaw("runtime"), keyPath)).toBe(true);
    const value = valueAt(readRaw("runtime"), keyPath);
    expect(value === null || (typeof value === "number" && value > 0)).toBe(
      true,
    );
    expect(
      inlineComment(
        readCommittedConfigText("runtime"),
        "retry_backoff_seconds",
        2,
      ),
    ).not.toMatch(/\d/);
  });
});
