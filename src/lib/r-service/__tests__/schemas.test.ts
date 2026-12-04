/**
 * Contract examples for the R service schemas. Every value is TEST ONLY: the
 * response examples are written here for shape checks, not recorded from R
 * (the R fixtures hold expected values only). Request checks beyond the
 * contract (positive-integer boot_iterations, non-negative integer
 * random_seed, non-empty strings, equal lengths) are client-side checks; these
 * tests do not claim that R enforces them.
 */
import { describe, expect, it } from "vitest";

import { EGA_CONTRACT_FIELDS } from "../../config/ega-contract";
import {
  cfaRequestSchema,
  cfaResponseSchema,
  egaRequestSchema,
  egaResponseSchema,
  healthResponseSchema,
  rErrorBodySchema,
} from "../schemas";

// TEST ONLY config values; not owner decisions.
const egaConfig = () => ({
  wto_threshold: 0.5,
  stability_threshold: 0.5,
  boot_iterations: 10,
  network_method: "test-method",
  community_algorithm: "test-algorithm",
  random_seed: 1,
  uva_method: "mbr",
  bootstrap_type: "test-type",
});

const egaRequest = () => ({
  embeddings: [
    [0.1, -0.2, 0.3],
    [0.2, -0.1, 0.4],
    [0.3, 0.2, -0.1],
  ],
  item_ids: ["it_1", "it_2", "it_3"],
  intended_dimensions: [0, 0, 1],
  config: egaConfig(),
});

const egaResponse = () => ({
  status: "success" as const,
  uva: {
    removed_items: ["it_2"],
    removed_wto_scores: { it_2: { redundant_with: "it_1", wto: 0.31 } },
    reason: "weighted topological overlap >= <wto_threshold>",
    last_pass_discarded: false,
  },
  bootega: {
    removed_items: ["it_3"],
    removed_stability_scores: { it_3: 0.61 },
    reason:
      "stability < <stability_threshold> over <boot_iterations> iterations",
    stability_per_item: { it_1: 0.92, it_3: 0.61 },
  },
  retained_items: ["it_1"],
  nmi: { initial: 0.68, final: 0.84 },
});

const cfaSuccess = () => ({
  status: "success" as const,
  fit_variant: "scaled_robust" as const,
  fit_indices: {
    chisq: 42.3,
    df: 24,
    pvalue: 0.012,
    cfi: 0.976,
    tli: 0.968,
    rmsea: 0.048,
    rmsea_ci_lower: 0.021,
    rmsea_ci_upper: 0.072,
    srmr: 0.035,
  },
  loadings: { F1: { it_1: 0.78, it_2: 0.82 }, F2: { it_3: 0.71, it_4: 0.7 } },
  factor_correlations: { F1_F2: 0.54 },
  warnings: [],
});

describe("r-service schemas: examples", () => {
  it("parses the health body", () => {
    expect(
      healthResponseSchema.parse({
        status: "ok",
        timestamp: "2026-01-01T00:00:00Z",
      }),
    ).toEqual({ status: "ok", timestamp: "2026-01-01T00:00:00Z" });
  });

  it("parses an /ega request and its config keys equal EGA_CONTRACT_FIELDS", () => {
    const parsed = egaRequestSchema.parse(egaRequest());
    expect(Object.keys(parsed.config).sort()).toEqual(
      [...EGA_CONTRACT_FIELDS].sort(),
    );
  });

  it("parses an /ega success response", () => {
    expect(egaResponseSchema.parse(egaResponse())).toEqual(egaResponse());
  });

  it("parses null numbers and a null redundant_with", () => {
    const res = egaResponse();
    const withNulls = {
      ...res,
      uva: {
        ...res.uva,
        removed_wto_scores: { it_2: { redundant_with: null, wto: null } },
      },
      bootega: {
        ...res.bootega,
        removed_stability_scores: { it_3: null },
        stability_per_item: { it_1: null },
      },
      nmi: { initial: null, final: null },
    };
    expect(egaResponseSchema.parse(withNulls)).toEqual(withNulls);
  });

  it("parses a /cfa success with null fit indices and loadings", () => {
    const ok = cfaSuccess();
    const withNulls = {
      ...ok,
      fit_indices: { ...ok.fit_indices, pvalue: null, cfi: null },
      loadings: { F1: { it_1: null } },
      factor_correlations: { F1_F2: null },
    };
    expect(cfaResponseSchema.parse(withNulls)).toEqual(withNulls);
  });

  it("parses a /cfa warning, with and without partial fit indices", () => {
    const base = {
      status: "warning" as const,
      message: "Model did not converge",
      lavaan_warnings: ["w1"],
    };
    expect(
      cfaResponseSchema.parse({ ...base, partial_fit_indices: {} }).status,
    ).toBe("warning");
    expect(
      cfaResponseSchema.parse({
        ...base,
        partial_fit_indices: { chisq: 1.5, cfi: null },
      }).status,
    ).toBe("warning");
  });

  it("parses a /cfa request with integer responses", () => {
    const req = {
      responses: [
        [1, 2],
        [3, 4],
      ],
      item_ids: ["it_1", "it_2"],
      model_specification: {
        factors: [{ name: "F1", items: ["it_1", "it_2"] }],
      },
      ordinal: true,
    };
    expect(cfaRequestSchema.parse(req)).toEqual(req);
  });

  it("rejects non-integer cfa responses", () => {
    const result = cfaRequestSchema.safeParse({
      responses: [
        [1.5, 2],
        [3, 4],
      ],
      item_ids: ["it_1", "it_2"],
      model_specification: {
        factors: [{ name: "F1", items: ["it_1", "it_2"] }],
      },
      ordinal: true,
    });
    expect(result.success).toBe(false);
  });
});

