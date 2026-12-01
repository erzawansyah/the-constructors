// @vitest-environment jsdom
/**
 * Property tests for the Pending_Request store (run-screen design, section
 * "Correctness Properties"). Property 9 is the first block. Task 7.3 adds
 * Property 8 to this file as a further top-level `describe` block and reuses
 * `SEED` and `NUM_RUNS`.
 *
 * fast-check names used (checked against the installed fast-check 4.x types):
 * fc.assert, fc.property, fc.string, fc.constantFrom, fc.oneof, fc.record,
 * fc.json, fc.anything, fc.array, fc.integer.
 *
 * Request texts, roles and junk entries are TEST ONLY generated data.
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import { signUpHref } from "@/lib/auth/auth-links";
import {
  PENDING_REQUEST_KEY,
  clearPendingRequest,
  readPendingRequest,
  savePendingRequest,
  type PendingRequest,
  type PendingRequestStorage,
} from "../pending-request";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

/** In-memory storage that records every write call. */
function makeStorage() {
  const map = new Map<string, string>();
  const writes: string[] = [];
  const storage: PendingRequestStorage = {
    getItem: (key) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key, value) => {
      writes.push(`set:${key}`);
      map.set(key, value);
    },
    removeItem: (key) => {
      writes.push(`remove:${key}`);
      map.delete(key);
    },
  };
  return { storage, map, writes };
}

// Not whitespace-only by construction: the marker is part of the text.
const textArb = fc
  .string({ unit: "grapheme", maxLength: 200 })
  .map((s) => `TEST ONLY ${s}`);
const roleArb = fc.constantFrom<PendingRequest["creatorRole"]>(
  "scientist",
  "business",
);
const requestArb = fc.record({
  requestText: textArb,
  creatorRole: roleArb,
});

// Strings that are never a valid Pending_Request: not JSON, or JSON of the
// wrong shape (wrong version, wrong role, blank text, non-object).
const junkArb = fc.oneof(
  fc.string({ maxLength: 100 }).map((s) => `TEST ONLY junk ${s}`),
  fc.json().filter((j) => {
    const v = JSON.parse(j) as unknown;
    return typeof v !== "object" || v === null || Array.isArray(v);
  }),
  fc.constantFrom("null", "[]", "{}", '""', "42", "true"),
  fc
    .record({
      v: fc.oneof(fc.constant(1), fc.integer({ min: 2, max: 9 })),
      requestText: fc.oneof(
        fc.constantFrom("", " ", "\t\n  "),
        fc.integer(),
        fc.constant(null),
      ),
      creatorRole: fc.oneof(
        roleArb,
        fc.constantFrom("admin", "", "Scientist"),
        fc.integer(),
      ),
    })
    .map((e) => JSON.stringify(e)),
  fc
    .record({
      v: fc.integer({ min: 2, max: 9 }),
      requestText: textArb,
      creatorRole: roleArb,
    })
    .map((e) => JSON.stringify(e)),
  fc
    .record({
      v: fc.constant(1),
      requestText: textArb,
      creatorRole: fc.constantFrom("admin", "", "Scientist", "BUSINESS"),
    })
    .map((e) => JSON.stringify(e)),
);

describe("pending-request store properties", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Feature: run-screen, Property 9: Pending_Request store round trip
  // Validates: Requirements 2.3, 2.7, 2.9, 2.11, 2.12, 15.7
  it("save then read returns the same value; clear removes; second save overwrites", () => {
    fc.assert(
      fc.property(requestArb, requestArb, (first, second) => {
        const { storage, map } = makeStorage();

        expect(readPendingRequest(storage)).toBeNull();

        savePendingRequest(storage, first);
        expect(readPendingRequest(storage)).toEqual(first);

        savePendingRequest(storage, second);
        expect(readPendingRequest(storage)).toEqual(second);
        expect(map.size).toBe(1);

        clearPendingRequest(storage);
        expect(readPendingRequest(storage)).toBeNull();
        expect(map.has(PENDING_REQUEST_KEY)).toBe(false);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  // Feature: run-screen, Property 9: Pending_Request store round trip
  // Validates: Requirements 2.3, 2.7, 2.9, 2.11, 2.12, 15.7
  it("an invalid stored entry reads as null and is left in place", () => {
    fc.assert(
      fc.property(junkArb, (junk) => {
        const { storage, map, writes } = makeStorage();
        map.set(PENDING_REQUEST_KEY, junk);

        expect(readPendingRequest(storage)).toBeNull();
        expect(map.get(PENDING_REQUEST_KEY)).toBe(junk);
        expect(writes).toEqual([]);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  // Feature: run-screen, Property 9: Pending_Request store round trip
  // Validates: Requirements 2.3, 2.7, 2.9, 2.11, 2.12, 15.7
  it("writes go only through the passed store, never to a cookie or localStorage", () => {
    const cookieDescriptor = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "cookie",
    );
    expect(cookieDescriptor?.set).toBeDefined();
    const cookieSet = vi.fn();
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get: () => "",
      set: cookieSet,
    });
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const removeItemSpy = vi.spyOn(Storage.prototype, "removeItem");
    const clearSpy = vi.spyOn(Storage.prototype, "clear");

    try {
      fc.assert(
        fc.property(requestArb, (request) => {
          const { storage, writes } = makeStorage();
          savePendingRequest(storage, request);
          readPendingRequest(storage);
          clearPendingRequest(storage);

          expect(writes).toEqual([
            `set:${PENDING_REQUEST_KEY}`,
            `remove:${PENDING_REQUEST_KEY}`,
          ]);
          expect(cookieSet).not.toHaveBeenCalled();
          expect(setItemSpy).not.toHaveBeenCalled();
          expect(removeItemSpy).not.toHaveBeenCalled();
          expect(clearSpy).not.toHaveBeenCalled();
          expect(window.localStorage.getItem(PENDING_REQUEST_KEY)).toBeNull();
        }),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    } finally {
      delete (document as unknown as Record<string, unknown>).cookie;
    }
  });
});

// Names checked against the installed fast-check 4.x types: fc.assert,
// fc.property, fc.constantFrom (already used above).
describe("signed-out Generate target properties", () => {
  // Feature: run-screen, Property 8: Sign-up target never depends on the Request_Text
  // Validates: Requirements 2.1, 2.5, 2.10, 15.4
  it("signUpHref('/', role) is the same for any two Request_Texts and contains no text", () => {
    fc.assert(
      fc.property(textArb, textArb, roleArb, (textA, textB, role) => {
        // The Landing_Page and generateRun build the target without the text;
        // the texts are generated only to show that nothing can depend on them.
        const targetA = signUpHref("/", role);
        const targetB = signUpHref("/", role);

        expect(targetA).toBe(targetB);
        expect(targetA).toBe(`/sign-up?role=${role}&next=%2F`);

        for (const text of [textA, textB]) {
          const forms = [
            text,
            encodeURIComponent(text),
            new URLSearchParams({ t: text }).get("t") as string,
            new URLSearchParams({ t: text }).toString().slice(2),
          ];
          for (const form of forms) {
            expect(targetA.includes(form)).toBe(false);
          }
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
