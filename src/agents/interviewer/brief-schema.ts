import { z } from "zod";

/** Checklist ids of the Interview_Brief. Order equals Appendix A (OD-4). */
export const BRIEF_CHECKLIST_IDS = [
  "construct_definition",
  "target_population",
  "intended_dimensions",
  "time_frame",
  "context_of_use",
] as const;

const entry = z.string().min(1);

export const interviewBriefSchema = z.strictObject({
  requestText: z.string().min(1),
  creatorRole: z.enum(["scientist", "business"]),
  constructName: z.string().min(1),
  checklist: z.strictObject({
    construct_definition: entry,
    target_population: entry,
    intended_dimensions: entry,
    time_frame: entry,
    context_of_use: entry,
  }),
  clinical: z.strictObject({
    classification: z.enum(["clinical", "non_clinical"]),
    gateChoice: z.enum(["proceed", "cancel", "accept", "revise"]).nullable(),
    constructSource: z.enum(["request", "nearby_construct"]),
  }),
  interviewTurns: z.number().int().positive(),
});

export type InterviewBrief = z.infer<typeof interviewBriefSchema>;

/** The brief call's schema: the model fills only these two fields; code fills the rest. */
export const briefModelOutputSchema = interviewBriefSchema.pick({
  constructName: true,
  checklist: true,
});

export type BriefModelOutput = z.infer<typeof briefModelOutputSchema>;
