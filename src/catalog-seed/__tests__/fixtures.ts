// TEST ONLY fixtures: fake text, fake DOIs, never an item of a published scale.
import type { SeedInput } from "../plan";

export function validSeed(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "TEST ONLY scale",
    construct_name: "TEST ONLY construct",
    citation: "TEST ONLY citation",
    doi: "10.0000/test-only-1",
    license: "open",
    verification_note: "TEST ONLY note",
    dimensions: [
      { name: "TEST ONLY dim A", definition: "TEST ONLY definition A" },
      { name: "TEST ONLY dim B", definition: "TEST ONLY definition B" },
    ],
    response_format: {
      min_option: 1,
      max_option: 3,
      options: [
        { value: 1, label: "TEST ONLY low" },
        { value: 2, label: "TEST ONLY mid" },
        { value: 3, label: "TEST ONLY high" },
      ],
    },
    items: [
      { id: "i1", text: "TEST ONLY item one", dimension: "TEST ONLY dim A" },
      { id: "i2", text: "TEST ONLY item two", dimension: "TEST ONLY dim B", reverse_keyed: false },
    ],
    ...overrides,
  };
}

export function input(file: string, raw: unknown): SeedInput {
  return { file, raw };
}
