// Unit tests for the run-screen date formatter (run-screen Requirement 11.5).
// Dates are `TEST ONLY`.
import { describe, expect, it, vi } from "vitest";

import { formatRunDate } from "../run-date";

vi.mock("server-only", () => ({}));

describe("formatRunDate", () => {
  it("formats a UTC timestamp as 'D Mon YYYY, HH:mm UTC'", () => {
    expect(formatRunDate("2026-12-02T14:05:00Z")).toBe("2 Dec 2026, 14:05 UTC");
  });

  it("throws an error naming an unparsable string", () => {
    expect(() => formatRunDate("TEST ONLY not-a-date")).toThrow(
      /TEST ONLY not-a-date/,
    );
  });
});
