import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const REDIRECT = "TEST_NEXT_REDIRECT:";
const redirectMock = vi.fn((url: string) => {
  throw new Error(REDIRECT + url);
});
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirectMock(url) }));

vi.mock("@/lib/copy/copy", () => ({
  copy: (key: string) => `TEST ONLY ${key}`,
}));

const signUpMock = vi.fn();
const signInMock = vi.fn();
const signOutMock = vi.fn();
const createClientMock = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => createClientMock(),
}));

import { signIn, signOut, signUp } from "../auth";

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}
const state = { error: null };
const creds = { email: "test@example.test", password: "TEST ONLY pw" };

async function redirectedTo(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (e) {
    const message = (e as Error).message;
    if (message.startsWith(REDIRECT)) return message.slice(REDIRECT.length);
    throw e;
  }
  throw new Error("expected a redirect");
}

beforeEach(() => {
  vi.clearAllMocks();
  signUpMock.mockResolvedValue({ error: null });
  signInMock.mockResolvedValue({ error: null });
  signOutMock.mockResolvedValue({ error: null });
  createClientMock.mockResolvedValue({
    auth: { signUp: signUpMock, signInWithPassword: signInMock, signOut: signOutMock },
  });
});

const unsafe: Array<[string, unknown]> = [
  ["protocol-relative", "//evil.test"],
  ["absolute URL", "https://evil.test"],
  ["backslash", "\\evil"],
  ["control character", "/a\tb"],
  ["newline", "/a\nb"],
  ["empty", ""],
  ["null", null],
  ["undefined", undefined],
  ["non-string", 42],
];

describe.each([
  ["signIn", (next: unknown) => signIn(next as string, state, form(creds))],
  [
    "signUp",
    (next: unknown) => signUp(next as string, state, form({ ...creds, role: "scientist" })),
  ],
])("%s redirect", (_name, run) => {
  it("redirects to a safe next path", async () => {
    expect(await redirectedTo(run("/s/abc?x=1"))).toBe("/s/abc?x=1");
  });

  it.each(unsafe)("falls back to /dashboard for %s", async (_label, value) => {
    expect(await redirectedTo(run(value))).toBe("/dashboard");
  });
});

describe("signIn failure", () => {
  it("returns auth.error_generic without redirecting on a Supabase error", async () => {
    signInMock.mockResolvedValue({ error: { message: "bad" } });
    const result = await signIn("/dashboard", state, form(creds));
    expect(result).toEqual({ error: "TEST ONLY auth.error_generic" });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("treats a thrown error as failure", async () => {
    signInMock.mockRejectedValue(new Error("network"));
    const result = await signIn("/dashboard", state, form(creds));
    expect(result).toEqual({ error: "TEST ONLY auth.error_generic" });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("treats a thrown client creation as failure", async () => {
    createClientMock.mockRejectedValue(new Error("no cookies"));
    const result = await signIn("/dashboard", state, form(creds));
    expect(result).toEqual({ error: "TEST ONLY auth.error_generic" });
  });

  it("fails without calling Supabase when a field is empty", async () => {
    const result = await signIn("/dashboard", state, form({ email: "", password: "x" }));
    expect(result).toEqual({ error: "TEST ONLY auth.error_generic" });
    expect(signInMock).not.toHaveBeenCalled();
  });
});

describe("signUp", () => {
  it("passes the role in user metadata", async () => {
    await redirectedTo(signUp(null, state, form({ ...creds, role: "business" })));
    expect(signUpMock).toHaveBeenCalledWith({
      email: creds.email,
      password: creds.password,
      options: { data: { role: "business" } },
    });
  });

  it.each(["admin", "", "Scientist"])("rejects invalid role %j", async (role) => {
    const result = await signUp("/dashboard", state, form({ ...creds, role }));
    expect(result).toEqual({ error: "TEST ONLY auth.sign_up_error" });
    expect(signUpMock).not.toHaveBeenCalled();
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("returns auth.sign_up_error without redirecting on a Supabase error", async () => {
    signUpMock.mockResolvedValue({ error: { message: "exists" } });
    const result = await signUp("/dashboard", state, form({ ...creds, role: "scientist" }));
    expect(result).toEqual({ error: "TEST ONLY auth.sign_up_error" });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("treats a thrown error as failure", async () => {
    signUpMock.mockRejectedValue(new Error("network"));
    const result = await signUp("/dashboard", state, form({ ...creds, role: "scientist" }));
    expect(result).toEqual({ error: "TEST ONLY auth.sign_up_error" });
    expect(redirectMock).not.toHaveBeenCalled();
  });
});

describe("signOut", () => {
  it("ends the session and redirects to /", async () => {
    expect(await redirectedTo(signOut())).toBe("/");
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });
});
