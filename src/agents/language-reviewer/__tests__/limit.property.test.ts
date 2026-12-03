import fc from "fast-check";
import { describe, it } from "vitest";
import { runLimited } from "../limit";

describe("Property 12: runLimited never exceeds the limit and runs each task once", () => {
  /** **Validates: Requirements FR-LANG-5.4** */
  it("holds for any task count, limit and delays", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 0, max: 3 }), { maxLength: 20 }),
        fc.integer({ min: 1, max: 6 }),
        async (delays, max) => {
          let inFlight = 0;
          let peak = 0;
          const runs = delays.map(() => 0);
          const tasks = delays.map((d, i) => async () => {
            runs[i]++;
            inFlight++;
            peak = Math.max(peak, inFlight);
            await new Promise((r) => setTimeout(r, d));
            inFlight--;
            return i;
          });
          const out = await runLimited(tasks, max);
          return (
            peak <= max &&
            runs.every((n) => n === 1) &&
            out.length === delays.length &&
            out.every((v, i) => v === i)
          );
        },
      ),
      { numRuns: 100, seed: 20260101 }, // TEST ONLY, shared seed
    );
  });
});
