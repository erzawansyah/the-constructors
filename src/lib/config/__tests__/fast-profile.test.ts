// TEST ONLY: the expected values below are the owner-approved fast profile, not production config.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildFastProfile, SCALAR_OVERRIDES } from "../../../../scripts/make-fast-config";
import { clearConfigCache, get, getJudges, getConfigHash } from "../index";

const SOURCE = path.resolve(process.cwd(), "app-config");
const created: string[] = [];

function tempDest(): string {
  const dir = path.join(
    fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "fast-profile-test-")),
    "out",
  );
  created.push(path.dirname(dir));
  return dir;
}

afterEach(() => {
  clearConfigCache();
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("config:fast profile", () => {
  it("applies the approved overrides and leaves app-config/ untouched", () => {
    const before = getConfigHash("procedure");
    const modelBefore = getConfigHash("model");
    const dest = tempDest();
    const result = buildFastProfile(SOURCE, dest);
    clearConfigCache();
    const options = { configDir: dest };

    expect(result.changes).toHaveLength(SCALAR_OVERRIDES.length + 1);
    expect(get("procedure", "item_generation.target_items_per_dimension", options)).toBe(4);
    expect(get("procedure", "item_generation.pool_multiplier", options)).toBe(2);
    expect(get("procedure", "content_panel.max_revision_rounds", options)).toBe(1);
    expect(get("procedure", "literature.max_iterations", options)).toBe(10);
    expect(get("procedure", "structural_screening.boot_iterations", options)).toBe(20);
    expect(get("procedure", "simulation.persona_multiplier", options)).toBe(5);
    expect(getJudges(options).map((j) => j.id)).toEqual(["judge_1", "judge_2"]);

    // Unchanged: all 21 flags, thresholds, seeds, tool intervals.
    expect(get("procedure", "language_review.active_flags", options)).toHaveLength(21);
    expect(get("procedure", "content_panel.i_cvi_threshold", options)).toBe(0.78);
    expect(get("procedure", "structural_screening.random_seed", options)).toBe(123);
    expect(get("runtime", "literature_tools.semantic_scholar.min_interval_seconds", options)).toBe(3);

    const text = fs.readFileSync(path.join(dest, "psychometric-procedure.yaml"), "utf8");
    expect(text.match(/TEST ONLY fast profile/g)).toHaveLength(SCALAR_OVERRIDES.length);
    expect(fs.readFileSync(path.join(dest, "model-config.yaml"), "utf8")).toContain(
      "TEST ONLY fast profile",
    );

    clearConfigCache();
    expect(getConfigHash("procedure")).toBe(before);
    expect(getConfigHash("model")).toBe(modelBefore);
  });
});
