# Implementation Plan: config-structure

## Overview

This plan implements the runtime configuration layer: a Next.js TypeScript scaffold, three YAML config files in `app-config/`, a lazy zod-validated loader in `src/lib/config/` that throws `ConfigError` for null/missing values, an `/ega` config builder, and comprehensive property-based tests.

The central rule: undecided values are `null` in YAML and become errors only when read. No defaults for psychometric fields. Three owner-decided values ship non-null: `target_items_per_dimension = 5`, `min_items_per_dimension = 3`, `tier3_min = 1000`.

## Tasks

- [ ] 1. Create Next.js scaffold at repository root
  - Create `package.json` with Next.js, React, Zod, yaml as dependencies
  - Add vitest and fast-check as devDependencies
  - Configure `tsconfig.json` with `"strict": true` and App Router paths
  - Create `next.config.ts` with empty NextConfig export
  - Create `vitest.config.ts` with node environment and the test file pattern `src/**/*.test.ts`
  - Add npm scripts: `dev`, `build`, `start`, `test` (vitest run), `typecheck`
  - Create minimal `src/app/layout.tsx` and `src/app/page.tsx`
  - Add `APP_CONFIG_DIR` and `R_SERVICE_URL` to the existing `.env.example`; keep every existing entry; names and placeholders only
  - Create `.gitattributes` with `app-config/** text eol=lf`
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 12.5, 13.3_

- [ ] 2. Create app-config directory structure and YAML files
  - [ ] 2.1 Create `app-config/psychometric-procedure.yaml` with Initial_Content
    - Set three owner-decided values: `target_items_per_dimension: 5`, `min_items_per_dimension: 3`, `tier3_min: 1000`
    - Set all other psychometric fields to `null`
    - Include language_review defect_flags and attribute_flags lists (PRD FR-LANG-2 split)
    - Add literature reference values as YAML comments on thresholds
    - Add all required sections: item_generation, language_review, content_panel, structural_screening, simulation, feedback_tiers, rewrite, interview, literature
    - Add required comments citing PRD references and the Colquitt formulas pending verification
    - _Requirements: 2.1, 3.1 to 3.26, 4.1 to 4.5, 5.1 to 5.9_
  - [ ] 2.2 Create `app-config/model-config.yaml` with Initial_Content
    - Define sections for all seven stages plus embedding
    - Set all `vendor`, `model`, `temperature`, `max_tokens`, `timeout_seconds` to `null`
    - Create `content_panel.judges` list with two entries (`judge_1`, `judge_2`), all fields `null`
    - Set `prompt_versions` for each stage to `"0.1.0"`
    - Add no example vendor or model names in comments
    - _Requirements: 2.1, 6.1 to 6.13_
  - [ ] 2.3 Create `app-config/copy-text.yaml` with Initial_Content
    - Set `informed_consent.body`, `clinical_warning.scientist.body`, `clinical_warning.business.redirect_message` to `null` (open questions)
    - Add all required labels, button text, placeholders
    - Add validity_ladder labels for all five rungs
    - Add statements about LLM judges and structural screening
    - Add business_disclaimer text
    - Add error templates with `{key}` and `{reason}` placeholders
    - Use only allowed result phrasing and no forbidden phrases
    - _Requirements: 2.1, 7.1 to 7.12_

- [ ] 3. Implement config loader core types and errors
  - Create `src/lib/config/errors.ts` with `ConfigError` class
  - Define `ConfigErrorReason` union type with seven reasons
  - Implement message formats for each reason
  - Expose `key`, `reason`, `file` properties and `name = "ConfigError"`
  - _Requirements: 10.1, 10.2, 10.4, 8.3, 8.4, 8.6_

