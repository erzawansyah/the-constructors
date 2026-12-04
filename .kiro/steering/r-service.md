---
inclusion: fileMatch
fileMatchPattern: ["r-service/**", "src/lib/r-service/**"]
---

# R Statistics Service

Rules for work on the plumber service in `r-service/` and its Next.js client in `src/lib/r-service/`. The request and response schemas are the contract below; this file adds the working rules and the reasons behind them. Package behavior that was verified by running it is in `r-service/PROBE_NOTES.md`.

#[[file:r-service/CONTRACT.md]]

## Probe before wrapping

**Rule:** before wrapping an EGAnet or lavaan function, or after upgrading either package, run `probe.R` and record argument names and result field paths in `PROBE_NOTES.md`. Where the probe and the package documentation disagree, the probe wins.

**Why:** the spike found documented fields that did not match the installed version. `UVA()$keep_remove` disagreed with `$reduced_data`, and `lavInspect(fit, "options")$estimator` reports `"DWLS"` for a WLSMV fit.

Run the probe with stdin closed so an interactive prompt cannot block it:

```bash
Rscript r-service/probe.R > r-service/probe_output.txt 2>&1 < /dev/null
```

## No defaults in R

**Rule:** the service holds no psychometric threshold, method name or seed. Every `/ega` config field arrives in the request; a null or missing field is HTTP 400 with `config.<field> is null; owner decision required` (or `is missing`).

**Why:** thresholds are owner decisions in `app-config/psychometric-procedure.yaml`. A default in R would silently decide for the owner and would not appear in the traceability log.

```r
# Anti-pattern: a fallback value decides for the owner
cut_off <- config$wto_threshold %||% DEFAULT_WTO

# Pattern
validate_config(config, EGA_REQUIRED_CONFIG_FIELDS)   # throws validation_error on null / missing
cut_off <- config$wto_threshold
```

## Reproducibility

- `set.seed(as.numeric(config$random_seed))` immediately before every `EGAnet::EGA` call, because `EGA` has no seed argument. `run_ega()` is the only caller of `EGAnet::EGA`.
- `bootEGA(seed = as.numeric(config$random_seed))`: bootEGA rejects integer seeds, and `jsonlite::fromJSON` returns whole numbers as integers.

**Why:** `leiden` and `louvain` are stochastic. Without the seed, identical requests can return different removed items, and the recorded fixture values stop being reproducible.

## `uva_method`

Only `"mbr"` (any letter case) is accepted. `"ejp"` with `reduce.method = "remove"` and `auto = TRUE` waits for interactive input and would hang a non-interactive process, so it is rejected with HTTP 400 before `EGAnet::UVA` runs.

## Serialization

All responses and log lines use `jsonlite::toJSON(auto_unbox = TRUE, na = "null", digits = NA)`.

**Why:** the default writes numeric `NA` as the string `"NA"` and rounds numbers to 4 digits, so a log value would differ from the response value. WLSMV produces `NA` for the unscaled `pvalue`.

Never serialize or log the `plot` element of `itemStability` results (a ggplot object).

## Errors

Choose the HTTP status by condition class (`validation_error` → 400, any other error → 500), never by matching message text. Error bodies carry `status`, `message` and `request_id`, without a stack trace.

## Client rules (`src/lib/r-service/`)

- Read the base URL from `R_SERVICE_URL`; never hardcode a host or port.
- Build the `/ega` config with the config-structure builder (`buildEgaConfig`), which throws before any HTTP call if a field is null. Never send null.
- Check the HTTP status, then parse JSON, then check `status` (`"success"`, `"warning"`, `"error"`). A `"warning"` from `/cfa` is non-convergence, not success.
- Item ids: the R service needs valid R identifiers, so the client sends `it_<n>` for item `it-<n>` and maps every id in the response back (`src/lib/r-service/ids.ts`: `toRItemId`, `fromRItemId`). Never send `it-<n>` and never store `it_<n>`.
- Log each call (endpoint, `request_id`, duration, removed items and scores) for traceability.

## Deployment

The service runs on the owner's VPS next to Next.js and the worker, bound to `127.0.0.1`. Do not change the default bind address or expose the port. In the container (`r-service/Dockerfile`) the same rule holds: Compose sets `R_SERVICE_HOST=0.0.0.0` so other containers can reach it, and the port is never published to the host. The token filter exists (`R_SERVICE_TOKEN`): never log or commit the token, and keep `/health` open.

## Anti-patterns

- Reading `UVA()$keep_remove` instead of comparing column names with `$reduced_data`.
- Asserting or applying CFI / RMSEA / SRMR cut-offs anywhere in the service. Fit indices are reported for the technical rehearsal only.
- Reporting `lavInspect(fit, "options")$estimator` as the estimator; report the wrapper's own choice (`"WLSMV"` or `"ML"`).
- Calling `EGAnet::EGA` outside `run_ega()`, which skips the seed.
- Adding a default for any config field, in R or in the client.
