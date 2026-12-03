import { describe, expect, it } from "vitest";

import { itemWriterOutputSchema } from "../../item-writer/schemas";
import { MemoryPoolStore } from "../../pool/pool-store";
import { CONFIRM_FLAG, LIVE_EXIT_CODES, runLiveLanguage } from "../live/main";
import { testItemWriterOutput, testPoolEntries } from "../live/fixtures";

describe("language:live script", () => {
  it("refuses without the flag, prints a dry run and builds no model", async () => {
    const output: string[] = [];
    let built = 0;
    const code = await runLiveLanguage({
      argv: [],
      write: (t) => output.push(t),
      clock: { now: () => 0, isoNow: () => "2000-01-01T00:00:00.000Z" },
      buildModel: () => {
        built += 1;
        throw new Error("TEST ONLY: must not be called");
      },
    });
    expect(code).toBe(LIVE_EXIT_CODES.notConfirmed);
    expect(code).not.toBe(0);
    expect(built).toBe(0);
    expect(output.join("\n")).toContain(CONFIRM_FLAG);
  });

  it("TEST ONLY fixtures are valid: six items, output parses", async () => {
    expect(() =>
      itemWriterOutputSchema.parse(testItemWriterOutput()),
    ).not.toThrow();
    const store = new MemoryPoolStore();
    await store.append("run-1", null, testPoolEntries());
    expect((await store.load("run-1")).itemIds).toHaveLength(6);
  });
});