- [ ] 4. Implement Zod schemas for all three config files
  - [ ] 4.1 Create `src/lib/config/schemas/fields.ts` with field-category builders
    - Implement `emptyToNull` preprocess wrapper
    - Implement `unitInterval()` for 0..1 thresholds
    - Implement `unboundedNumber()` for c/d thresholds and latent_trait_mean
    - Implement `positiveInt()` for counts, iterations, rounds
    - Implement `positiveNumber()` for multipliers, timeout_seconds, latent_trait_sd
    - Implement `seed()` for integer >= 0
    - Implement `correlation()` for -1..1
    - Implement `nonNegativeNumber()` for temperature
    - Implement `methodName()` for non-empty strings
    - Implement `optionList()` for string arrays min length 1
    - Implement `enumOf([...])` for literal unions
    - Each builder wraps base with `.nullish()`
    - _Requirements: 8.1, 8.5, 8.7 to 8.11, Design D5, D12, D13_
  - [ ] 4.2 Create `src/lib/config/schemas/procedure.ts`
    - Define `procedureSchema` as `z.strictObject` with all sections
    - Use field-category builders for each field
    - Add refinement: defect_flags and attribute_flags are disjoint, no duplicates
    - Type `structural_screening` with `satisfies Record<EgaContractField, z.ZodType>`
    - _Requirements: 3.1 to 3.26, 4.1 to 4.5, 5.1 to 5.9, 8.1, 8.2, 8.4_
  - [ ] 4.3 Create `src/lib/config/schemas/model.ts`
    - Define `modelSchema` as `z.strictObject` with stages, embedding, prompt_versions
    - Each stage (except content_panel) has vendor, model, temperature, max_tokens, timeout_seconds
    - Define `content_panel.judges` as array of strict objects with id, vendor, model, temperature
    - Add refinement: judge ids are unique
    - Define `prompt_versions` as strict object with non-empty strings for each of PROMPT_STAGES
    - _Requirements: 6.1 to 6.10, 8.1, 8.2, 8.4_
  - [ ] 4.4 Create `src/lib/config/schemas/copy.ts`
    - Define `copySchema` as `z.strictObject` with all sections
    - Nullable fields: informed_consent.body, clinical_warning bodies
    - Required non-empty strings for all other text
    - Add refinements: placeholders match `^\{[a-z_]+\}$`, error templates contain required placeholders
    - _Requirements: 7.1 to 7.11, 8.1, 8.2, 8.4_

- [ ] 5. Implement config file mapping and pure core functions
  - [ ] 5.1 Create `src/lib/config/files.ts`
    - Define `ConfigFileId` union type: "procedure" | "model" | "copy"
    - Define `CONFIG_FILES` const mapping id to fileName and schema
    - Export `ConfigData<F>` type helper using `z.infer`
    - _Requirements: 8.2_
  - [ ] 5.2 Create `src/lib/config/paths.ts` (pure)
    - Define `LoadOptions` interface with optional `configDir`
    - Implement `resolveConfigDir(options?, env?, cwd?)` pure function
    - Precedence: options.configDir → env.APP_CONFIG_DIR (non-empty) → `${cwd}/app-config`
    - Resolve relative paths against cwd, never hardcode absolute paths
    - _Requirements: 12.1 to 12.4, Design D3_
  - [ ] 5.3 Create `src/lib/config/parse.ts` (pure)
    - Implement `parseConfigText<F>(file, text, sourcePath)` function
    - Parse YAML with `uniqueKeys: true, prettyErrors: true`
    - Map YAMLParseError to ConfigError with reason "yaml_syntax"
    - Run schema.safeParse and map zod issues to ConfigError
    - Map `invalid_type` → key from issue.path, reason "invalid_type"
    - Map `unrecognized_keys` → key from issue.path + keys[0], reason "unknown_key"
    - Map `too_small`, `too_big`, custom → reason "invalid_value"
    - Attach full issue list as `cause`
    - _Requirements: 8.3, 8.4, 8.6, Design D2, D3_
  - [ ] 5.4 Create `src/lib/config/access.ts` (pure)
    - Implement `isNullValue(v)`: true for null | undefined | ""
    - Implement `schemaHasPath(schema, keyPath)`: walk schema.shape for dotted paths
    - Implement `listLeafPaths(schema)`: return all non-section keys as dotted strings
    - Implement `resolveKey(schema, data, keyPath, sourcePath)`: throw ConfigError for unknown_key or unset, else return value
    - Treat 0, false, [] as set values
    - _Requirements: 10.1, 10.2, 10.3, 10.6, 10.7, Design D6_

