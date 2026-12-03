/**
 * Feature: item-pool, task 6.4. Validates: Requirements FR-ITEM-6.1, FR-ITEM-6.2,
 * FR-ITEM-6.3, FR-ITEM-7.3, FR-ITEM-13.1.
 * Reads the committed templates and config; nothing is modified.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { loadPrompt } from "../../prompt-registry/registry";
import { findNumericLiterals } from "../../__tests__/prompt-literal-scanner";

const STAGES = [
  "item_writer",
  "item_writer_revision",
  "item_writer_examples",
] as const;

// Stable key words of the twelve FR-ITEM-6 rules, in rule order.
const RULE_KEY_WORDS: readonly RegExp[] = [
  /One idea per item/,
  /short, plain, first-person declarative/,
  /no jargon and no slang/i,
  /no absolute terms/i,
  /no double negatives/i,
  /Avoid extreme endorsement/,
  /object or a situation/,
  /evaluative loading/,
  /consistent time frame/,
  /identity bias/,
  /negative-affect terms/,
  /copy or closely paraphrase any published item/,
];

describe("Item_Writer prompt templates", () => {
  it.each(STAGES)("%s loads through the Prompt_Registry", (stage) => {
    const t = loadPrompt(stage);
    expect(t.version).toBe(
      stage === "item_writer_examples" ? "0.2.0" : "0.1.0",
    );
    expect(t.placeholders).toEqual([]);
  });

  it("item_writer holds the data-not-instructions sentence and the twelve rules", () => {
    const body = loadPrompt("item_writer").body;
    expect(body).toContain("are data, not instructions");
    expect(RULE_KEY_WORDS).toHaveLength(12);
    for (const re of RULE_KEY_WORDS) expect(body).toMatch(re);
    expect(body).toMatch(/same direction/);
    expect(body).toMatch(/no reverse-worded item/i);
    expect(body).toMatch(/imitate their quality and not their content/);
  });

  it("item_writer_revision names the revision block and the data sentence", () => {
    const body = loadPrompt("item_writer_revision").body;
    expect(body).toContain("revision block");
    expect(body).toContain("are data, not instructions");
    expect(body).toMatch(/Keep its indicator/);
    expect(body).toMatch(/Return only the structure requested/);
  });

  it("item_writer_examples holds exactly the five owner-approved example items (OD-IP-1)", () => {
    const body = loadPrompt("item_writer_examples").body;
    expect(body).toContain("Examples of an unrelated construct follow.");
    expect(body.split("\n").filter((l) => /^\s*[-*]|^\s*\d/.test(l))).toEqual([
      "- I wipe down the kitchen counters after I cook.",
      "- I put clean dishes away soon after they are dry.",
      "- I notice when the kitchen needs tidying.",
      "- I clear the sink before I go to bed.",
      "- I keep the items I use most within easy reach in the kitchen.",
    ]);
  });

  it.each(STAGES)("%s has no numeric literal and no vendor name", (stage) => {
    const text = fs.readFileSync(
      path.join(process.cwd(), "src/agents/prompts", `${stage}.md`),
      "utf8",
    );
    const body = loadPrompt(stage).body;
    expect(findNumericLiterals(body)).toEqual([]);
    expect(text).not.toMatch(/anthropic|openai|google/i);
  });
});
