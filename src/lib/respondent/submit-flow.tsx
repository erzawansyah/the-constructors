import "server-only";
/**
 * Respondent submit flow (ui-shell Requirements 8.7, 8.9-8.11, 9.1-9.4,
 * 9.6-9.22, 14). Server only.
 *
 * The `"use server"` action in `src/app/actions/submit.ts` can export only
 * async functions, so the logic lives here with the two Supabase clients
 * injected. A test passes fake clients to `performSubmit`, or mocks
 * `@/lib/supabase/server` and `@/lib/supabase/admin` and calls the action.
 *
 * Config and copy are read through the config loader (`get`, `copy`); a null
 * value throws ConfigError and is never replaced by a fallback. They are read
 * before `submit_response`, so an unset decision stops the run before a
 * response is stored.
 */
import { ResultView, type ResultViewProps } from "@/components/organisms/ResultView";
import type { DimensionFeedbackProps } from "@/components/molecules/DimensionFeedback";
import type { SubmitOutcome } from "@/components/organisms/ItemRunner";
import { get } from "@/lib/config";
import { copy } from "@/lib/copy/copy";
import {
  buildResultTexts,
  chooseShareToken,
  selectFeedbackTier,
  type Feedback,
  type ResultTemplates,
} from "./feedback";
import { buildSubmitArgs, type Answers } from "./submission";

/** The `rpc` surface of a Supabase client that this flow uses. */
export type RpcClient = {
  rpc(
    fn: string,
    args: object,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

export type SubmitDeps = {
  /** Session_Client running as `anon` (publishable key). */
  sessionClient: () => Promise<RpcClient> | RpcClient;
  /** Service_Role_Client, called only after a successful submission. */
  serviceClient: () => Promise<RpcClient> | RpcClient;
};

const UNAVAILABLE_MESSAGE = "share link is not available";
const INVALID_PREFIX = "invalid submission:";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** Own `dimension_scores` as returned by `submit_response`, values untouched. */
function parseScores(data: unknown): Map<string, number> | null {
  if (!isRecord(data) || data.status !== "ok") {
    throw new Error("submit_response returned no ok status");
  }
  if (!Object.hasOwn(data, "dimension_scores")) {
    return null;
  }
  const raw = data.dimension_scores;
  if (!isRecord(raw)) {
    throw new Error("submit_response returned dimension_scores that is not an object");
  }
  const entries: [string, number][] = Object.entries(raw).map(([name, value]) => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`submit_response returned a non-numeric score for dimension ${name}`);
    }
    return [name, value];
  });
  return new Map(entries);
}

/** Dimension order of `resolve_share_link`, or null when the link no longer resolves. */
function parseDimensionNames(data: unknown): string[] | null {
  if (!Array.isArray(data) || data.length === 0) {
    return null;
  }
  const row: unknown = data[0];
  if (!isRecord(row) || !Array.isArray(row.dimension_names)) {
    throw new Error("resolve_share_link returned a row without dimension_names");
  }
  return row.dimension_names.map((name: unknown) => {
    if (typeof name !== "string") {
      throw new Error("resolve_share_link returned a dimension name that is not text");
    }
    return name;
  });
}

type ParsedFeedback = { feedback: Feedback; percentiles: Map<string, number> | null };

/** Returns null when the Feedback_Function result has an unexpected shape. */
function parseFeedback(data: unknown): ParsedFeedback | null {
  if (!isRecord(data)) {
    return null;
  }
  const {
    total_response_count,
    comparison_count,
    percentiles,
    share_token_usable,
    catalog_link_token,
  } = data;
  if (
    !isNonNegativeInteger(total_response_count) ||
    !isNonNegativeInteger(comparison_count) ||
    typeof share_token_usable !== "boolean" ||
    !(catalog_link_token === null || typeof catalog_link_token === "string")
  ) {
    return null;
  }
  let percentileMap: Map<string, number> | null = null;
  if (percentiles !== null) {
    if (!isRecord(percentiles)) {
      return null;
    }
    const entries = Object.entries(percentiles);
    if (entries.some(([, value]) => typeof value !== "number")) {
      return null;
    }
    percentileMap = new Map(entries as [string, number][]);
  }
  return {
    feedback: {
      total_response_count,
      comparison_count,
      percentiles: percentileMap === null ? null : Object.fromEntries(percentileMap),
      share_token_usable,
      catalog_link_token,
    },
    percentiles: percentileMap,
  };
}

function readTemplate(key: "feedback.tier1" | "feedback.tier2" | "feedback.tier3" | "respondent.norms_progress_template"): string {
  return get("copy", key);
}

function readPercentileTemplate(): string {
  const allowed = get("copy", "result_phrasing.allowed");
  const first: unknown = allowed[0];
  if (typeof first !== "string" || first === "") {
    throw new Error("copy key result_phrasing.allowed has no first template");
  }
  return first;
}

function resultElement(body: ResultViewProps["body"], disclaimer: string) {
  return <ResultView disclaimer={disclaimer} body={body} />;
}

