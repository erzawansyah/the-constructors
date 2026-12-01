// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  usePathname: () => "/dev/components",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import ComponentGalleryPage from "./page";
import * as samples from "./samples";

const dir = __dirname;

beforeAll(() => {
  class ResizeObserverStub {
    observe() { }
    unobserve() { }
    disconnect() { }
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach(() => {
  vi.unstubAllEnvs();
  notFoundMock.mockClear();
});

describe("component gallery page", () => {
  it("calls notFound() in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => ComponentGalleryPage()).toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it("renders in development without calling notFound()", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { container } = render(<ComponentGalleryPage />);
    expect(notFoundMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("TEST ONLY");
  });
});

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

function collectStrings(value: unknown, path: string, out: Array<[string, string]>) {
  if (typeof value === "string") {
    out.push([path, value]);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => collectStrings(v, `${path}[${i}]`, out));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) collectStrings(v, `${path}.${k}`, out);
  }
  // numbers, booleans, null: exempt
}

describe("gallery samples", () => {
  it("every sample string carries the TEST ONLY marker", () => {
    const strings: Array<[string, string]> = [];
    for (const [name, value] of Object.entries(samples)) collectStrings(value, name, strings);
    expect(strings.length).toBeGreaterThan(20);

    // Enumerated values are not text; tierAfter is the suffix half of a
    // before/after pair whose "before" half carries the marker.
    const enumKeys = /\.(sourceType|kind|status|creatorRole)$/;
    const unmarked = strings.filter(([path, s]) => {
      if (enumKeys.test(path) || path === "atomSamples.tierAfter") return false;
      // Machine-readable timestamps are not text; URL tokens use the hyphenated marker.
      if (ISO_TIMESTAMP.test(s)) return false;
      return !s.includes("TEST ONLY") && !s.includes("TEST-ONLY");
    });
    expect(unmarked).toEqual([]);
  });

});

describe("gallery source imports", () => {
  const files = ["page.tsx", "GalleryInteractive.tsx", "samples.ts"];
  const forbidden = [
    /copy-text|\/copy["']|lib\/copy|copy\(/,
    /lib\/config|config\/loader|app-config/,
    /@\/agents|\/agents\//,
    /service-role|supabase\/admin|SUPABASE_SECRET_KEY/,
  ];

  for (const file of files) {
    it(`${file} imports no copy helper, config loader, agents or service-role module`, () => {
      const source = readFileSync(join(dir, file), "utf8");
      const importLines = source
        .split("\n")
        .filter((l) => /^\s*(import|export)\b.*from\s|^\s*from\s|require\(|import\(/.test(l));
      for (const pattern of forbidden) {
        expect(importLines.filter((l) => pattern.test(l))).toEqual([]);
      }
    });
  }
});
