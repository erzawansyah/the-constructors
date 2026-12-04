import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildLanding } from "../build";

export const LANDING_DIR = fileURLToPath(new URL("../../", import.meta.url));

export const APP_URL = "https://app.example.test";

/** Builds the committed content into a fresh temp directory and returns it. */
export function buildToTemp(production: boolean): string {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "landing-dist-"));
  buildLanding({
    contentDir: path.join(LANDING_DIR, "content"),
    publicDir: path.join(outDir, "no-public"),
    outDir,
    appUrl: APP_URL,
    production,
  });
  return outDir;
}

export function read(outDir: string, relative: string): string {
  return fs.readFileSync(path.join(outDir, relative), "utf8");
}

/** Every HTML page of a build as [relative path, html]. */
export function htmlPages(outDir: string): [string, string][] {
  const found: [string, string][] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(path.join(outDir, dir), { withFileTypes: true })) {
      const relative = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(relative);
      else if (entry.name.endsWith(".html")) found.push([relative, read(outDir, relative)]);
    }
  };
  walk("");
  return found;
}