/**
 * Submits the answers and builds the result page.
 *
 * - `share link is not available` -> `{ status: "unavailable" }`.
 * - Errors starting `invalid submission:` -> `{ status: "invalid" }`.
 * - Any other error propagates (ConfigError included).
 * - After a successful submission, a Feedback_Function error or no result
 *   gives the `feedback_error` result body (Requirement 9.21).
 */
export async function performSubmit(
  deps: SubmitDeps,
  token: string,
  answers: Answers,
  startedAt: number,
  endedAt: number,
): Promise<SubmitOutcome> {
  // Arguments first: never reads the user-agent header (Requirement 8.7).
  const args = buildSubmitArgs(token, answers, startedAt, endedAt);

  // Owner decisions and copy first: an unset value stops before anything is stored.
  const tier2Min = get("procedure", "feedback_tiers.tier2_min");
  const tier3Min = get("procedure", "feedback_tiers.tier3_min");
  selectFeedbackTier(0, tier2Min, tier3Min); // validates the boundaries
  const disclaimer = copy("respondent.result_disclaimer");
  const templates: ResultTemplates = {
    tier1: readTemplate("feedback.tier1"),
    tier2: readTemplate("feedback.tier2"),
    tier3: readTemplate("feedback.tier3"),
    normsProgress: readTemplate("respondent.norms_progress_template"),
  };
  const percentileTemplate = readPercentileTemplate();

  const session = await deps.sessionClient();

  // Dimension order comes from the link while it still resolves (Requirement 9.1).
  const resolved = await session.rpc("resolve_share_link", { p_token: token });
  if (resolved.error !== null) {
    throw new Error(resolved.error.message);
  }
  const dimensionNames = parseDimensionNames(resolved.data);

  const submitted = await session.rpc("submit_response", args);
  if (submitted.error !== null) {
    const message = submitted.error.message;
    if (message === UNAVAILABLE_MESSAGE) {
      return { status: "unavailable" };
    }
    if (message.startsWith(INVALID_PREFIX)) {
      return { status: "invalid" };
    }
    throw new Error(message);
  }
  const scores = parseScores(submitted.data);

  const feedbackError = (): SubmitOutcome => ({
    status: "ok",
    result: resultElement(
      { kind: "feedback_error", savedError: copy("respondent.saved_error") },
      disclaimer,
    ),
  });

  // The exact returned values go back as p_scores (Requirement 9.3).
  const pScores = scores === null ? {} : Object.fromEntries(scores);
  let parsed: ParsedFeedback | null;
  try {
    const service = await deps.serviceClient();
    const response = await service.rpc("respondent_feedback", {
      p_token: token,
      p_scores: pScores,
      p_min_n: tier2Min,
    });
    parsed = response.error === null ? parseFeedback(response.data) : null;
  } catch {
    parsed = null;
  }
  if (parsed === null) {
    return feedbackError();
  }

  let tier: 1 | 2 | 3;
  try {
    tier = buildResultTexts(parsed.feedback, tier2Min, tier3Min, templates).tier;
  } catch {
    return feedbackError();
  }

  const normsProgress = {
    count: parsed.feedback.total_response_count,
    target: tier3Min,
    template: templates.normsProgress,
  };
  const shareToken = chooseShareToken(parsed.feedback, token);
  const share =
    shareToken === null
      ? null
      : {
        url: `/s/${encodeURIComponent(shareToken)}`,
        label: copy("respondent.share_label"),
        confirmText: copy("respondent.share_confirm"),
      };

  if (scores === null) {
    return {
      status: "ok",
      result: resultElement(
        { kind: "hidden", thankYou: copy("respondent.thank_you"), normsProgress, share },
        disclaimer,
      ),
    };
  }

  const ordered = [
    ...(dimensionNames === null ? [] : dimensionNames.filter((name) => scores.has(name))),
    ...[...scores.keys()].filter((name) => dimensionNames === null || !dimensionNames.includes(name)),
  ];
  const sections: DimensionFeedbackProps[] = [];
  for (const name of ordered) {
    const ownMean = scores.get(name);
    if (ownMean === undefined) {
      return feedbackError();
    }
    if (tier === 1) {
      sections.push({
        dimensionName: name,
        tier: 1,
        ownMean,
        tierText: copy("feedback.tier1"),
      });
      continue;
    }
    const percentile =
      parsed.percentiles !== null && parsed.percentiles.has(name)
        ? parsed.percentiles.get(name)
        : undefined;
    if (percentile === undefined) {
      return feedbackError();
    }
    sections.push({
      dimensionName: name,
      tier,
      percentile,
      percentileTemplate,
      comparisonCount: parsed.feedback.comparison_count,
      tierTemplate: tier === 2 ? templates.tier2 : templates.tier3,
    });
  }

  return {
    status: "ok",
    result: resultElement({ kind: "scores", sections, normsProgress, share }, disclaimer),
  };
}