- [ ] 6. Implement file I/O layer with lazy loading and cache
  - Create `src/lib/config/loader.ts`
  - Implement `loadConfig<F>(file, options?)` with cache keyed by `${resolvedDir}\0${file}`
  - Use `readFileSync` from node:fs (synchronous reads)
  - Cache hit returns validated data without re-reading
  - Cache miss reads file, calls `parseConfigText`, stores and returns validated data
  - File read errors become ConfigError with reason "file_missing"
  - Implement `clearConfigCache()` for tests
  - Import node:fs and yaml statically but call only inside functions
  - _Requirements: 9.1 to 9.5, 8.6, Design D3, D4_

- [ ] 7. Implement high-level get accessors
  - Create `src/lib/config/get.ts`
  - Implement `get<F, P>(file, keyPath, options?)` with typed path and return value
  - Define `KeyPath<T>` recursive template-literal type for dotted paths
  - Define `PathValue<T, P>` to extract value type at path
  - Call `loadConfig`, then `resolveKey`, return NonNullable value
  - Implement `getByPath(file, keyPath, options?)` for dynamic access
  - Implement `isSet(file, keyPath, options?)`: false for null/unknown, true otherwise, never throws for unset/unknown
  - No default-value parameter
  - _Requirements: 10.1 to 10.7, Design D8_

- [ ] 8. Implement /ega config builder
  - Create `src/lib/config/ega.ts`
  - Define `EGA_CONTRACT_FIELDS` const array with eight field names
  - Export `EgaContractField` type from const
  - Define `EgaRequestConfig` interface with eight required fields
  - Implement `buildEgaConfigFrom(section)` pure function
  - Iterate EGA_CONTRACT_FIELDS in order, throw ConfigError reason "unset" for first null
  - After all set, check `uva_method.toLowerCase() !== "mbr"`, throw ConfigError reason "contract"
  - Return object with exactly eight keys, values copied unchanged
  - Implement `buildEgaConfig(options?)` wrapper that loads then calls pure version
  - Never read R_SERVICE_URL
  - _Requirements: 11.1 to 11.6, 4.3, Design D3_

- [ ] 9. Implement models accessors
  - Create `src/lib/config/models.ts`
  - Define `Judge` interface and `PROMPT_STAGES` const array
  - Implement `getJudgesFrom(judges)` pure function
  - Check each judge's vendor, model, temperature in order, throw ConfigError reason "unset" for first null
  - Count distinct vendors (case-insensitive, trimmed), throw ConfigError reason "contract" if fewer than two, citing FR-PANEL-3
  - Implement `getJudges(options?)` wrapper
  - Implement `getPromptVersion(stage, options?)`: throw ConfigError reason "unknown_key" for unknown stage
  - _Requirements: 6.11, 6.12, 13.4, Design D3_

- [ ] 10. Implement config hashing
  - Create `src/lib/config/hash.ts`
  - Implement `normalizeLineEndings(text)`: replace "\r\n" with "\n"
  - Implement `hashConfigText(text)`: SHA-256 hex of normalized UTF-8 bytes
  - Implement `getConfigHash(file, options?)`: read file, hash without validating
  - Implement `getConfigHashes(options?)`: return hash object for all three files
  - _Requirements: 13.1, 13.2, Design D3_

- [ ] 11. Create public API index
  - Create `src/lib/config/index.ts`
  - Re-export all public functions and types from submodules
  - Export no instances, only functions, classes and frozen constants
  - No side effects at import
  - _Requirements: 9.1, 9.5_

- [ ] 12. Checkpoint - Ensure loader implementation is complete
  - Run typecheck to verify strict types, no `any`, and that `get()` has no default parameter
  - Verify imports work and produce no side effects
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 13. Write property-based test infrastructure
  - Create `src/lib/config/__tests__/arbitraries.ts`
  - Implement fast-check generators for each field category matching schemas/fields.ts rules
  - Each nullable leaf independently generates: null, absent (omit key), "", or valid value
  - Include edge cases: 0, 1, -1, 0.5, [], false, boundary values
  - Implement config object generators for all three files
  - _Requirements: 14.5 to 14.8, Design Property tests section_
