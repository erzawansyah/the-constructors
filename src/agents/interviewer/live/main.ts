/**
 * Live_Interview_Script logic (interviewer-agent design, "Live_Interview_Script").
 *
 * BILLABLE: makes real model calls. Run only by the owner with
 * `npm run interview:live -- --confirm-billable`. No test and no hook imports
 * or starts this module (Requirement 11.15). It has no side effect at import
 * time and holds no configured value.
 */
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";

import { ConfigError, get, type LoadOptions } from "@/lib/config";

import type { Clock } from "../../decision/decide";
import {
  apiKeySecretsForRedaction,
  buildStageModel,
} from "../../models/factory";
import { loadPrompt } from "../../prompt-registry/registry";
import { redactSecrets } from "../../smoke/plan";
import { MemorySink } from "../../trace/sink";
import {
  createInterviewer,
  type ConversationSource,
  type InterruptRow,
  type TurnResult,
} from "../interviewer";

export const CONFIRM_FLAG = "--confirm-billable";

export const LIVE_EXIT_CODES = {
  ok: 0,
  notConfirmed: 2,
  configError: 3,
  failed: 1,
} as const;

/** PROBE ONLY request text, from the design (Requirement 11.10). */
const SUNDAY_SCARIES =
  "Sunday scaries (everyday anticipatory dread about the coming work week, not an anxiety disorder)";

const ROLES = ["scientist", "business"] as const;

/**
 * TypeScript mirror of the `answer_interrupt` rule for free-text questions:
 * the answer must be a string and at most `limit` characters (code points,
 * like Postgres `char_length`). Returns a refusal text or `null` when accepted.
 */
export function checkFreeTextAnswer(
  text: unknown,
  limit: number,
): string | null {
  if (typeof text !== "string") {
    return "The answer must be text.";
  }
  if ([...text].length > limit) {
    return `The answer is longer than the limit of ${limit} characters.`;
  }
  return null;
}

export interface LiveDeps {
  readonly argv: readonly string[];
  readonly write: (text: string) => void;
  readonly readLine: (prompt: string) => Promise<string>;
  readonly clock: Clock;
  readonly config?: LoadOptions;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** In-memory Conversation_Source that mimics `open_interrupt`. */
class MemoryConversation implements ConversationSource {
  private rows: InterruptRow[] = [];
  private counter = 0;

  constructor(
    private readonly clock: Clock,
    private readonly runId: string,
  ) {}

  async listInterviewerRows(runId: string): Promise<readonly InterruptRow[]> {
    return runId === this.runId ? [...this.rows] : [];
  }

  open(
    question: string,
    options: readonly string[] | null,
    purpose: string,
  ): InterruptRow {
    this.counter += 1;
    const row: InterruptRow = {
      id: `live-${String(this.counter).padStart(4, "0")}`,
      stage: "interviewer",
      question,
      options,
      answer: null,
      purpose,
      createdAt: this.clock.isoNow(),
      answeredAt: null,
    };
    this.rows.push(row);
    return row;
  }

  answer(id: string, answer: string): void {
    this.rows = this.rows.map((r) =>
      r.id === id ? { ...r, answer, answeredAt: this.clock.isoNow() } : r,
    );
  }
}

export async function runLiveInterview(deps: LiveDeps): Promise<number> {
  const print = (text: string): void => {
    const secrets = apiKeySecretsForRedaction().map((entry) => entry.value);
    deps.write(redactSecrets(text, secrets));
  };

  // Before any config read (Requirement 11.11).
  if (!deps.argv.includes(CONFIRM_FLAG)) {
    print(
      `This run is billable: it calls real models. Run it with ${CONFIRM_FLAG} to continue.`,
    );
    return LIVE_EXIT_CODES.notConfirmed;
  }

  try {
    const limit = get("runtime", "runs.max_answer_chars", deps.config);
    for (const role of ROLES) {
      print(`\n=== Interview as ${role} ===`);
      const sink = new MemorySink();
      const runId = randomUUID();
      print(`Run id: ${runId}`);
      const conversation = new MemoryConversation(deps.clock, runId);
      const interviewer = createInterviewer({
        buildModel: (config) => buildStageModel("interviewer", config),
        loadPrompt: (stage, config) =>
          loadPrompt(stage, config === undefined ? undefined : { config }),
        sink,
        conversation,
        clock: deps.clock,
        ...(deps.config === undefined ? {} : { config: deps.config }),
      });

      let answer: string | undefined;
      let result: TurnResult;
      for (;;) {
        result = await interviewer.runTurn({
          runId,
          creatorRole: role,
          requestText: SUNDAY_SCARIES,
          ...(answer === undefined ? {} : { answer }),
          stageResultId: null,
        });
        if (result.kind !== "ask") break;

        const row = conversation.open(
          result.question,
          result.options,
          result.purpose,
        );
        print(`\n${result.question}`);
        const options = result.options;
        if (options !== null) {
          options.forEach((o, i) => print(`  ${i + 1}. ${o}`));
        }
        let accepted: string | null = null;
        while (accepted === null) {
          const typed = (await deps.readLine("> ")).trim();
          if (options !== null) {
            const n = Number(typed);
            const chosen = Number.isInteger(n) ? options[n - 1] : undefined;
            if (chosen === undefined) {
              print(`Type a number from 1 to ${options.length}.`);
              continue;
            }
            accepted = chosen;
          } else {
            const refusal = checkFreeTextAnswer(typed, limit);
            if (refusal !== null) {
              print(refusal);
              continue;
            }
            if (typed === "") {
              print("Type an answer.");
              continue;
            }
            accepted = typed;
          }
        }
        conversation.answer(row.id, accepted);
        answer = accepted;
      }

      if (result.kind === "completed") {
        print("\nInterview_Brief:");
        print(JSON.stringify(result.brief, null, 2));
      } else if (result.kind === "bound_failure") {
        print(
          `\nBound_Failure. Checklist ids not known: ${result.notKnown.join(", ")}`,
        );
      }
      print("\nTrace_Records:");
      for (const record of sink.records()) {
        print(JSON.stringify(record));
      }
    }
    return LIVE_EXIT_CODES.ok;
  } catch (error) {
    if (error instanceof ConfigError) {
      print(`Live interview stopped: ${error.message}`);
      return LIVE_EXIT_CODES.configError;
    }
    print(`Live interview failed: ${messageOf(error)}`);
    return LIVE_EXIT_CODES.failed;
  }
}

/** Production dependencies: process argv, console, terminal input, system clock. */
export function realLiveDeps(): LiveDeps {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return {
    argv: process.argv.slice(2),
    write: (text) => {
      console.log(text);
    },
    readLine: (prompt) => rl.question(prompt),
    clock: {
      now: () => performance.now(),
      isoNow: () => new Date().toISOString(),
    },
  };
}
