import { describe, expect, it } from "vitest";

import { literatureReportSchema } from "../../literature/schemas";
import { CONFIRM_FLAG, LIVE_EXIT_CODES, runLiveItems } from "../live/main";
import { testLiteratureReport } from "../live/fixtures";

describe("items:live script", () => {
  it("refuses without the flag, prints a dry run and builds no model", async () => {
    const output: string[] = [];
    let built = 0;
    const code = await runLiveItems({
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

  it("TEST ONLY fixture parses as a Literature_Report for both roles", () => {
    for (const role of ["scientist", "business"] as const) {
      expect(() =>
        literatureReportSchema.parse(testLiteratureReport(role)),
      ).not.toThrow();
    }
  });
});
