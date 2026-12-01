// Route guard tests (ui-shell task 8.3, Requirement 6.6). Only the Supabase client is
// mocked; the guard, redirect and cookie/header copying run for real.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

type SetAll = (
  cookies: { name: string; value: string; options?: Record<string, unknown> }[],
  headers: Record<string, string>,
) => void;

const state = vi.hoisted(() => ({
  claims: null as unknown,
  onGetClaims: undefined as undefined | ((setAll: SetAll) => void),
  setAll: undefined as undefined | SetAll,
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    options: { cookies: { setAll: SetAll } },
  ) => {
    state.setAll = options.cookies.setAll;
    return {
      auth: {
        getClaims: async () => {
          state.onGetClaims?.(options.cookies.setAll);
          return { data: state.claims ? { claims: state.claims } : null };
        },
      },
    };
  },
}));

import { isProtectedPath, signInRedirectUrl, updateSession } from "./proxy";

const signedOut = () => {
  state.claims = null;
};
const signedIn = () => {
  state.claims = { sub: "00000000-0000-0000-0000-000000000000" };
};

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_TEST_ONLY",
  );
  state.onGetClaims = undefined;
  signedOut();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isProtectedPath", () => {
  it.each(["/dashboard", "/dashboard/scales/x", "/runs", "/runs/x"])(
    "protects %s",
    (p) => expect(isProtectedPath(p)).toBe(true),
  );

  it.each([
    "/",
    "/s/x",
    "/sign-in",
    "/dashboardx",
    "/generatex",
    "/generate",
    "/generate/abc",
    "/runsx",
    "/dash",
    "/x/dashboard",
  ])("does not protect %s", (p) => expect(isProtectedPath(p)).toBe(false));
});

describe("signInRedirectUrl", () => {
  it("carries the path and query as an encoded next parameter", () => {
    const url = signInRedirectUrl(
      new URL("http://localhost/dashboard/scales/x?tab=a&b=1"),
    );
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("next")).toBe("/dashboard/scales/x?tab=a&b=1");
  });
});

describe("updateSession, signed out", () => {
  it("redirects /dashboard with 307 to /sign-in?next=%2Fdashboard", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost/dashboard"),
    );
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toBe("/sign-in");
    expect(location.search).toBe("?next=%2Fdashboard");
  });

  it("redirects a nested dashboard path", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost/dashboard/scales/x"),
    );
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).searchParams.get("next")).toBe(
      "/dashboard/scales/x",
    );
  });

  it("redirects /runs/x and keeps the query in next", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost/runs/x?a=1"),
    );
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).searchParams.get("next")).toBe(
      "/runs/x?a=1",
    );
  });

  it.each(["/", "/s/x", "/sign-in", "/dashboardx", "/generate"])(
    "passes %s through",
    async (p) => {
      const res = await updateSession(new NextRequest(`http://localhost${p}`));
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    },
  );
});

describe("updateSession, signed in", () => {
  it.each(["/dashboard", "/dashboard/scales/x", "/runs", "/runs/x"])(
    "passes %s through",
    async (p) => {
      signedIn();
      const res = await updateSession(new NextRequest(`http://localhost${p}`));
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    },
  );
});

describe("updateSession, setAll", () => {
  const refresh: (setAll: SetAll) => void = (setAll) =>
    setAll(
      [{ name: "sb-test-auth", value: "TEST_ONLY", options: { path: "/" } }],
      {
        "Cache-Control":
          "private, no-cache, no-store, must-revalidate, max-age=0",
        Expires: "0",
        Pragma: "no-cache",
      },
    );

  it("puts refreshed cookies and cache headers on a pass-through response", async () => {
    signedIn();
    state.onGetClaims = refresh;
    const res = await updateSession(
      new NextRequest("http://localhost/dashboard"),
    );
    expect(res.cookies.get("sb-test-auth")?.value).toBe("TEST_ONLY");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("pragma")).toBe("no-cache");
    expect(res.headers.get("expires")).toBe("0");
  });

  it("keeps cookies and cache headers on the sign-in redirect", async () => {
    state.onGetClaims = refresh;
    const res = await updateSession(
      new NextRequest("http://localhost/dashboard"),
    );
    expect(res.status).toBe(307);
    expect(res.cookies.get("sb-test-auth")?.value).toBe("TEST_ONLY");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("pragma")).toBe("no-cache");
  });

  it("sets refreshed cookies on the request seen by the rendered page", async () => {
    signedIn();
    state.onGetClaims = refresh;
    const req = new NextRequest("http://localhost/");
    await updateSession(req);
    expect(req.cookies.get("sb-test-auth")?.value).toBe("TEST_ONLY");
  });
});