- [ ] 14. Create temp directory fixture helpers
  - Create `src/lib/config/__tests__/fixtures.ts`
  - Implement helper to create temp dirs with `fs.mkdtempSync(os.tmpdir())`
  - Implement helper to write generated config objects as YAML to temp dirs
  - Implement cleanup helpers
  - _Requirements: 14.12_

- [ ] 15. Write Property 1: Unset keys fail with the key path
  - **Property 1: For any valid configuration and any leaf key with Null_Value, get throws ConfigError with reason "unset" containing the dotted path and "Owner decision required"**
  - **Validates: Requirements 10.1, 10.4, 10.7, 14.2, 14.5**
  - Create `src/lib/config/__tests__/access.property.test.ts`
  - Use fc.assert with numRuns: 100 minimum
  - Generate valid configs with null/absent/"" leaves, call resolveKey on each null path
  - Assert ConfigError.reason === "unset", key equals path, message contains path and "Owner decision required"

- [ ] 16. Write Property 2: Set values returned unchanged, isSet agrees
  - **Property 2: For any valid configuration and any leaf key, isSet returns false iff value is Null_Value; when true, resolveKey returns value deep-equal to validated value. Values 0, false, [] count as set**
  - **Validates: Requirements 10.3, 10.6, 10.7**
  - Add test to `access.property.test.ts`
  - Generate configs with set and unset leaves
  - Assert isSet returns correct boolean, resolveKey returns unchanged value for set keys

- [ ] 17. Write Property 3: Unknown key paths fail with key path
  - **Property 3: For any dotted string not a leaf path of the schema, reading throws ConfigError reason "unknown_key" containing that string**
  - **Validates: Requirements 10.2, 14.3**
  - Add test to `access.property.test.ts`
  - Generate invalid paths (stop at section, continue past leaf, random strings)
  - Assert ConfigError.reason === "unknown_key", key contains the invalid path

- [ ] 18. Write Property 4: YAML round trip
  - **Property 4: For any valid config object x (including null leaves), parseConfigText(file, YAML.stringify(x)) equals parseConfigText applied once (absent and "" normalize to same result)**
  - **Validates: Requirements 8.2, 8.5, 14.8**
  - Create `src/lib/config/__tests__/parse.property.test.ts`
  - Generate valid config objects, stringify to YAML, parse back
  - Assert deep equality after normalization

- [ ] 19. Write Property 5: Wrong types rejected with key and expected type
  - **Property 5: For any valid config and any leaf, replacing with wrong-typed non-null value makes parseConfigText throw ConfigError reason "invalid_type" with key as leaf path and message naming expected type**
  - **Validates: Requirements 8.3, 14.4**
  - Add test to `parse.property.test.ts`
  - Generate configs, replace one leaf with wrong type (string→number, etc.)
  - Assert ConfigError with correct reason, key and expected type in message

- [ ] 20. Write Property 6: Unknown keys in file rejected
  - **Property 6: For any valid config and any section, inserting unknown key makes parseConfigText throw ConfigError reason "unknown_key" with key as section.unknownKey**
  - **Validates: Requirements 8.4, 14.4**
  - Add test to `parse.property.test.ts`
  - Generate configs, inject random key into random section
  - Assert ConfigError with unknown_key reason and correct key path

- [ ] 21. Write Property 7: Number rules match field category
  - **Property 7: For any numeric field and any finite number n, parseConfigText accepts iff n satisfies field's category rule (positive int, >0, [0,1], [-1,1], etc.)**
  - **Validates: Requirements 8.7 to 8.11, 14.4**
  - Add test to `parse.property.test.ts`
  - Generate numbers at boundaries for each rule category
  - Assert acceptance matches expected rule, rejection includes key path

- [ ] 22. Write Property 8: /ega builder returns exactly contract fields
  - **Property 8: For any structural_screening with all eight fields set (uva_method="mbr" any case) and any extra keys, buildEgaConfigFrom returns object with key set exactly equal to EGA_CONTRACT_FIELDS and values identical to input**
  - **Validates: Requirements 4.3, 11.1, 11.2, 14.6**
  - Create `src/lib/config/__tests__/ega.property.test.ts`
  - Generate valid structural_screening sections with extra keys
  - Assert output has exactly eight keys, values match input

