---
inclusion: fileMatch
fileMatchPattern: ["**/tests/**", "**/__tests__/**", "**/*.test.ts", "**/*.test.tsx"]
---

# Testing

Rules for every test file in the project. Most of them come from the R statistics spike (`.kiro/specs/r-statistics-spike/`), where they caught real defects. They apply equally to TypeScript (vitest, fast-check) and SQL (pgTAP) tests.

## Tests check numbers (NFR-7)

**Rule:** a statistical test asserts the computed values against known results. A test that only checks the exit code or "does not throw" does not count.

**Why:** a wrapper can run cleanly and still read the wrong field. The spike's ordinal CFA returned `NA` for the unscaled `pvalue` without any error.

When you run a suite, read the printed numbers (removed items, NMI, loadings, fit indices, reference differences), not only "All tests passed".

## Expected values come from a real run

**Rule:** expected values for algorithm output (removed items, NMI, stability) are recorded by running the real pipeline once on the fixture input and writing the result to the expected file. Never type them by hand.

**Why:** hand-typed values encode what we hoped the algorithm does. A recorded run encodes what it does, and the planted-structure checks then test whether that is acceptable.

**If a run contradicts the planted structure** (for example, neither or both of a planted redundant pair are removed, or NMI drops after screening), stop and report it to the owner. Do not edit the expected file to match.

```r
# Anti-pattern
expected$removed_uva <- c("item_004")   # typed so the test passes

# Pattern
result <- execute_ega_pipeline(input)   # in tests/generate_fixtures.R
write_json(list(removed_uva = result$uva$removed_items, ...), "tests/fixtures/ega_expected.json")
```

## Label test and probe values

**Rule:** every config value in a fixture or test is labeled `TEST ONLY` (a comment in code, a `"_label"` field in JSON). Every sample value in a probe script is labeled `PROBE ONLY`. Neither is read from or written to `app-config/`.

**Why:** a test value that looks like a threshold gets copied into production config. The label shows it was never an owner decision.

## Property tests only for pure functions

**Rule:** use property-based tests (hedgehog in R, fast-check in TypeScript) only for pure functions, such as `compute_nmi`, `validate_config`, `build_lavaan_model`, `parseConfigText`, `resolveKey` and `hashConfigText`. Cover stochastic or expensive algorithms (EGA, UVA, bootEGA, CFA, LLM calls) with fixture and reference tests.

- Set a fixed, documented seed at the top of the file.
- Use absolute tolerances for floating-point comparisons (`abs(a - b) <= 1e-9`). Default relative tolerances hide errors near zero.
- Verify generator and arbitrary names against the installed package (`ls("package:hedgehog")`, the vignette, or the package types) before using them. Record what you verified in a comment.
- Tag each property with the feature and the requirements it validates.

**If a property finds a counterexample,** report the shrunk example to the owner. Never weaken the property or narrow the generator to make it pass.

## Tolerances belong to the owner

**Rule:** tolerances come from the design or requirements as written. If neither gives a number, stop and ask. Never loosen a tolerance to make a failing test pass without the owner's approval.

**Why:** a loosened tolerance turns a recovery failure into a pass, and the report would then claim the planted structure was recovered.

## No fit cut-offs on simulated data

**Rule:** never assert CFI, TLI, RMSEA or SRMR against a cut-off in a simulation test. Print them for reporting. Assert recovery of the planted loadings and factor correlations within the fixture tolerances.

**Why:** the simulation is a technical rehearsal (smoke test), not validation. A cut-off assertion would present simulated fit as evidence about a scale.

## Reference tests against the library itself

**Rule:** compare a wrapper with a direct call to the underlying library on a reference dataset, using a numeric tolerance (for example `/cfa` against `lavaan::cfa` on `HolzingerSwineford1939` at 1e-6). Never use `identical()` or exact equality on floating-point output. `unname()` values before comparing.

## Prove the failure path once

**Rule:** when you write a test runner or add a new kind of test (for example testthat property tests counted in a custom runner), make one test fail on purpose, confirm the runner exits non-zero and prints the failed count, then revert the change.

**Why:** a runner that swallows failures reports green forever.

## Errors: class for status, exact text where promised

**Rule:** code chooses the HTTP status or error branch by condition class or error type, never by matching message text. Tests assert the class or status, and where the contract promises an exact message (validation messages in `r-service/CONTRACT.md`, `ConfigError` messages in the config-structure design), tests also assert that exact message.

```r
# Pattern
assert_equal(400L, r$status, "null wto_threshold -> 400")
assert_equal("config.wto_threshold is null; owner decision required", r$body$message, "message")

# Anti-pattern (in service code)
if (grepl("is null", conditionMessage(e))) res$status <- 400
```

## TypeScript and SQL specifics

The spec designs define the details; these are pointers, not copies.

- **vitest + fast-check:** `vitest run` (never watch mode). Loader tests use temporary directories with fixture YAML and never modify the committed `app-config/` files. See `.kiro/specs/config-structure/design.md`, Testing Strategy.
- **pgTAP:** `supabase test db` on the local stack only. Each case runs as the real role (`set local role` plus `set local request.jwt.claims`) inside a rolled-back transaction, with synthetic fixtures. Property loops call `setseed()` and print failing inputs. See `.kiro/steering/supabase-database.md` and `.kiro/specs/supabase-schema/design.md`.
