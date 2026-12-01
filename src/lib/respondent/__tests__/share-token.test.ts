// Feature: ui-shell, share-token fallback (Requirements 9.17, 9.18, 9.19)
/**
 * Unit tests for `chooseShareToken`: the Share_Scale_Control uses the
 * respondent's own Share_Token while it is a Usable_Link (9.17), else the
 * scale's catalog link token (9.18), else nothing and the control is hidden
 * (9.19).
 *
 * All tokens below are TEST ONLY strings, not real share links.
 */
import { describe, expect, it } from "vitest";
import { chooseShareToken } from "../feedback";

const OWN_TOKEN = "test-only-own-token"; // TEST ONLY
const CATALOG_TOKEN = "test-only-catalog-token"; // TEST ONLY

describe("chooseShareToken", () => {
  it("returns the own token when it is a Usable_Link (9.17)", () => {
    expect(
      chooseShareToken(
        { share_token_usable: true, catalog_link_token: CATALOG_TOKEN },
        OWN_TOKEN,
      ),
    ).toBe(OWN_TOKEN);
  });

  it("returns the own token when usable and there is no catalog token (9.17)", () => {
    expect(
      chooseShareToken(
        { share_token_usable: true, catalog_link_token: null },
        OWN_TOKEN,
      ),
    ).toBe(OWN_TOKEN);
  });

  it("returns the catalog token when the own token is not usable (9.18)", () => {
    expect(
      chooseShareToken(
        { share_token_usable: false, catalog_link_token: CATALOG_TOKEN },
        OWN_TOKEN,
      ),
    ).toBe(CATALOG_TOKEN);
  });

  it("returns null when neither token is usable (9.19)", () => {
    expect(
      chooseShareToken(
        { share_token_usable: false, catalog_link_token: null },
        OWN_TOKEN,
      ),
    ).toBeNull();
  });
});