- [ ] 23. Write Property 9: /ega builder rejects any null contract field
  - **Property 9: For any structural_screening with any subset of EGA_CONTRACT_FIELDS null, buildEgaConfigFrom throws ConfigError with key "structural_screening.<f>" for first field in EGA_CONTRACT_FIELDS order**
  - **Validates: Requirements 11.3, 14.7**
  - Add test to `ega.property.test.ts`
  - Generate sections with null fields, assert error names first null in order

- [ ] 24. Write Property 10: /ega builder accepts only "mbr" for uva_method
  - **Property 10: For any otherwise valid structural_screening and any non-empty string s as uva_method, buildEgaConfigFrom succeeds iff s.toLowerCase() === "mbr"**
  - **Validates: Requirements 11.4**
  - Add test to `ega.property.test.ts`
  - Generate various uva_method values, assert "mbr" (any case) succeeds, others throw

- [ ] 25. Write Property 11: Judges with null field name first null
  - **Property 11: For any judge list with at least one vendor/model/temperature null, getJudgesFrom throws ConfigError with key "stages.content_panel.judges.<i>.<field>" for first null in list order, then field order vendor, model, temperature**
  - **Validates: Requirements 6.11**
  - Create `src/lib/config/__tests__/models.property.test.ts`
  - Generate judge lists with strategically placed nulls
  - Assert error key identifies first null correctly

- [ ] 26. Write Property 12: Judges need at least two distinct vendors
  - **Property 12: For any judge list with all fields set, getJudgesFrom succeeds iff distinct vendors (trimmed, case-insensitive) >= 2, else throws ConfigError with key "stages.content_panel.judges" citing FR-PANEL-3**
  - **Validates: Requirements 6.12**
  - Add test to `models.property.test.ts`
  - Generate judge lists with varying vendor counts
  - Assert success/failure matches vendor count rule

- [ ] 27. Write Property 13: Prompt versions resolve only for known stages
  - **Property 13: For any string s, getPromptVersion(s) returns configured string when s in PROMPT_STAGES, else throws ConfigError with key "prompt_versions.<s>"**
  - **Validates: Requirements 13.4**
  - Add test to `models.property.test.ts`
  - Generate valid and invalid stage names
  - Assert correct behavior for known vs unknown stages

- [ ] 28. Write Property 14: Config directory precedence
  - **Property 14: For any explicit directory, any APP_CONFIG_DIR value, any cwd, resolveConfigDir returns: explicit when given, else non-empty APP_CONFIG_DIR, else cwd/app-config, resolved against cwd when relative**
  - **Validates: Requirements 12.1 to 12.4**
  - Create `src/lib/config/__tests__/paths.property.test.ts`
  - Generate combinations of options, env, cwd
  - Assert precedence order and relative path resolution

- [ ] 29. Write Property 15: Hash ignores line-ending style
  - **Property 15: For any string t without \r, hashConfigText(t) equals hashConfigText(t with \n→\r\n), both equal SHA-256 hex of t as UTF-8**
  - **Validates: Requirements 13.1, 14.13**
  - Create `src/lib/config/__tests__/hash.property.test.ts`
  - Generate strings, compare hashes with different line endings
  - Assert equality and correctness

- [ ] 30. Write Property 16: Hash changes when content changes
  - **Property 16: For any two strings with different LF-normalized forms, hashConfigText returns different values**
  - **Validates: Requirements 13.2**
  - Add test to `hash.property.test.ts`
  - Generate pairs of different strings
  - Assert hashes differ

- [ ] 31. Write example and edge-case tests for loader
  - Create `src/lib/config/__tests__/loader.test.ts`
  - Test missing file throws ConfigError reason "file_missing" with file path
  - Test invalid YAML throws ConfigError reason "yaml_syntax"
  - Test duplicate key rejected
  - Test cache: first call reads file, second call returns cached (spy on readFileSync)
  - Test clearConfigCache forces re-read
  - Test APP_CONFIG_DIR and explicit directory select correct temp dirs
  - _Requirements: 8.6, 9.2 to 9.4, 12.1, 12.3_

