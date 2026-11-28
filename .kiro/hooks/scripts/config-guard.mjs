// config-guard: PreToolUse hook, matcher "write".
//
// Blocks every agent write to app-config/psychometric-procedure.yaml once the
// file exists (fs_write, str_replace, fs_append, delete_file). Thresholds and
// loop bounds are owner decisions; the owner edits this file by hand.
// Creating the file when it does not exist is allowed, so the config-structure
// spec can write its Initial_Content.

import { existsSync } from "node:fs";
import path from "node:path";
import { allow, block, readHookInput, samePath, writeTargets } from "./hook-input.mjs";

const PROTECTED = "app-config/psychometric-procedure.yaml";

const input = await readHookInput();
const cwd = input.cwd ?? process.cwd();
const protectedPath = path.resolve(cwd, PROTECTED);

for (const target of writeTargets(input)) {
  if (samePath(target, protectedPath) && existsSync(protectedPath)) {
    block(
      `Blocked ${input.tool_name} on ${PROTECTED}: thresholds and loop bounds are owner decisions, ` +
        `and the owner edits this file by hand. Do not retry. Tell the owner which key and value ` +
        `to set, or leave the value null and ask.`,
    );
  }
}
allow();
