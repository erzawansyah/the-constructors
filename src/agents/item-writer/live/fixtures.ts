/**
 * TEST ONLY fixtures for the Item_Writer live script. The report is not the
 * result of any research: every text is labeled TEST ONLY and cites nothing.
 */
import type { InterviewBrief } from "../../interviewer/brief-schema";
import {
  literatureReportSchema,
  type LiteratureReport,
} from "../../literature/schemas";

export type LiveRole = "scientist" | "business";

function statement(text: string) {
  return { text, citations: [], modelKnowledge: true, emptySearchBasis: [] };
}

function briefFor(role: LiveRole): InterviewBrief {
  return {
    requestText: "TEST ONLY: Sunday scaries",
    creatorRole: role,
    constructName: "Sunday scaries (TEST ONLY)",
    checklist: {
      construct_definition:
        "TEST ONLY: everyday anticipatory dread about the coming work week, not an anxiety disorder.",
      target_population: "TEST ONLY: adults in paid work.",
      intended_dimensions: "TEST ONLY: two dimensions.",
      time_frame: "TEST ONLY: the last month.",
      context_of_use: "TEST ONLY: self-insight and research.",
    },
    clinical: {
      classification: "non_clinical",
      gateChoice: null,
      constructSource: "request",
    },
    interviewTurns: 1,
  };
}

/** A Literature_Report parsed by `literatureReportSchema`. */
export function testLiteratureReport(role: LiveRole): LiteratureReport {
  return literatureReportSchema.parse({
    brief: briefFor(role),
    framework: {
      definition: statement("TEST ONLY: construct definition."),
      dimensions: [
        {
          id: "d1",
          name: "TEST ONLY dimension one",
          definition: statement("TEST ONLY: definition of dimension one."),
          indicators: [
            {
              id: "d1.i1",
              description: statement("TEST ONLY: indicator one of dimension one."),
            },
            {
              id: "d1.i2",
              description: statement("TEST ONLY: indicator two of dimension one."),
            },
          ],
        },
        {
          id: "d2",
          name: "TEST ONLY dimension two",
          definition: statement("TEST ONLY: definition of dimension two."),
          indicators: [
            {
              id: "d2.i1",
              description: statement("TEST ONLY: indicator one of dimension two."),
            },
          ],
        },
      ],
    },
    existingScales: [],
    existingScaleGate: { asked: false, choice: null, interruptId: null },
    orbitingConstructs: [],
    theoryChoices: [],
    works: [],
  });
}
