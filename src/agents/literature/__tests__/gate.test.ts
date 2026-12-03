/**
 * Unit tests for the Existing_Scale_Gate (literature-agent tasks 12.9).
 * Copy values live in a temp config dir and are TEST ONLY; app-config/ is
 * only read and never written.
 */
import fs from "node:fs";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import YAML from "yaml";

import { ConfigError } from "@/lib/config/errors";
import {
  configFilePath,
  copyCommittedConfig,
  removeDir,
} from "@/lib/config/__tests__/fixtures";
import { clearConfigCache } from "@/lib/config/loader";

import {
  buildExistingScaleGate,
  readGateCopy,
  type GateCopy,
  type GateMatch,
} from "../gate";
import type { Work } from "../schemas";
import type { ExistingScaleEntry } from "../verification";
import { fakeWork } from "./fixtures";

/** TEST ONLY copy values for every gate key. */
const TEST_COPY: Record<string, string> = {
  existing_scale_question: "TEST ONLY question. Scales:\n{scale_list}\nTEST ONLY end.",
  scale_list_item_template:
    "{scale_name} | {citation} | {doi} | {doi_status} | {license_status}",
  option_use_existing_scale: "TEST ONLY use",
  option_build_new_scale: "TEST ONLY build",
  doi_verified_label: "TEST ONLY verified",
  doi_unverified_label: "TEST ONLY unverified",
  doi_missing_label: "TEST ONLY no doi",
};
const TEST_LICENSE_UNKNOWN = "TEST ONLY license unknown";

const GATE_KEYS = [
  "literature.existing_scale_question",
  "literature.scale_list_item_template",
  "literature.option_use_existing_scale",
  "literature.option_build_new_scale",
  "literature.license_status.unknown",
  "literature.doi_verified_label",
  "literature.doi_unverified_label",
  "literature.doi_missing_label",
] as const;

const dirs: string[] = [];

/** Temp config dir with TEST ONLY gate copy; `nullKey` is set to null. */
function makeConfig(nullKey?: string): { configDir: string } {
  const dir = copyCommittedConfig(["copy"]);
  dirs.push(dir);
  const file = configFilePath(dir, "copy");
  const data = YAML.parse(fs.readFileSync(file, "utf8")) as {
    literature: Record<string, unknown> & { license_status: Record<string, unknown> };
  };
  Object.assign(data.literature, TEST_COPY);
  data.literature.license_status.unknown = TEST_LICENSE_UNKNOWN;
  if (nullKey !== undefined) {
    const parts = nullKey.split(".").slice(1);
    if (parts.length === 2) data.literature.license_status[parts[1]] = null;
    else data.literature[parts[0]] = null;
  }
  fs.writeFileSync(file, YAML.stringify(data), "utf8");
  return { configDir: dir };
}

beforeEach(() => clearConfigCache());
afterEach(() => {
  clearConfigCache();
  for (const d of dirs.splice(0)) removeDir(d);
});

function entry(n: number): ExistingScaleEntry {
  return {
    id: `es${n}`,
    name: `Fake Scale ${n}`,
    construct_measured: "Fake construct",
    work_key: `w-${n}`,
  };
}

function worksOf(...ws: Work[]): Map<string, Work> {
  return new Map(ws.map((w) => [w.workKey, w]));
}

function copyOf(): GateCopy {
  return readGateCopy(makeConfig());
}

describe("readGateCopy", () => {
  it("reads every TEST ONLY value", () => {
    expect(copyOf()).toEqual({
      question: TEST_COPY.existing_scale_question,
      scaleListItemTemplate: TEST_COPY.scale_list_item_template,
      optionUseExistingScale: "TEST ONLY use",
      optionBuildNewScale: "TEST ONLY build",
      licenseStatusUnknown: TEST_LICENSE_UNKNOWN,
      doiVerifiedLabel: "TEST ONLY verified",
      doiUnverifiedLabel: "TEST ONLY unverified",
      doiMissingLabel: "TEST ONLY no doi",
    });
  });

  it.each(GATE_KEYS)("throws ConfigError naming %s when it is null", (key) => {
    const config = makeConfig(key);
    let caught: unknown;
    try {
      readGateCopy(config);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ConfigError);
    const err = caught as ConfigError;
    expect(err.reason).toBe("unset");
    expect(err.key).toBe(key);
    expect(err.message).toContain(key);
  });
});

describe("buildExistingScaleGate", () => {
  it("builds the exact text for one match", () => {
    const m: GateMatch = { entry: entry(1), doi: "10.0000/fake.1", doiStatus: "verified" };
    const gate = buildExistingScaleGate([m], worksOf(fakeWork(1)), copyOf());
    expect(gate.text).toBe(
      "TEST ONLY question. Scales:\n" +
        "Fake Scale 1 | Fakeauthor1. (2001). Fake title 1. Fake Journal 1 | 10.0000/fake.1 | TEST ONLY verified | TEST ONLY license unknown\n" +
        "TEST ONLY end.",
    );
    expect(gate.options).toEqual(["TEST ONLY use", "TEST ONLY build"]);
    expect(gate.purpose).toBe("existing_scale_gate");
  });

  it("lists two matches in the given order, one per line", () => {
    const ms: GateMatch[] = [
      { entry: entry(2), doi: "10.0000/fake.2", doiStatus: "unverified" },
      { entry: entry(1), doi: "10.0000/fake.1", doiStatus: "verified" },
    ];
    const gate = buildExistingScaleGate(ms, worksOf(fakeWork(1), fakeWork(2)), copyOf());
    expect(gate.text).toBe(
      "TEST ONLY question. Scales:\n" +
        "Fake Scale 2 | Fakeauthor2. (2002). Fake title 2. Fake Journal 2 | 10.0000/fake.2 | TEST ONLY unverified | TEST ONLY license unknown\n" +
        "Fake Scale 1 | Fakeauthor1. (2001). Fake title 1. Fake Journal 1 | 10.0000/fake.1 | TEST ONLY verified | TEST ONLY license unknown\n" +
        "TEST ONLY end.",
    );
  });

  it("uses literature.doi_missing_label for a match without a DOI", () => {
    const m: GateMatch = { entry: entry(1), doi: null, doiStatus: "unverified" };
    const gate = buildExistingScaleGate(
      [m],
      worksOf(fakeWork(1, { doi: null, rawDoi: null })),
      copyOf(),
    );
    expect(gate.text).toContain(" | TEST ONLY no doi | TEST ONLY unverified | ");
  });

  it("inserts tool text containing {scale_list} unchanged", () => {
    const m: GateMatch = {
      entry: { ...entry(1), name: "Name {scale_list}" },
      doi: "10.0000/fake.1",
      doiStatus: "verified",
    };
    const gate = buildExistingScaleGate(
      [m],
      worksOf(fakeWork(1, { title: "Title {scale_list} {doi}" })),
      copyOf(),
    );
    expect(gate.text).toContain("Name {scale_list} | Fakeauthor1. (2001). Title {scale_list} {doi}. Fake Journal 1 | ");
    expect(gate.text.startsWith("TEST ONLY question. Scales:\nName {scale_list}")).toBe(true);
  });

  it("throws naming the entry when its Work is missing", () => {
    const m: GateMatch = { entry: entry(1), doi: null, doiStatus: "unverified" };
    expect(() => buildExistingScaleGate([m], new Map(), copyOf())).toThrow(
      /entry es1 names Work_Key "w-1"/,
    );
  });
});