- [ ] 32. Write import side-effect test
  - Create `src/lib/config/__tests__/import.test.ts`
  - Use `vi.mock("node:fs")` and `vi.mock("yaml")` with spy functions
  - Import `@/lib/config` dynamically
  - Assert zero file system calls
  - Assert all exports are functions, classes or frozen constants
  - _Requirements: 9.1, 9.5, 14.9_

- [ ] 33. Write get accessor tests
  - Create `src/lib/config/__tests__/get.test.ts`
  - Use temp dir fixtures
  - Test get on null key throws ConfigError with key and reason "unset"
  - Test get on missing key throws ConfigError with key and reason "unknown_key"
  - Test get on set key returns typed value
  - Test isSet returns false for null/unknown, true for set
  - _Requirements: 14.2, 14.3_

- [ ] 34. Write committed config file structural tests
  - Create `src/lib/config/__tests__/committed-config.test.ts`
  - Test committed files parse and validate against schemas
  - Test structural_screening keys equal EGA_CONTRACT_FIELDS (4.1)
  - Test required keys exist in procedure: all from Reqs 3.2, 3.4, 3.6, 3.8, 3.10, 3.12, 3.14, 3.20, 5.1, 5.4, 5.6
  - Test model config stages have required keys (6.2, 6.5, 6.8)
  - Test copy config has consent and clinical keys (7.1)
  - Test language_review flags match the FR-LANG-2 split written in design.md; hardcode the expected lists in the test; never read notes/; negation_multiple in defect, negation_single in attribute
  - Test flags are disjoint
  - Assert NO Initial_Content values (do not check null counts, do not call getJudges on committed file)
  - _Requirements: 14.10, permanent structural invariants only_

- [ ] 35. Write committed config file text scan tests
  - Create `src/lib/config/__tests__/committed-text.test.ts`
  - Test no cfa_reference_fit, CFI, TLI, RMSEA, SRMR in procedure file
  - Test required comments present: target_items_per_dimension reference, min_items_per_dimension PRD citation, literature references, relevance/distinctiveness format citations, Colquitt pending verification, Uncertain policy, uva_method="mbr" only, checklist provisional, simulation smoke test
  - Test no persona demographics or sampling_strategy in procedure
  - Test no secret values in any file: no `sk-` followed by 20 or more key characters, no Supabase secret key prefix followed by key characters, no key ending in `_api_key` or `_secret` holding a non-null string. Do not scan for plain words, because model-config.yaml has `max_tokens`
  - _Requirements: 3.18, 5.3, 6.7, 2.2, permanent comments only_

- [ ] 36. Write copy text validation tests
  - Create `src/lib/config/__tests__/copy-text.test.ts`
  - Test required labels and statements present (7.3 to 7.8)
  - Test error templates have required placeholders (7.11)
  - Test forbidden phrases absent: "content validity", "expert panel validation", "pilot study", "preliminary evidence", "factor structure", word "validation" unless preceded by "not "
  - Test diagnostic language absent: "high risk", "low risk", "at risk", "you have", condition name blocklist
  - _Requirements: 7.9, 7.10, 14.11_

- [ ] 37. Write /ega contract sync test
  - Create `src/lib/config/__tests__/ega-contract.test.ts`
  - Read `r-service/CONTRACT.md`
  - Extract the key names of the `"config": { ... }` block from the /ega request schema with a regex. The block contains placeholders like `<wto_threshold>`, so it is not valid JSON. Never JSON.parse it
  - Assert keys equal EGA_CONTRACT_FIELDS as ordered list of eight
  - Assert ega.ts source does not contain "R_SERVICE_URL"
  - _Requirements: 11.5, 11.6_

- [ ] 38. Write hash test with line endings
  - Create `src/lib/config/__tests__/hash.test.ts`
  - Write temp file with CRLF, another with LF, same content
  - Assert getConfigHash returns same value for both
  - Test .gitattributes contains the line `app-config/** text eol=lf`
  - _Requirements: 14.13, 13.3_

- [ ] 39. Write scaffold structure tests
  - Create `src/lib/config/__tests__/scaffold.test.ts`
  - Test tsconfig.json has strict: true
  - Test package.json includes the dependencies and devDependencies listed in task 1; extra packages are allowed
  - Test scripts.test is "vitest run"
  - Test .env.example lists APP_CONFIG_DIR and R_SERVICE_URL
  - Test .gitignore still contains "notes/"
  - _Requirements: 1.2, 1.4 to 1.6, 1.3, 12.5, 1.8_

