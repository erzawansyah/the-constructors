# Statistics Service Contract — R (plumber) JSON API

The R statistics service provides EGAnet and lavaan endpoints for structural semantic screening and for the CFA technical rehearsal (smoke test). This file is the source of truth for the request and response schemas. The Next.js client in `src/lib/r-service/` and the `/ega` config builder in `src/lib/config/` follow it.

## Service configuration

- **Deployment:** the service runs on the owner's VPS, next to the Next.js app and the pipeline worker. It is a separate process started with `Rscript r-service/api.R`.
- **Bind address:** `R_SERVICE_HOST` (default `127.0.0.1`) and `R_SERVICE_PORT` (default `8000`). The service is not exposed outside the VPS.
- **Client URL:** the Next.js app and the worker read `R_SERVICE_URL` (localhost on the VPS, for example `http://localhost:8000`).
- **Authentication:** when `R_SERVICE_TOKEN` is set, every route except `/health` needs the header `Authorization: Bearer <token>`. A missing or wrong token gives HTTP 401, header `WWW-Authenticate: Bearer` and the body `{"status":"error","message":"Unauthorized","request_id":"<uuid>"}`. `/health` stays open. When the variable is unset or empty, auth is off and the service prints one `auth_disabled` warning line at start. The token is never logged. The loopback bind stays the first protection.
- **CORS:** headers are added only when `R_SERVICE_CORS` is `true`.
- **API framework:** plumber.

## Endpoint 0: `/health`

**Method:** GET

**Response:**

```json
{ "status": "ok", "timestamp": "<ISO 8601>" }
```

---

## Endpoint 1: `/ega` — Structural semantic screening (AI-GENIE)

**Method:** POST

**Purpose:** Remove redundant items (UVA) and unstable items (bootEGA), compute NMI against the intended structure.

### Request schema

```json
{
  "embeddings": [
    [0.123, -0.456, 0.789, ...],  // item 1 embedding (vector length = embedding_dim)
    [0.234, -0.567, 0.890, ...],  // item 2
    ...
  ],
  "item_ids": ["item_001", "item_002", ...],
  "intended_dimensions": [0, 0, 1, 1, 2, 2, ...],  // dimension assignment per item
  "config": {
    "wto_threshold": null,          // null triggers error
    "stability_threshold": null,    // null triggers error
    "boot_iterations": null,         // null triggers error
    "network_method": null,          // null triggers error
    "community_algorithm": null,     // null triggers error
    "random_seed": null,              // null triggers error
    "uva_method": null,               // null triggers error
    "bootstrap_type": null            // null triggers error
  }
}
```

**Notes:**

- `embeddings`: numeric matrix, one row per item, columns = embedding dimensions
- `item_ids`: string array, same length as embeddings
- `intended_dimensions`: integer array (0-indexed), same length as embeddings
- All `config` values must be non-null; the service returns HTTP 400 if any is null or missing
- `config.uva_method`: only `"mbr"` is accepted (case-insensitive). `"ejp"` returns HTTP 400 with a message explaining that UVA with `"ejp"`, `reduce.method = "remove"` and `auto = TRUE` needs interactive input. The config value stays null until the owner sets it.
- `config.random_seed` is used for `bootEGA(seed = ...)` and as `set.seed()` before every `EGAnet::EGA` call, so `leiden` / `louvain` results are reproducible. All values in the examples are illustrative, not thresholds.

### Response schema (success)

```json
{
  "status": "success",
  "uva": {
    "removed_items": ["item_003", "item_007"],
    "removed_wto_scores": {
      "item_003": { "redundant_with": "item_004", "wto": 0.31 },
      "item_007": { "redundant_with": "item_008", "wto": 0.27 }
    },
    "reason": "weighted topological overlap >= <wto_threshold>",
    "last_pass_discarded": false
  },
  "bootega": {
    "removed_items": ["item_012"],
    "removed_stability_scores": { "item_012": 0.61 },
    "reason": "stability < <stability_threshold> over <boot_iterations> iterations",
    "stability_per_item": {
      "item_001": 0.92,
      "item_002": 0.88,
      ...
    }
  },
  "retained_items": ["item_001", "item_002", "item_004", ...],
  "nmi": {
    "initial": 0.68,
    "final": 0.84
  }
}
```

