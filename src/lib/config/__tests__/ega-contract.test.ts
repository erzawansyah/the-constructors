import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { EGA_CONTRACT_FIELDS } from "../ega-contract";

// Keeps EGA_CONTRACT_FIELDS in sync with the /ega request schema in
// r-service/CONTRACT.md (Requirement 11.5) and checks that the /ega builder
// does not read the R service URL (Requirement 11.6).

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../../..");
const contractPath = path.join(repoRoot, "r-service", "CONTRACT.md");
const configDir = path.resolve(here, "..");

/** Text between a heading that matches `start` and the next heading of the same level. */
function sectionAfter(text: string, start: RegExp, level: "##" | "###"): string {
  const match = start.exec(text);
  if (match === null) {
    throw new Error(`CONTRACT.md: heading ${String(start)} not found in ${contractPath}`);
  }
  const rest = text.slice(match.index + match[0].length);
  const next = new RegExp(`^${level} `, "m").exec(rest);
  return next === null ? rest : rest.slice(0, next.index);
}

/**
 * Key names of the `"config": { ... }` block of the /ega request schema, in order.
 * The block is read with regexes only: the contract's JSON has `//` comments and
 * `...` placeholders, so it is not valid JSON and is never passed to JSON.parse.
 */
function extractEgaRequestConfigKeys(contract: string): string[] {
  const text = contract.replace(/\r\n/g, "\n");
  const egaSection = sectionAfter(text, /^## Endpoint \d+: `\/ega`.*$/m, "##");
  const requestSection = sectionAfter(egaSection, /^### Request schema\s*$/m, "###");

  const fence = /```json\n([\s\S]*?)```/.exec(requestSection);
  if (fence === null) {
    throw new Error("CONTRACT.md: no ```json block in the /ega request schema section");
  }

  const block = /"config"\s*:\s*\{([^}]*)\}/.exec(fence[1]);
  if (block === null) {
    throw new Error('CONTRACT.md: no "config": { ... } block in the /ega request schema');
  }
  const body = block[1];
  if (body.includes("{")) {
    throw new Error('CONTRACT.md: the /ega "config" block contains a nested brace');
  }

  const keys: string[] = [];
  for (const rawLine of body.split("\n")) {
    const line = rawLine.replace(/\/\/.*$/, "");
    for (const m of line.matchAll(/"([^"]+)"\s*:/g)) {
      keys.push(m[1]);
    }
  }
  return keys;
}

describe("/ega contract sync", () => {
  it("EGA_CONTRACT_FIELDS equals the /ega request config keys in CONTRACT.md, in order (11.5)", () => {
    const keys = extractEgaRequestConfigKeys(readFileSync(contractPath, "utf8"));

    expect(keys).toHaveLength(8);
    expect(EGA_CONTRACT_FIELDS).toHaveLength(8);
    expect(keys).toEqual([...EGA_CONTRACT_FIELDS]);
  });

  it.each(["ega.ts", "ega-contract.ts"])(
    "%s does not reference R_SERVICE_URL (11.6)",
    (fileName) => {
      const source = readFileSync(path.join(configDir, fileName), "utf8");
      expect(source).not.toContain("R_SERVICE_URL");
    },
  );
});
