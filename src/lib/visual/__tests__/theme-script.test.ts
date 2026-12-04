// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { THEME_SCRIPT, THEME_STORAGE_KEY } from "@/lib/visual/theme-script";

type Listener = () => void;

function stubMatchMedia(initial: boolean) {
  const mq = {
    matches: initial,
    listeners: [] as Listener[],
    addEventListener(_type: string, l: Listener) {
      mq.listeners.push(l);
    },
  };
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => mq,
  });
  return mq;
}

function run() {
  new Function(THEME_SCRIPT)();
}

describe("THEME_SCRIPT", () => {
  afterEach(() => {
    document.documentElement.classList.remove("dark");
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("adds dark when the system prefers dark", () => {
    stubMatchMedia(true);
    run();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("leaves dark off when the system prefers light", () => {
    stubMatchMedia(false);
    run();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("follows a later change of the preference", () => {
    const mq = stubMatchMedia(false);
    run();
    mq.matches = true;
    mq.listeners.forEach((l) => l());
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    mq.matches = false;
    mq.listeners.forEach((l) => l());
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("is a constant with no interpolation", () => {
    expect(typeof THEME_SCRIPT).toBe("string");
    expect(THEME_SCRIPT).not.toContain("${");
  });

  it("a saved dark choice beats a light system preference", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    stubMatchMedia(false);
    run();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("a saved light choice beats a dark system preference, also after a system change", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    const mq = stubMatchMedia(true);
    run();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    mq.matches = false;
    mq.listeners.forEach((l) => l());
    mq.matches = true;
    mq.listeners.forEach((l) => l());
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("ignores an unknown saved value and follows the system", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "TEST ONLY other");
    const mq = stubMatchMedia(true);
    run();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    mq.matches = false;
    mq.listeners.forEach((l) => l());
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("follows the system without throwing when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("TEST ONLY blocked storage");
    });
    stubMatchMedia(true);
    expect(() => run()).not.toThrow();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("uses the storage key theme, the same as the landing site", () => {
    expect(THEME_STORAGE_KEY).toBe("theme");
    expect(THEME_SCRIPT).toContain("getItem('theme')");
  });
});