**Response notes:**

- `uva.removed_wto_scores`: one entry per removed item, `{ "redundant_with": <item_id>, "wto": <number> }`. EGAnet returns only pairwise wTO values, so the service reads the removed item's redundant partners from `$redundant` and takes the highest wTO among them from `$wto$pairwise`. `redundant_with` is the partner with that highest wTO.
- `uva.last_pass_discarded`: boolean. `true` when a UVA pass would have left fewer than 3 items (the EGAnet minimum for EGA and bootEGA; a technical floor, not a configurable threshold). That pass is discarded, its input stays retained, a warning is logged and the UVA loop stops. `false` otherwise, including when the loop stops before a pass because its input already has fewer than 3 items (no UVA call, nothing discarded). Request validation rejects fewer than 3 rows (`embeddings must have at least 3 rows (got <n>)`, HTTP 400), so every accepted request has at least 3 items.
- `bootega.removed_stability_scores`: stability of each removed item in the pass that removed it.
- `removed_wto_scores` and `removed_stability_scores` are used for traceability logging.
- `uva.reason` and `bootega.reason` are interpolated from the request `config`; the placeholders stand for the request values.
- Numeric values that R reports as `NA` are serialized as JSON `null`.

### Response schema (error)

```json
{
  "status": "error",
  "message": "config.wto_threshold is null; owner decision required",
  "request_id": "9f1c2b4e-...-uuid"
}
```

**R packages used:**

- `EGAnet::UVA()` — redundancy removal
- `EGAnet::bootEGA()` and `EGAnet::itemStability()` — stability analysis
- `EGAnet::EGA()` — initial and final structure
- `igraph::compare()` — NMI computation

---

## Endpoint 2: `/cfa` — Confirmatory factor analysis (technical rehearsal)

**Method:** POST

**Purpose:** Run CFA (WLSMV estimator for ordinal data) on simulated persona responses and check that the planted structure is recovered. This is a technical rehearsal (smoke test), not validation.

### Request schema

```json
{
  "responses": [
    [4, 5, 3, 4, 2, ...],  // persona 1 responses (integers, Likert scale)
    [3, 4, 4, 5, 3, ...],  // persona 2
    ...
  ],
  "item_ids": ["item_001", "item_002", ...],
  "model_specification": {
    "factors": [
      {
        "name": "AnticDread",
        "items": ["item_001", "item_002", "item_003"]
      },
      {
        "name": "WorkRumination",
        "items": ["item_004", "item_005", "item_006"]
      }
    ]
  },
  "ordinal": true  // use WLSMV estimator
}
```

**Notes:**

- `responses`: numeric matrix, rows = personas, columns = items; integer-valued when `ordinal` is true
- `item_ids`: string array, same length as number of columns
- `model_specification.factors`: list of factor definitions (item → factor mapping); every item must be in `item_ids`
- `ordinal`: boolean; if true, use WLSMV; if false, use ML

### Response schema (success)

```json
{
  "status": "success",
  "fit_variant": "scaled_robust",
  "fit_indices": {
    "chisq": 42.3,
    "df": 24,
    "pvalue": 0.012,
    "cfi": 0.976,
    "tli": 0.968,
    "rmsea": 0.048,
    "rmsea_ci_lower": 0.021,
    "rmsea_ci_upper": 0.072,
    "srmr": 0.035
  },
  "loadings": {
    "AnticDread": {
      "item_001": 0.78,
      "item_002": 0.82,
      "item_003": 0.71
    },
    "WorkRumination": {
      "item_004": 0.85,
      "item_005": 0.79,
      "item_006": 0.73
    }
  },
  "factor_correlations": {
    "AnticDread_WorkRumination": 0.54
  },
  "warnings": []
}
```

**Fit index variants:**

