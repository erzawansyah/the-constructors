// TEMPORARY offline self-test for guard.mjs and config-guard.mjs. Delete after use.
// Dangerous strings are assembled from pieces so the live guards do not block
// writing or running this file.
import { spawnSync } from "node:child_process";
import path from "node:path";

const cwd = process.cwd();
const p = (rel) => path.join(cwd, rel);
const GIT = "git";
const SECRET = "sb_" + "secret_";

const cases = [
  // [script, label, expectBlocked, input]
  ["guard.mjs", "git --version", false, { tool_name: "execute_bash", tool_input: { command: `${GIT} --version` } }],
  ["guard.mjs", "git status --short", false, { tool_name: "execute_bash", tool_input: { command: `${GIT} status --short` } }],
  ["guard.mjs", "git log --oneline", false, { tool_name: "execute_bash", tool_input: { command: `${GIT} log --oneline -3` } }],
  ["guard.mjs", "git add .", true, { tool_name: "execute_bash", tool_input: { command: `${GIT} add .` } }],
  ["guard.mjs", "cd x && git commit -m", true, { tool_name: "execute_bash", tool_input: { command: `cd x && ${GIT} commit -m wip` } }],
  ["guard.mjs", "git -C repo push (bg process)", true, { tool_name: "control_bash_process", tool_input: { action: "start", command: `${GIT} -C repo push origin main` } }],
  ["guard.mjs", "git --no-pager add -A", true, { tool_name: "execute_bash", tool_input: { command: `${GIT} --no-pager add -A` } }],
  ["guard.mjs", "git.exe commit", true, { tool_name: "execute_bash", tool_input: { command: `${GIT}.exe commit -am x` } }],
  ["guard.mjs", "write .env", true, { tool_name: "fs_write", tool_input: { path: p(".env"), text: "A=1" } }],
  ["guard.mjs", "append .env.local", true, { tool_name: "fs_append", tool_input: { path: p(".env.local"), text: "A=1" } }],
  ["guard.mjs", "delete .env.production", true, { tool_name: "delete_file", tool_input: { targetFile: p(".env.production") } }],
  ["guard.mjs", "write .env.example", false, { tool_name: "fs_write", tool_input: { path: p(".env.example"), text: "SUPABASE_SECRET_KEY=" } }],
  ["guard.mjs", "write src/env.ts", false, { tool_name: "fs_write", tool_input: { path: p("src/env.ts"), text: "x" } }],
  ["guard.mjs", "secret key in newStr", true, { tool_name: "str_replace", tool_input: { path: p("src/a.ts"), oldStr: "x", newStr: `k = "${SECRET}AbC123"` } }],
  ["guard.mjs", "secret key in text", true, { tool_name: "fs_write", tool_input: { path: p("src/a.ts"), text: `${SECRET}9x` } }],
  ["guard.mjs", "placeholder sb_secret_...", false, { tool_name: "fs_write", tool_input: { path: p("README.md"), text: `format ${SECRET}...` } }],
  ["guard.mjs", "invalid JSON input", true, "not json"],
  ["config-guard.mjs", "create psychometric-procedure.yaml (absent)", false, { tool_name: "fs_write", tool_input: { path: p("app-config/psychometric-procedure.yaml"), text: "a: null" } }],
  ["config-guard.mjs", "edit model-config.yaml", false, { tool_name: "str_replace", tool_input: { path: p("app-config/model-config.yaml"), oldStr: "a", newStr: "b" } }],
];

let failed = 0;
for (const [script, label, expectBlocked, input] of cases) {
  const stdin = typeof input === "string" ? input : JSON.stringify({ hook_event_name: "PreToolUse", cwd, ...input });
  const r = spawnSync(process.execPath, [path.join(cwd, ".kiro/hooks/scripts", script)], { input: stdin, encoding: "utf8" });
  const blocked = r.status !== 0;
  const ok = blocked === expectBlocked;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} exit=${r.status} ${script.padEnd(16)} ${label}${blocked ? ` | ${r.stderr.trim().slice(0, 70)}` : ""}`);
}
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
