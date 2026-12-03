/**
 * Crossref request builder, response schema and mapping (literature-agent
 * design "The three APIs"; Requirements 2.2, 2.6, 2.13, 2.19, 6.3, 7.2, 7.3).
 *
 * Crossref is the only API that receives LITERATURE_CONTACT_EMAIL, as the
 * `mailto` query parameter, and only when the variable is set and non-empty.
 */
import { z } from "zod";
import { normalizeDoi } from "../doi";
import type { HttpEnv } from "./http-client";
import {
  nonEmptyOrNull,
  optionalEnv,
  yearOrNull,
  type GetJsonRequest,
  type WorkDraft,
} from "./works";

export function crossrefLookupRequest(
  args: { doi: string },
  env: HttpEnv,
): GetJsonRequest {
  const normalized = normalizeDoi(args.doi);
  if (normalized === null) {
    throw new Error("Crossref lookup needs a DOI that normalizes.");
  }
  const mailto = optionalEnv(env, "LITERATURE_CONTACT_EMAIL");
  return {
    pathSegments: ["works", normalized],
    query: mailto === undefined ? {} : { mailto },
    headers: {},
    notFoundOn404: true,
  };
}

/** Unknown keys (including any license field) are stripped. */
export const crossrefResponseSchema = z.object({
  message: z.object({
    DOI: z.string().nullish(),
    title: z.array(z.string()).nullish(),
    author: z
      .array(
        z.object({
          given: z.string().nullish(),
          family: z.string().nullish(),
          name: z.string().nullish(),
        }),
      )
      .nullish(),
    "container-title": z.array(z.string()).nullish(),
    issued: z
      .object({
        "date-parts": z.array(z.array(z.number().nullable())).nullish(),
      })
      .nullish(),
  }),
});
export type CrossrefResponse = z.output<typeof crossrefResponseSchema>;

/** One Work, or null when the record has no non-empty title (counted as dropped by the caller). */
export function mapCrossrefWork(
  body: CrossrefResponse,
  requestedDoi: string,
): WorkDraft | null {
  const m = body.message;
  const title = nonEmptyOrNull(m.title?.[0]);
  if (title === null) return null;
  const rawDoi = nonEmptyOrNull(m.DOI) ?? requestedDoi;
  const authors = (m.author ?? [])
    .map(
      (a) =>
        nonEmptyOrNull(a.name) ??
        nonEmptyOrNull(
          [a.given, a.family]
            .filter((p): p is string => typeof p === "string" && p !== "")
            .join(" "),
        ),
    )
    .filter((name): name is string => name !== null);
  return {
    sourceTool: "crossref_lookup_doi",
    sourceId: rawDoi,
    title,
    authors,
    year: yearOrNull(m.issued?.["date-parts"]?.[0]?.[0]),
    doi: normalizeDoi(rawDoi),
    rawDoi,
    containerTitle: nonEmptyOrNull(m["container-title"]?.[0]),
    abstract: null,
  };
}

/** Tool input schema of `crossref_lookup_doi`; a DOI that normalizes to null is rejected. */
export const crossrefLookupInputSchema = z.strictObject({
  doi: z
    .string()
    .min(1)
    .refine((doi) => normalizeDoi(doi) !== null, {
      error: "doi is not a DOI",
    }),
});
