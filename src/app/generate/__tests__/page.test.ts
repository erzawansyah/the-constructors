import { describe, expect, it, vi } from "vitest";

const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ redirect }));

import GenerateRedirect from "../page";

describe("/generate (retired)", () => {
  it('redirects to "/"', () => {
    GenerateRedirect();
    expect(redirect).toHaveBeenCalledWith("/");
  });
});
