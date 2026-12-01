/**
 * `copy()` helper and consent policy key (ui-shell Requirements 1.3, 7.4).
 *
 * `copy.ts` imports "server-only", whose default export throws outside a
 * React Server Components bundle; it is mocked to an empty module here.
 * `copy()` takes no options, so each test points `APP_CONFIG_DIR` at a temp
 * fixture directory. Fixture texts are TEST ONLY; nothing is written to
 * `app-config/`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import YAML from "yaml";
import { ConfigError } from "@/lib/config";
import {
  readCommittedConfigText,
  useTempDirs,
} from "../../config/__tests__/fixtures";
import { consentPolicyKey } from "../consent";
import { copy } from "../copy";

vi.mock("server-only", () => ({}));

type Tree = Record<string, Record<string, unknown>>;

function committedCopy(): Tree {
  return YAML.parse(readCommittedConfigText("copy")) as Tree;
}

function section(data: Tree, name: string): Record<string, unknown> {
  const value = data[name];
  if (value === undefined)
    throw new Error(`fixture: section '${name}' missing`);
  return value;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("consentPolicyKey (7.4)", () => {
  it("maps research and private to their data-policy keys", () => {
    expect(consentPolicyKey("research")).toBe("consent.data_policy_research");
    expect(consentPolicyKey("private")).toBe("consent.data_policy_private");
  });

  it.each(["public", "", null, undefined, 3])(
    "throws naming the unknown value %j",
    (value) => {
      expect(() => consentPolicyKey(value)).toThrow(
        JSON.stringify(value) ?? "undefined",
      );
    },
  );

  it("unknown value message names the received string", () => {
    expect(() => consentPolicyKey("Research")).toThrow('"Research"');
  });
});

describe("copy() on fixture config dirs (1.3)", () => {
  const temp = useTempDirs();

  it("returns the text with placeholders filled", () => {
    const data = committedCopy();
    section(data, "respondent").progress_template =
      "TEST ONLY item {current} of {total}";
    vi.stubEnv("APP_CONFIG_DIR", temp.writeConfigDir({ copy: data }));

    expect(copy("respondent.progress_template", { current: 2, total: 7 })).toBe(
      "TEST ONLY item 2 of 7",
    );
  });

  it("propagates the loader's ConfigError for an unset key", () => {
    const data = committedCopy();
    // Only open-question texts accept a Null_Value in the schema; a required
    // text set to null fails at load with `invalid_type` instead.
    const scientist = section(data, "clinical_warning").scientist as Record<
      string,
      unknown
    >;
    scientist.body = null; // TEST ONLY
    vi.stubEnv("APP_CONFIG_DIR", temp.writeConfigDir({ copy: data }));

    let caught: unknown;
    try {
      copy("clinical_warning.scientist.body");
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ConfigError);
    const err = caught as ConfigError;
    expect(err.reason).toBe("unset");
    expect(err.key).toBe("clinical_warning.scientist.body");
    expect(err.message).toContain("'clinical_warning.scientist.body'");
  });

  it.each(["research", "private"] as const)(
    "consent body filled for %s has no {data_policy} token and contains the policy text",
    (policy) => {
      const data = committedCopy();
      section(data, "informed_consent").body =
        "TEST ONLY before {data_policy} after";
      section(data, "consent").data_policy_research =
        "TEST ONLY research policy";
      section(data, "consent").data_policy_private = "TEST ONLY private policy";
      vi.stubEnv("APP_CONFIG_DIR", temp.writeConfigDir({ copy: data }));

      const body = copy("informed_consent.body", {
        data_policy: copy(consentPolicyKey(policy)),
      });
      expect(body).not.toContain("{data_policy}");
      expect(body).toBe(`TEST ONLY before TEST ONLY ${policy} policy after`);
    },
  );
});
