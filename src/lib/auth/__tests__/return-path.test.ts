import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_RETURN_PATH, isSafeReturnPath, resolveReturnPath } from "../return-path";

describe("return-path", () => {
  it("accepts same-site relative paths", () => {
    for (const p of ["/", "/dashboard", "/s/abc?x=1#h"]) {
      expect(isSafeReturnPath(p)).toBe(true);
      expect(resolveReturnPath(p)).toBe(p);
    }
  });

  it.each(["//evil.test", "https://evil.test", "\\evil", "/a\\b", "/a\tb", "/a\r\nb", "/a\u007f", "", "dashboard"])(
    "rejects %j",
    (value) => {
      expect(isSafeReturnPath(value)).toBe(false);
      expect(resolveReturnPath(value)).toBe(DEFAULT_RETURN_PATH);
    },
  );

  it("rejects non-strings", () => {
    for (const v of [null, undefined, 1, {}, ["/a"]]) {
      expect(isSafeReturnPath(v)).toBe(false);
      expect(resolveReturnPath(v)).toBe("/dashboard");
    }
  });

  // **Validates: Requirements 6.2, 6.5, 6.10**
  it("property: any accepted path starts with one slash and has no backslash or control character", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.string().map((s) => "/" + s), fc.string({ unit: "binary" })), (s) => {
        const out = resolveReturnPath(s);
        expect(out.startsWith("/")).toBe(true);
        expect(out.startsWith("//")).toBe(false);
        expect(out.includes("\\")).toBe(false);
        // eslint-disable-next-line no-control-regex
        expect(/[\u0000-\u001f\u007f]/.test(out)).toBe(false);
        if (isSafeReturnPath(s)) expect(out).toBe(s);
      }),
    );
  });
});
