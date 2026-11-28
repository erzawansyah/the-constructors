// Shared helpers for PreToolUse command hooks.
//
// Input shape verified by a probe on 2026-11-27 (IDE, PreToolUse STDIN):
//   { session_id, hook_event_name, cwd, tool_name, tool_input }
// "write" matcher tools and their tool_input fields:
//   fs_write     { path, text }
//   str_replace  { path, oldStr, newStr, replace_all }
//   fs_append    { path, text }
//   delete_file  { explanation, targetFile }
// "shell" matcher tools:
//   execute_bash          { command, description, cwd, run_in_background, timeout }
//   control_bash_process  { action, command, cwd, terminalId }
// Paths arrive as absolute Windows paths. Other tools in these categories were
// not probed; their inputs are not inspected.
//
// Exit codes: 0 allows the tool call; any other code blocks it and stderr is
// returned to the agent. These scripts use 2 for "blocked".

import path from "node:path";

export function readHookInput() {
  return new Promise((resolve) => {
    let raw = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => (raw += chunk));
    process.stdin.on("end", () => {
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        // Fail closed: a guard that cannot read its input must not allow the call.
        block(`hook input is not valid JSON (${err.message}); tool call blocked by ${path.basename(process.argv[1])}.`);
      }
    });
  });
}

export function block(reason) {
  process.stderr.write(`${reason}\n`);
  process.exit(2);
}

export function allow() {
  process.exit(0);
}

/** Target paths of a write-category tool call, resolved against the hook cwd. */
export function writeTargets(input) {
  const ti = input.tool_input ?? {};
  const cwd = input.cwd ?? process.cwd();
  const raw = [ti.path, ti.targetFile].filter((p) => typeof p === "string" && p.length > 0);
  return raw.map((p) => path.resolve(cwd, p));
}

/** Text a write-category tool call would put into a file. */
export function writeContent(input) {
  const ti = input.tool_input ?? {};
  return [ti.text, ti.newStr].filter((s) => typeof s === "string").join("\n");
}

/** Shell command of a shell-category tool call, or "" when there is none. */
export function shellCommand(input) {
  const cmd = input.tool_input?.command;
  return typeof cmd === "string" ? cmd : "";
}

/** Case-insensitive, separator-insensitive path equality (Windows file system). */
export function samePath(a, b) {
  const norm = (p) => path.resolve(p).replace(/\\/g, "/").toLowerCase();
  return norm(a) === norm(b);
}
