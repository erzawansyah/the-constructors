/** Validates: Requirements 5.7, 7.1 */
import { describe, expect, it } from "vitest";
import { formatCitationText, verificationNoteSchema } from "../verification";

describe("formatCitationText", () => {
  it("joins all parts with '. '", () => {
    expect(
      formatCitationText({
        authors: ["Aa", "Bb"],
        year: 2001,
        title: "Fake Title",
        containerTitle: "Fake Journal",
      }),
    ).toBe("Aa, Bb. (2001). Fake Title. Fake Journal");
  });

  it("omits missing authors, year and container title", () => {
    expect(
      formatCitationText({
        authors: [],
        year: null,
        title: "Fake Title",
        containerTitle: null,
      }),
    ).toBe("Fake Title");
  });

  it("omits an empty container title and an empty title", () => {
    expect(
      formatCitationText({
        authors: ["Aa"],
        year: 2001,
        title: "",
        containerTitle: "",
      }),
    ).toBe("Aa. (2001)");
  });

  it("returns an empty string when every part is missing", () => {
    expect(
      formatCitationText({
        authors: [],
        year: null,
        title: "",
        containerTitle: null,
      }),
    ).toBe("");
  });
});

describe("verificationNoteSchema", () => {
  const note = {
    kind: "doi_verification",
    source: "crossref",
    doi: "10.0000/fake.1",
    verified_at: "2030-01-01T00:00:00Z",
    run_id: "123e4567-e89b-42d3-a456-426614174000",
  };

  it("accepts the five-key object", () => {
    expect(verificationNoteSchema.safeParse(note).success).toBe(true);
  });

  it("rejects an extra key", () => {
    expect(
      verificationNoteSchema.safeParse({ ...note, comment: "extra" }).success,
    ).toBe(false);
  });

  it("rejects prose", () => {
    expect(
      verificationNoteSchema.safeParse("DOI verified through Crossref.").success,
    ).toBe(false);
  });
});
