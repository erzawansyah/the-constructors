import { describe, expect, it } from "vitest";
import { unsetError } from "../../../src/lib/config";
import { attainableICvi, derived, formatList } from "../derived";
import { resolvePlaceholders, validSiteUrl, type PlaceholderContext } from "../placeholders";

const SOURCE = "landing/content/test.md";
const ctx: PlaceholderContext = { appUrl: "https://app.example.test" };

function failure(text: string, context: PlaceholderContext = ctx): string {
  try {
    resolvePlaceholders(text, context, SOURCE);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected resolvePlaceholders to throw");
}

describe("resolvePlaceholders", () => {
  it("resolves config values, derived values and APP_URL", () => {
    const text = resolvePlaceholders(
      "{procedure:interview.max_iterations} / {derived:judge_count} / {env:APP_URL}",
      ctx,
      SOURCE,
    );
    expect(text).toMatch(/^\d+ \/ \d+ \/ https:\/\/app\.example\.test$/);
  });

  it("resolves a copy string and leaves text without placeholders alone", () => {
    expect(resolvePlaceholders("{copy:measure.tagline} {percentile}", ctx, SOURCE))
      .not.toContain("{copy:");
    expect(resolvePlaceholders("{percentile}% of people", ctx, SOURCE)).toBe(
      "{percentile}% of people",
    );
  });

  it("rejects an unknown kind, naming the placeholder and the file", () => {
    const message = failure("{nope:a.b}");
    expect(message).toContain("{nope:a.b}");
    expect(message).toContain(SOURCE);
  });

  it("rejects an unknown derived name", () => {
    expect(failure("{derived:not_a_thing}")).toContain("not_a_thing");
  });

  it("rejects an unknown config key, naming the key", () => {
    expect(failure("{procedure:interview.not_a_key}")).toContain(
      "interview.not_a_key",
    );
  });

  it("rejects a null (unset) value, naming the key", () => {
    const context: PlaceholderContext = {
      ...ctx,
      lookup: (_file, key) => {
        throw unsetError(key, "procedure-config.yaml");
      },
    };
    const message = failure("{procedure:interview.max_iterations}", context);
    expect(message).toContain("interview.max_iterations");
    expect(message).toContain(SOURCE);
  });

  it("rejects a value that is not a single scalar", () => {
    const context: PlaceholderContext = { ...ctx, lookup: () => ["a", "b"] };
    expect(failure("{copy:measure.tagline}", context)).toContain(
      "{copy:measure.tagline}",
    );
  });

  it("rejects an env name other than APP_URL", () => {
    expect(failure("{env:HOME}")).toContain("HOME");
  });

  it.each([undefined, "", "   "])("rejects APP_URL %j as not set", (appUrl) => {
    expect(failure("{env:APP_URL}", { appUrl })).toContain("APP_URL");
  });

  it("rejects an APP_URL that is not an http(s) URL", () => {
    expect(failure("{env:APP_URL}", { appUrl: "not a url" })).toContain("APP_URL");
    expect(failure("{env:APP_URL}", { appUrl: "ftp://example.test" })).toContain(
      "APP_URL",
    );
  });

  it("removes a trailing slash from APP_URL", () => {
    expect(
      resolvePlaceholders("{env:APP_URL}", { appUrl: "https://app.example.test/" }, SOURCE),
    ).toBe("https://app.example.test");
  });
});

describe("derived values", () => {
  it("formats lists", () => {
    expect(formatList([])).toBe("");
    expect(formatList(["a"])).toBe("a");
    expect(formatList(["a", "b"])).toBe("a and b");
    expect(formatList(["a", "b", "c"])).toBe("a, b and c");
  });

  it("lists the attainable I-CVI values for three judges", () => {
    expect(attainableICvi(3)).toBe("0.00, 0.33, 0.67 and 1.00");
  });

  it("computes the committed counts from the config", () => {
    const judges = Number(derived("judge_count"));
    expect(judges).toBeGreaterThan(0);
    expect(derived("attainable_i_cvi")).toBe(attainableICvi(judges));
    expect(Number(derived("defect_flag_count"))).toBeLessThanOrEqual(
      Number(derived("active_flag_count")),
    );
    expect(Number(derived("checklist_count"))).toBeGreaterThan(0);
    expect(Number(derived("response_points"))).toBeGreaterThan(1);
  });

  it("returns undefined for an unknown name", () => {
    expect(derived("nope")).toBeUndefined();
  });
});

describe("validSiteUrl", () => {
  it.each([undefined, "", "   "])("treats SITE_URL %j as unset", (siteUrl) => {
    expect(validSiteUrl(siteUrl)).toBeUndefined();
  });

  it("accepts an http(s) URL and removes the trailing slash", () => {
    expect(validSiteUrl(" https://site.example.test/ ")).toBe("https://site.example.test");
  });

  it("rejects a SITE_URL that is not an http(s) URL, naming SITE_URL", () => {
    expect(() => validSiteUrl("not a url")).toThrow("SITE_URL is not a valid URL");
    expect(() => validSiteUrl("ftp://site.example.test")).toThrow(
      "SITE_URL must be an http or https URL",
    );
  });
});
