/**
 * Property test for the literature theory plan (design "Theory plan",
 * "Question_Purpose and interrupt validation").
 *
 * Feature: literature-agent, Property 17: Theory questions stay within the
 * bound and every choice is resolved.
 * Validates: Requirements 8.12, 10.2, 10.3, 10.5, 10.6, 10.11, 10.12.
 *
 * The whole run is simulated with the gate rules, `planTheory`,
 * `deriveQuestionState`, `validateLiteratureInterrupts` and
 * `MemoryDecisionWriter`; every attempt re-reads its state from the stored
 * rows, so a retried attempt after a failure is covered.
 *
 * fast-check names used (fc.assert, fc.property, fc.record, fc.integer,
 * fc.constantFrom, fc.array, fc.option) were checked against the installed
 * fast-check 4.11.0 node_modules/fast-check/lib/fast-check.d.ts.
 *
 * All bounds and fixture values are TEST ONLY. Seed: fixed at 20260101
 * (TEST ONLY), the seed of the existing property tests.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { MemoryDecisionWriter } from "../decision-writer";
import {
  deriveQuestionState,
  validateLiteratureInterrupts,
  type LiteratureInterruptRow,
} from "../interrupts";
import { formatLiteraturePurpose } from "../purpose";
import type { DraftReport } from "../schemas";
import { planTheory, type KeyCheckAnswer } from "../theory";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 300; // TEST ONLY
const RUN_ID = "TEST ONLY run";
const GATE_OPTIONS = ["TEST ONLY use existing", "TEST ONLY build new"];

type Role = "scientist" | "business";
type Answer = "true" | "false" | "uncertain";

const answerArb = fc.constantFrom<Answer>("true", "false", "uncertain");

const scenarioArb = fc.record({
  role: fc.constantFrom<Role>("scientist", "business"),
  bound: fc.integer({ min: 0, max: 8 }), // TEST ONLY
  choices: fc.array(
    fc.record({
      alternatives: fc.integer({ min: 2, max: 4 }),
      check: answerArb,
      answerIndex: fc.integer({ min: 0, max: 3 }),
    }),
    { minLength: 0, maxLength: 7 },
  ),
  matches: fc.array(answerArb, { minLength: 0, maxLength: 4 }),
  gateAnswer: fc.integer({ min: 0, max: 1 }),
  // failure after n Committee_Decision writes, per attempt in order
  failures: fc.array(
    fc.option(fc.integer({ min: 0, max: 5 }), { nil: undefined }),
    {
      maxLength: 12,
    },
  ),
});

interface Outcome {
  rows: LiteratureInterruptRow[];
  writer: MemoryDecisionWriter;
  endedEarly: boolean;
  checkCalls: number;
}

type Scenario = typeof scenarioArb extends fc.Arbitrary<infer T> ? T : never;

async function simulate(s: Scenario): Promise<Outcome> {
  const ids = s.choices.map((_, i) => `tc${i + 1}`);
  const draft = {
    theory_choices: ids.map((id) => ({ id })),
  } as unknown as Pick<DraftReport, "theory_choices">;
  const rows: LiteratureInterruptRow[] = [];
  const writer = new MemoryDecisionWriter();
  const keyChecks = new Map<string, KeyCheckAnswer>(); // cached in the record
  let checkCalls = 0;
  let failureIndex = 0;
  let endedEarly = false;

  const append = (purpose: string, options: string[], pick: number) => {
    const n = rows.length + 1;
    rows.push({
      id: `row-${String(n).padStart(3, "0")}`,
      stage: "literature",
      question: "TEST ONLY question",
      options,
      answer: options[pick],
      purpose,
      createdAt: `2026-01-01T00:00:${String(n).padStart(2, "0")}Z`,
      answeredAt: `2026-01-01T00:01:${String(n).padStart(2, "0")}Z`,
    });
  };

  for (let guard = 0; guard < 200; guard += 1) {
    // Attempt start: validate and derive from the stored rows only.
    const ctxAnswer =
      rows.length === 0 ? undefined : rows[rows.length - 1].answer;
    validateLiteratureInterrupts(rows, ctxAnswer);
    const state = deriveQuestionState(rows, draft);
    const failAfter = s.failures[failureIndex];
    failureIndex += 1;
    let writes = 0;
    let failed = false;
    let ended = false;

    if (state.gate === "use_existing") {
      endedEarly = true;
      return { rows, writer, endedEarly, checkCalls };
    }
    if (state.gate === "none" && s.matches.includes("true")) {
      append("existing_scale_gate", GATE_OPTIONS, s.gateAnswer);
      continue; // ask: Creator answers, next attempt
    }

    for (let step = 0; step < 50 && !ended && !failed; step += 1) {
      const committee = new Set(
        (await writer.findCommitteeDecisions(RUN_ID)).map(
          (d) => d.theoryChoiceId,
        ),
      );
      const plan = planTheory({
        role: s.role,
        choiceIds: ids,
        answered: new Set(state.theoryAnswers.keys()),
        committee,
        keyChecks,
        asked: state.theoryQuestionCount,
        bound: s.bound,
      });
      if (plan.kind === "done") return { rows, writer, endedEarly, checkCalls };
      if (plan.kind === "check") {
        for (const id of plan.ids) {
          keyChecks.set(id, s.choices[ids.indexOf(id)].check);
          checkCalls += 1;
        }
        continue;
      }
      if (plan.kind === "ask") {
        const c = s.choices[ids.indexOf(plan.id)];
        const options = Array.from(
          { length: c.alternatives },
          (_, k) => `TEST ONLY ${plan.id} alternative ${String(k)}`,
        );
        append(
          formatLiteraturePurpose({ kind: "theory_choice", choiceId: plan.id }),
          options,
          c.answerIndex % c.alternatives,
        );
        ended = true;
        continue;
      }
      // resolve: one Committee_Decision per unresolved id without a row
      for (const id of plan.ids) {
        if (committee.has(id)) continue;
        if (failAfter !== undefined && writes >= failAfter) {
          failed = true;
          break;
        }
        await writer.write({
          runId: RUN_ID,
          theoryChoiceId: id,
          alternativeIndex: 0,
          decision: "TEST ONLY decision",
          rationale: "TEST ONLY rationale",
          details: {
            theory_choice_id: id,
            alternative_index: 0,
            model_id: "TEST ONLY model",
            vendor: "TEST ONLY vendor",
            temperature: 0,
            generation_settings: {},
            prompt_stage: "TEST ONLY stage",
            prompt_version: "TEST ONLY version",
            stage_result_id: null,
          },
        });
        writes += 1;
      }
    }
    // failed: the next loop pass is the retried attempt on the same rows.
  }
  throw new Error("simulation did not terminate");
}

// Feature: literature-agent, Property 17: Theory questions stay within the bound and every choice is resolved
describe("literature-agent theory plan properties", () => {
  it("Property 17: Theory questions stay within the bound and every choice is resolved", async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        const ids = s.choices.map((_, i) => `tc${i + 1}`);
        const out = await simulate(s);
        const gateRows = out.rows.filter(
          (r) => r.purpose === "existing_scale_gate",
        );
        const theoryRows = out.rows.filter(
          (r) => r.purpose !== "existing_scale_gate",
        );
        const gateNeeded = s.matches.includes("true");

        // gate: at most once, before any theory question, only when needed
        expect(gateRows.length).toBe(gateNeeded ? 1 : 0);
        if (gateRows.length === 1) {
          expect(out.rows[0]).toBe(gateRows[0]);
        }
        if (gateNeeded && s.gateAnswer === 0) {
          expect(out.endedEarly).toBe(true);
          expect(theoryRows).toHaveLength(0);
          expect(out.writer.rows()).toHaveLength(0);
          return;
        }
        expect(out.endedEarly).toBe(false);

        // theory questions: within the bound, one per choice
        expect(theoryRows.length).toBeLessThanOrEqual(s.bound);
        const askedIds = theoryRows.map((r) =>
          r.purpose!.slice("theory_choice:".length),
        );
        expect(new Set(askedIds).size).toBe(askedIds.length);
        if (s.role === "business") {
          for (const id of askedIds) {
            expect(s.choices[ids.indexOf(id)].check).toBe("true");
          }
          // an unanswered-by-bound key choice means the bound was reached
          const keyIds = ids.filter(
            (id) => s.choices[ids.indexOf(id)].check === "true",
          );
          expect(theoryRows.length).toBe(Math.min(s.bound, keyIds.length));
        } else {
          expect(theoryRows.length).toBe(Math.min(s.bound, ids.length));
          // Scientist is asked in draft order
          expect(askedIds).toEqual(ids.slice(0, askedIds.length));
        }

        // every choice resolved exactly once: Creator answer xor Committee_Decision
        const decided = out.writer.rows().map((r) => r.theoryChoiceId);
        expect(new Set(decided).size).toBe(decided.length);
        for (const id of ids) {
          const answered = askedIds.includes(id);
          const committee = decided.includes(id);
          expect(answered !== committee).toBe(true);
        }
        expect(decided.length + askedIds.length).toBe(ids.length);

        // Business: a check is made once per choice that needed one
        if (s.role === "scientist") expect(out.checkCalls).toBe(0);
        else expect(out.checkCalls).toBeLessThanOrEqual(ids.length);
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
