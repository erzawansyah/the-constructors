import { describe, expect, it } from "vitest";
import { signInHref, signUpHref } from "../auth-links";

describe("auth cross links", () => {
  it("returns bare paths when there are no params", () => {
    expect(signUpHref(undefined, undefined)).toBe("/sign-up");
    expect(signInHref(undefined)).toBe("/sign-in");
  });

  it("drops an unsafe next", () => {
    expect(signInHref("//evil.example")).toBe("/sign-in");
    expect(signInHref("https://evil.example")).toBe("/sign-in");
    expect(signUpHref("/a\\b", undefined)).toBe("/sign-up");
  });

  it("carries a safe next, encoded", () => {
    expect(signInHref("/dashboard/scales/x?a=1&b=2")).toBe(
      "/sign-in?next=%2Fdashboard%2Fscales%2Fx%3Fa%3D1%26b%3D2",
    );
    expect(signUpHref("/generate", undefined)).toBe("/sign-up?next=%2Fgenerate");
  });

  it("carries role only to sign-up and only if valid", () => {
    expect(signUpHref("/generate", "business")).toBe("/sign-up?role=business&next=%2Fgenerate");
    expect(signUpHref(undefined, "scientist")).toBe("/sign-up?role=scientist");
    expect(signUpHref(undefined, "admin")).toBe("/sign-up");
    expect(signInHref("/generate")).not.toContain("role");
  });
});
