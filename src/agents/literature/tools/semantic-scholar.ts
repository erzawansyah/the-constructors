/**
 * Semantic Scholar request builders, response schemas and mapping
 * (literature-agent design "The three APIs"; Requirements 2.3, 2.5, 2.6, 2.10,
 * 2.13, 2.19, 6.3, 7.2, 7.3).
 *
 * `x-api-key` is sent only when SEMANTIC_SCHOLAR_API_KEY is set and non-empty.
 */
import { z } from "zod";
import { normalizeDoi } from "../doi";
import type { HttpEnv } from "./http-client";
import {
  nonEmptyOrNull,
  optionalEnv,
  yearOrNull,
  type GetJsonRequest,
  type MappedResults,
  type WorkDraft,
} from "./works";

export const SEMANTIC_SCHOLAR_FIELDS =
  "paperId,title,abstract,year,externalIds,authors,venue";

function headersFor(env: HttpEnv): Readonly<Record<string, string>> {
  const key = optionalEnv(env, "SEMANTIC_SCHOLAR_API_KEY");
  return key === undefined ? {} : { "x-api-key": key };
}

export function semanticScholarSearchRequest(
  args: { query: string; limit: number },
  env: HttpEnv,
): GetJsonRequest {
  return {
    pathSegments: ["graph", "v1", "paper", "search"],
    query: {
      query: args.query,
      limit: String(args.limit),
      fields: SEMANTIC_SCHOLAR_FIELDS,
    },
    headers: headersFor(env),
    notFoundOn404: false,
  };
}

export function semanticScholarPaperRequest(
  args: { paperId: string },
  env: HttpEnv,
): GetJsonRequest {
  return {
    pathSegments: ["graph", "v1", "paper", args.paperId],
    query: { fields: SEMANTIC_SCHOLAR_FIELDS },
    headers: headersFor(env),
    notFoundOn404: true,
  };
}

/** Unknown keys (including any license field) are stripped. */
export const semanticScholarPaperSchema = z.object({
  paperId: z.string().nullish(),
  title: z.string().nullish(),
  abstract: z.string().nullish(),
  year: z.number().nullish(),
  externalIds: z.object({ DOI: z.string().nullish() }).nullish(),
  authors: z.array(z.object({ name: z.string().nullish() })).nullish(),
  venue: z.string().nullish(),
});
export type SemanticScholarPaper = z.output<typeof semanticScholarPaperSchema>;

export const semanticScholarSearchResponseSchema = z.object({
  data: z.array(semanticScholarPaperSchema).nullish(),
});
export type SemanticScholarSearchResponse = z.output<
  typeof semanticScholarSearchResponseSchema
>;

/** One Work, or null when the paper has no non-empty title or id. */
export function mapSemanticScholarPaper(
  paper: SemanticScholarPaper,
  sourceTool: "semantic_scholar_search_papers" | "semantic_scholar_get_paper",
): WorkDraft | null {
  const title = nonEmptyOrNull(paper.title);
  const sourceId = nonEmptyOrNull(paper.paperId);
  if (title === null || sourceId === null) return null;
  const rawDoi = nonEmptyOrNull(paper.externalIds?.DOI);
  return {
    sourceTool,
    sourceId,
    title,
    authors: (paper.authors ?? [])
      .map((a) => nonEmptyOrNull(a.name))
      .filter((name): name is string => name !== null),
    year: yearOrNull(paper.year),
    doi: rawDoi === null ? null : normalizeDoi(rawDoi),
    rawDoi,
    containerTitle: nonEmptyOrNull(paper.venue),
    abstract: nonEmptyOrNull(paper.abstract),
  };
}

export function mapSemanticScholarSearch(
  body: SemanticScholarSearchResponse,
): MappedResults {
  const works: WorkDraft[] = [];
  let droppedResults = 0;
  for (const paper of body.data ?? []) {
    const work = mapSemanticScholarPaper(paper, "semantic_scholar_search_papers");
    if (work === null) droppedResults += 1;
    else works.push(work);
  }
  return { works, droppedResults };
}

/** Tool input schema of `semantic_scholar_search_papers`. */
export const semanticScholarSearchInputSchema = z.strictObject({
  query: z.string().trim().min(1),
});

/** Tool input schema of `semantic_scholar_get_paper`. */
export const semanticScholarPaperInputSchema = z.strictObject({
  paper_id: z.string().trim().min(1),
});