- `fit_variant` is `"scaled_robust"` when `ordinal` is true (WLSMV) and `"standard"` when `ordinal` is false (ML).
- `"scaled_robust"`: `chisq`, `df`, `pvalue` come from the lavaan `.scaled` values; `cfi`, `tli`, `rmsea`, `rmsea_ci_lower`, `rmsea_ci_upper` come from the `.robust` values; `srmr` is unchanged.
- `"standard"`: the unsuffixed lavaan values, unchanged.
- Any value that R reports as `NA` is serialized as JSON `null`.
- These indices are reported for the technical rehearsal (smoke test). They are not a validation verdict, and the service applies no fit cut-off.

### Response schema (non-convergence)

```json
{
  "status": "warning",
  "message": "Model did not converge",
  "partial_fit_indices": { ... },
  "lavaan_warnings": ["..."]
}
```

**R packages used:**

- `lavaan::cfa()` — CFA with WLSMV (ordinal) or ML
- `lavaan::fitMeasures()` — fit indices
- `lavaan::standardizedSolution()` — loadings and factor correlations

---

## Error handling

All endpoints return:

- **HTTP 200** for success or warning (check the `status` field in JSON)
- **HTTP 400** for a bad request (malformed JSON, null or missing config values, unsupported `uva_method`, dimension mismatch, `/ega` with fewer than 3 rows)
- **HTTP 500** for an internal R error; `message` carries the R error text without a stack trace

The status is chosen by condition class (`validation_error` → 400), never by matching message text. Validation messages are part of the contract, for example `config.<field> is null; owner decision required`, `config.<field> is missing`, `Invalid JSON: <parser message>`, `item_ids length (10) does not match embeddings rows (12)`.

Every response body, including errors, is serialized with `jsonlite::toJSON(auto_unbox = TRUE, na = "null", digits = NA)`: numeric `NA` becomes `null` and numbers keep full precision.

Client (Next.js, `src/lib/r-service/`) must:

1. Check HTTP status
2. Parse JSON
3. Check `status` field (`"success"` | `"warning"` | `"error"`)
4. Handle null config values before calling (never send null to the R service)

---

## Logging

One JSON object per line, with the same serializer as the HTTP responses: stdout for success, stderr for errors. Each entry has `timestamp` (ISO 8601), `request_id`, `endpoint`, `execution_duration_ms` and `warnings`, plus endpoint-specific traceability fields (removed items with their wTO / stability scores for `/ega`; estimator, fit variant and convergence for `/cfa`). Request embeddings and responses are never logged. The Next.js app logs its R service calls for traceability (NFR-1).

---

## Testing (NFR-7)

The service is tested against known results, not only "does not crash". Run from `r-service/`:

```bash
cd r-service
Rscript tests/run_all.R
```

| File | What it checks |
| --- | --- |
| `tests/test_ega.R` | EGA fixture: planted redundancy (exactly one of `item_003` / `item_004` removed), NMI final ≥ initial, removed-score entries, reproducibility against recorded expected values |
| `tests/test_cfa.R` | CFA fixture (1000 personas × 12 items, 2 correlated factors): planted loadings and factor correlation recovered within the fixture tolerances; fit indices printed for reporting only |
| `tests/test_holzinger.R` | `/cfa` with `ordinal = false` against a direct `lavaan::cfa` on `HolzingerSwineford1939` |
| `tests/test_errors.R` | HTTP 400 / 500 handling, exact validation messages, `uva_method` rejection, NA serialization |
| `tests/test_units.R` | Unit tests for helpers, validators and fit-index extraction |
| `tests/test_properties.R` | Property-based tests (hedgehog) for `compute_nmi`, `validate_config`, `build_lavaan_model` |
| `tests/test_auth.R` | Token auth: `tokens_equal`, `is_authorized`, the 401 body and header, `/health` open, no filter without a token, CORS preflight, no token in the 401 body or output |

Fixtures are in `tests/fixtures/` and are regenerated with `Rscript tests/generate_fixtures.R`. Config values in tests and fixtures are TEST ONLY. Read the printed numeric values, not only the exit code.

---

## Deployment

```bash
# Install required and test-only packages (prints installed versions)
Rscript r-service/install_packages.R

# Start the service
Rscript r-service/api.R
```

Package minimum versions are in `r-service/PACKAGE_VERSIONS.md` and `r-service/README.md`.