- [ ] 40. Write no-any source scan test
  - Create `src/lib/config/__tests__/no-any.test.ts`
  - Scan all files matching `src/lib/config/**/*.ts`
  - Assert no occurrences of ": any", "as any", "<any>", "any[]"
  - _Requirements: 8.1_

- [ ] 41. Create app-config README
  - Create `app-config/README.md`
  - Describe purpose of each of the three YAML files
  - Document owner decision process: find null key in ConfigError, decide value, edit YAML, record in journal, re-run npm test
  - List three current owner-decided values: target_items_per_dimension (5), min_items_per_dimension (3), tier3_min (1000)
  - State that reading null throws ConfigError and stops pipeline
  - State that literature reference values are comments only, never defaults
  - Cite literature sources: Polit & Beck (2006), Almanasreh et al. (2019), Colquitt et al. (2019) with formulas pending verification
  - Show TypeScript example of reading value and handling ConfigError
  - Document APP_CONFIG_DIR and buildEgaConfig(), including uva_method="mbr" rule
  - _Requirements: 15.1 to 15.8_

- [ ] 42. Final checkpoint - Run all tests and typecheck
  - Run `npm test` and ensure all tests pass
  - Run `npm run typecheck` and ensure no errors
  - Verify all property tests run with numRuns >= 100
  - Verify test count matches property count (16 properties)

  - Stop and ask the owner to re-enable the config-guard hook in `.kiro/hooks/config-guard.json`; never edit hook files yourself

  - Ask the owner to confirm that `app-config/psychometric-procedure.yaml` has exactly three non-null psychometric values: `target_items_per_dimension: 5`, `min_items_per_dimension: 3`, `tier3_min: 1000`
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- All property-based tests, tasks 15 to 30, are required
- Testing follows the design's pure-core pattern: properties test pure functions in memory, only loader/import/committed tests touch disk
- Committed-file tests assert only permanent structural invariants that survive Owner_Edits (owner replacing null with decided values)
- Initial_Content requirements (the "set to null" and "set to 5/3/1000" statements) are satisfied by the YAML created in task 2 and confirmed by one-time review, not by permanent tests
- Property tests use generated fixtures and temp directories, never read committed app-config/ files
- Each property test must include a comment with format: `// Feature: config-structure, Property N: <title>`
- The scaffold is hand-written (not create-next-app) per Design D1
- Three owner-decided values ship non-null: target_items_per_dimension = 5, min_items_per_dimension = 3, tier3_min = 1000
- All other psychometric fields start as null
- No vendor or model names appear in model-config.yaml comments (Requirement 6.7)
- Copy text uses only allowed phrasing and no forbidden phrases (Requirements 7.9, 7.10)
- EGA_CONTRACT_FIELDS constant drives schema typing and builder implementation, ensuring sync with R service contract

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "2.2", "2.3", "3"] },
    { "id": 2, "tasks": ["4.1"] },
    { "id": 3, "tasks": ["4.2", "4.3", "4.4"] },
    { "id": 4, "tasks": ["5.1", "5.2"] },
    { "id": 5, "tasks": ["5.3", "5.4"] },
    { "id": 6, "tasks": ["6"] },
    { "id": 7, "tasks": ["7", "8", "9", "10"] },
    { "id": 8, "tasks": ["11"] },
    { "id": 9, "tasks": ["12"] },
    { "id": 10, "tasks": ["13", "14"] },
    { "id": 11, "tasks": ["15", "16", "17", "18", "19", "20", "21"] },
    { "id": 12, "tasks": ["22", "23", "24"] },
    { "id": 13, "tasks": ["25", "26", "27"] },
    { "id": 14, "tasks": ["28", "29", "30"] },
    { "id": 15, "tasks": ["31", "32", "33"] },
    { "id": 16, "tasks": ["34", "35", "36", "37", "38", "39", "40"] },
    { "id": 17, "tasks": ["41"] },
    { "id": 18, "tasks": ["42"] }
  ]
}
```
