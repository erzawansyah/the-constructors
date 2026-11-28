// guard: PreToolUse hook, matchers "shell" and "write".
//
// Shell: blocks commands that run `git add`, `git commit` or `git push`
//        (core-rules.md: the owner commits).
// Write: blocks content containing a Supabase secret key (`sb_secret_` followed
//        by a key character; the documentation placeholder `sb_secret_...` is
//        allowed), and any write to a .env file other than .env.example.

import path from "node:path";
import { allow, block, readHookInput, shellCommand, writeContent, writeTargets } from "./hook-input.mjs";

// `git` as a command word (start, or after a separator/subshell), optional global
// options such as `-C <dir>`, `-c k=v`, `--no-pager`, then add / commit / push.
const GIT_WRITE =
  /(^|[\s;&|()`])git(\.exe)?((\s+(-C|-c)\s+\S+)|(\s+--[\w-]+(=\S+)?))*\s+(add|commit|push)\b/i;

// A real key: sb_secret_ followed by at least one key character.
const SECRET_KEY = /sb_secret_[A-Za-z0-9]/;

// .env, .env.local, .env.production, ... (basename), except .env.example.
const ENV_FILE = /^\.env(\..+)?$/i;

const input = await readHookInput();
const tool = input.tool_name ?? "";
const command = shellCommand(input);

if (command && GIT_WRITE.test(command)) {
  const verb = command.match(GIT_WRITE)[8].toLowerCase();
  block(
    `Blocked ${tool}: the command runs \`git ${verb}\`. Never run git add, git commit or git push ` +
      `(core-rules.md). List the files to commit for the owner instead.`,
  );
}

for (const target of writeTargets(input)) {
  const base = path.basename(target);
  if (ENV_FILE.test(base) && base.toLowerCase() !== ".env.example") {
    block(
      `Blocked ${tool} on ${base}: .env files hold secrets and are written by the owner only. ` +
        `Add variable names with placeholders to .env.example instead.`,
    );
  }
}

if (SECRET_KEY.test(writeContent(input))) {
  block(
    `Blocked ${tool}: the content contains a Supabase secret key (sb_secret_...). Secrets live only ` +
      `in environment variables; write a placeholder such as sb_secret_... instead.`,
  );
}

allow();
