// Owner script: `npm run config:fast`. Builds a TEST ONLY fast config profile.
// Copies app-config/ to a new folder under the OS temp directory, applies the
// owner-approved overrides below, validates the copy with the config loader and
// prints the folder path and the PowerShell line that starts the worker with it.
// It only reads app-config/ and never writes inside the repository.
// The override values are owner decisions (Erza, 4 Dec 2026); change them only on request.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMap, isScalar, isSeq, parseDocument, type Document } from "yaml";
import {
  buildEgaConfig,
  clearConfigCache,
  CONFIG_FILES,
  get,
  getJudges,
  loadConfig,
} from "@/lib/config";

const MARKER = "TEST ONLY fast profile";
const JUDGE_ID_REMOVED = "judge_3";

interface ScalarOverride {
  readonly file: "procedure";
  readonly path: readonly string[];
  readonly value: number;
}

/** Approved scalar overrides. Everything else in app-config/ stays as it is. */
export const SCALAR_OVERRIDES: readonly ScalarOverride[] = [
  { file: "procedure", path: ["item_generation", "target_items_per_dimension"], value: 4 },
  { file: "procedure", path: ["item_generation", "pool_multiplier"], value: 2 },
  { file: "procedure", path: ["content_panel", "max_revision_rounds"], value: 1 },
  { file: "procedure", path: ["literature", "max_iterations"], value: 10 },
  { file: "procedure", path: ["structural_screening", "boot_iterations"], value: 20 },
  { file: "procedure", path: ["simulation", "persona_multiplier"], value: 5 },
];

export interface AppliedChange {
  readonly key: string;
  readonly from: string;
  readonly to: string;
}

export interface FastProfileResult {
  readonly dir: string;
  readonly changes: readonly AppliedChange[];
}

function fail(message: string): never {
  throw new Error(`config:fast: ${message}`);
}

function readDocument(filePath: string): Document.Parsed {
  const doc = parseDocument(fs.readFileSync(filePath, "utf8"), { uniqueKeys: true });
  if (doc.errors.length > 0) {
    fail(`${filePath} is not valid YAML: ${doc.errors[0]?.message ?? "unknown error"}`);
  }
  return doc;
}

function applyScalar(doc: Document.Parsed, override: ScalarOverride): AppliedChange {
  const key = override.path.join(".");
  const node = doc.getIn(override.path, true);
  if (!isScalar(node)) fail(`key ${key} is missing or not a single value in the source config.`);
  const from = String(node.value);
  const original = node.comment?.trim();
  node.value = override.value;
  node.comment = ` ${MARKER} (was ${from})${original ? `; original note: ${original}` : ""}`;
  return { key, from, to: String(override.value) };
}

function applyJudges(doc: Document.Parsed): AppliedChange {
  const keyPath = ["stages", "content_panel", "judges"];
  const key = keyPath.join(".");
  const judges = doc.getIn(keyPath, true);
  const parent = doc.getIn(keyPath.slice(0, -1), true);
  if (!isSeq(judges) || !isMap(parent)) fail(`key ${key} is missing or not a list.`);
  const ids = judges.items.map((item) => (isMap(item) ? String(item.get("id")) : "?"));
  const index = ids.indexOf(JUDGE_ID_REMOVED);
  if (index < 0) fail(`${key} has no ${JUDGE_ID_REMOVED} to remove (found: ${ids.join(", ")}).`);
  judges.items.splice(index, 1);
  const pair = parent.items.find((p) => isScalar(p.key) && p.key.value === "judges");
  if (pair === undefined || !isScalar(pair.key)) fail(`cannot locate the judges key in ${key}.`);
  const note = ` ${MARKER}: ${JUDGE_ID_REMOVED} removed (2 judges, still 2 vendors)`;
  pair.key.commentBefore = pair.key.commentBefore ? `${pair.key.commentBefore}\n${note}` : note;
  return { key, from: ids.join(", "), to: ids.filter((id) => id !== JUDGE_ID_REMOVED).join(", ") };
}

/** True when `child` is `parent` or lies inside it. */
function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** Copies `sourceDir` to `destDir`, applies the overrides and validates the result. */
export function buildFastProfile(sourceDir: string, destDir: string): FastProfileResult {
  const changes: AppliedChange[] = [];
  fs.cpSync(sourceDir, destDir, { recursive: true });

  const procedurePath = path.join(destDir, CONFIG_FILES.procedure.fileName);
  const procedure = readDocument(procedurePath);
  for (const override of SCALAR_OVERRIDES) changes.push(applyScalar(procedure, override));
  fs.writeFileSync(procedurePath, procedure.toString({ lineWidth: 0 }), "utf8");

  const modelPath = path.join(destDir, CONFIG_FILES.model.fileName);
  const model = readDocument(modelPath);
  changes.push(applyJudges(model));
  fs.writeFileSync(modelPath, model.toString({ lineWidth: 0 }), "utf8");

  validate(destDir);
  return { dir: destDir, changes };
}

/** Loads every file through the config loader and checks the overrides took effect. */
function validate(dir: string): void {
  clearConfigCache();
  const options = { configDir: dir };
  for (const file of ["procedure", "model", "copy", "runtime"] as const) {
    loadConfig(file, options);
  }
  const judges = getJudges(options);
  if (judges.length !== 2) fail(`expected 2 judges after the override, found ${judges.length}.`);
  buildEgaConfig(options);
  for (const o of SCALAR_OVERRIDES) {
    const key = o.path.join(".");
    const actual = get("procedure", key as never, options);
    if (actual !== o.value) fail(`${key} is ${String(actual)} after the override, expected ${o.value}.`);
  }
  clearConfigCache();
}

function main(): number {
  const repoRoot = process.cwd();
  const sourceDir = path.join(repoRoot, "app-config");
  const parent = fs.realpathSync(os.tmpdir());
  if (isInside(repoRoot, parent)) {
    fail(`the OS temp directory (${parent}) is inside the repository; refusing to write there.`);
  }
  const destDir = fs.mkdtempSync(path.join(parent, "constructors-fast-config-"));
  try {
    const result = buildFastProfile(sourceDir, destDir);
    console.log(`Fast config folder: ${result.dir}`);
    console.log(
      "REMINDER: runs made with this profile are TEST ONLY and must not be shown as real results.",
    );
    console.log("Start the worker with it (PowerShell):");
    console.log(`  $env:APP_CONFIG_DIR = '${result.dir.replaceAll("'", "''")}'; npm run worker`);
    console.log("Overrides applied:");
    for (const c of result.changes) console.log(`  ${c.key}: ${c.from} -> ${c.to}`);
    return 0;
  } catch (error) {
    fs.rmSync(destDir, { recursive: true, force: true });
    const text = error instanceof Error ? error.message : String(error);
    console.error(text);
    return 1;
  }
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main();
}