describe("r-service schemas: failures name the field path", () => {
  it("rejects an extra key in a response", () => {
    const result = egaResponseSchema.safeParse({ ...egaResponse(), extra: 1 });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(JSON.stringify(result.error.issues)).toContain("extra");
    }
  });

  it("rejects an extra key in the request config", () => {
    const req = egaRequest();
    const result = egaRequestSchema.safeParse({
      ...req,
      config: { ...req.config, selection_order: ["i_cvi"] },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(JSON.stringify(result.error.issues)).toContain("selection_order");
    }
  });

  it("rejects a missing or non-boolean uva.last_pass_discarded with its path", () => {
    const { last_pass_discarded: _flag, ...uvaRest } = egaResponse().uva;
    void _flag;
    for (const uva of [uvaRest, { ...uvaRest, last_pass_discarded: "true" }]) {
      const result = egaResponseSchema.safeParse({ ...egaResponse(), uva });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(
          result.error.issues.some(
            (i) => i.path.join(".") === "uva.last_pass_discarded",
          ),
        ).toBe(true);
      }
    }
  });
  it("rejects a missing status with path [status]", () => {
    const { status: _status, ...rest } = egaResponse();
    void _status;
    const result = egaResponseSchema.safeParse(rest);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === "status")).toBe(
        true,
      );
    }
  });

  it("rejects a wrong status with path [status]", () => {
    const result = egaResponseSchema.safeParse({
      ...egaResponse(),
      status: "warning",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === "status")).toBe(
        true,
      );
    }
  });

  it("rejects an unknown cfa status", () => {
    expect(
      cfaResponseSchema.safeParse({ ...cfaSuccess(), status: "error" }).success,
    ).toBe(false);
  });

  it("rejects a request with unequal lengths", () => {
    const req = egaRequest();
    const a = egaRequestSchema.safeParse({
      ...req,
      item_ids: ["it_1", "it_2"],
    });
    expect(a.success).toBe(false);
    if (!a.success)
      expect(a.error.issues.some((i) => i.path[0] === "item_ids")).toBe(true);

    const b = egaRequestSchema.safeParse({
      ...req,
      intended_dimensions: [0, 1],
    });
    expect(b.success).toBe(false);
    if (!b.success) {
      expect(
        b.error.issues.some((i) => i.path[0] === "intended_dimensions"),
      ).toBe(true);
    }
  });

  it("rejects a request with unequal row lengths", () => {
    const req = egaRequest();
    const result = egaRequestSchema.safeParse({
      ...req,
      embeddings: [
        [0.1, 0.2, 0.3],
        [0.1, 0.2],
        [0.1, 0.2, 0.3],
      ],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(
        result.error.issues.some(
          (i) => i.path[0] === "embeddings" && i.path[1] === 1,
        ),
      ).toBe(true);
    }
  });

  it("rejects a request with duplicate ids", () => {
    const req = egaRequest();
    const result = egaRequestSchema.safeParse({
      ...req,
      item_ids: ["it_1", "it_1", "it_3"],
    });
    expect(result.success).toBe(false);
  });
});

describe("r-service schemas: /ega minimum rows", () => {
  // The minimum of 3 mirrors EGA_MIN_ITEMS in the R validator, which rejects
  // fewer than 3 rows with HTTP 400.
  it("rejects a 2-row request with the field path and accepts a 3-row request", () => {
    const req = egaRequest();
    const two = egaRequestSchema.safeParse({
      ...req,
      embeddings: req.embeddings.slice(0, 2),
      item_ids: req.item_ids.slice(0, 2),
      intended_dimensions: req.intended_dimensions.slice(0, 2),
    });
    expect(two.success).toBe(false);
    if (!two.success) {
      const paths = two.error.issues.map((i) => i.path[0]);
      expect(paths).toEqual(
        expect.arrayContaining([
          "embeddings",
          "item_ids",
          "intended_dimensions",
        ]),
      );
    }
    expect(egaRequestSchema.safeParse(req).success).toBe(true);
  });
});

describe("r-service schemas: client-side request checks", () => {
  // These are checks made by this client before the call; R does not verify them.
  it("rejects a non-positive or non-integer boot_iterations", () => {
    const req = egaRequest();
    for (const bad of [0, -1, 1.5]) {
      expect(
        egaRequestSchema.safeParse({
          ...req,
          config: { ...req.config, boot_iterations: bad },
        }).success,
      ).toBe(false);
    }
  });

  it("rejects a negative or non-integer random_seed and accepts 0", () => {
    const req = egaRequest();
    for (const bad of [-1, 0.5]) {
      expect(
        egaRequestSchema.safeParse({
          ...req,
          config: { ...req.config, random_seed: bad },
        }).success,
      ).toBe(false);
    }
    expect(
      egaRequestSchema.safeParse({
        ...req,
        config: { ...req.config, random_seed: 0 },
      }).success,
    ).toBe(true);
  });
});

describe("rErrorBodySchema", () => {
  it("accepts a body with request_id", () => {
    expect(
      rErrorBodySchema.parse({
        status: "error",
        message: "m",
        request_id: "abc",
      }).request_id,
    ).toBe("abc");
  });

  it("accepts a body without request_id", () => {
    expect(
      rErrorBodySchema.parse({ status: "error", message: "m" }).request_id,
    ).toBeUndefined();
  });
});
