/**
 * OpenAlex request builder, response schema and mapping (literature-agent
 * design "The three APIs", LD17, OD-L13; Requirements 2.1, 2.6, 2.10, 2.13,
 * 2.19, 6.3, 7.2, 7.3).
 *
 * The key travels only as an `Authorization: Bearer` header, and only when
 * OPENALEX_API_KEY is set and non-empty. No `api_key` or `mailto` parameter is
 * ever sent, also when LITERATURE_CONTACT_EMAIL is set.
 */
import { z } from "zod";
import { normalizeDoi } from "../doi";
import { abstractFromInvertedIndex } from "./abstract";
import type { HttpEnv } from "./http-client";
import {
  nonEmptyOrNull,
  optionalEnv,
  yearOrNull,
  type GetJsonRequest,
  type MappedResults,
  type WorkDraft,
} from "./works";

export type { GetJsonRequest } from "./works";

export const OPENALEX_SELECT =
  "id,doi,display_name,publication_year,authorships,abstract_inverted_index,primary_location";

export function openAlexSearchRequest(
  args: { query: string; perPage: number },
  env: HttpEnv,
): GetJsonRequest {
  const key = optionalEnv(env, "OPENALEX_API_KEY");
  return {
    pathSegments: ["works"],
    query: {
      search: args.query,
      per_page: String(args.perPage),
      select: OPENALEX_SELECT,
    },
    headers: key === undefined ? {} : { Authorization: `Bearer ${key}` },
    notFoundOn404: false,
  };
}

/** Unknown keys (including any license field) are stripped. */
const openAlexResultSchema = z.object({
  id: z.string().nullish(),
  doi: z.string().nullish(),
  display_name: z.string().nullish(),
  publication_year: z.number().nullish(),
  authorships: z
    .array(
      z.object({
        author: z.object({ display_name: z.string().nullish() }).nullish(),
      }),
    )
    .nullish(),
  abstract_inverted_index: z.record(z.string(), z.array(z.number())).nullish(),
  primary_location: z
    .object({
      source: z.object({ display_name: z.string().nullish() }).nullish(),
    })
    .nullish(),
});

export const openAlexSearchResponseSchema = z.object({
  results: z.array(openAlexResultSchema),
});
export type OpenAlexSearchResponse = z.output<
  typeof openAlexSearchResponseSchema
>;

export function mapOpenAlexResults(
  body: OpenAlexSearchResponse,
): MappedResults {
  const works: WorkDraft[] = [];
  let droppedResults = 0;
  for (const result of body.results) {
    const title = nonEmptyOrNull(result.display_name);
    const sourceId = nonEmptyOrNull(result.id);
    if (title === null || sourceId === null) {
      droppedResults += 1;
      continue;
    }
    const rawDoi = nonEmptyOrNull(result.doi);
    works.push({
      sourceTool: "openalex_search_works",
      sourceId,
      title,
      authors: (result.authorships ?? [])
        .map((a) => nonEmptyOrNull(a.author?.display_name))
        .filter((name): name is string => name !== null),
      year: yearOrNull(result.publication_year),
      doi: rawDoi === null ? null : normalizeDoi(rawDoi),
      rawDoi,
      containerTitle: nonEmptyOrNull(
        result.primary_location?.source?.display_name,
      ),
      abstract: abstractFromInvertedIndex(result.abstract_inverted_index),
    });
  }
  return { works, droppedResults };
}

/** Tool input schema of `openalex_search_works`. */
export const openAlexSearchInputSchema = z.strictObject({
  query: z.string().trim().min(1),
});
