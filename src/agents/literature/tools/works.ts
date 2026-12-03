/**
 * Shared types for the API modules. A WorkDraft is a Work before the
 * ToolRecorder assigns `workKey` and `toolCallId`.
 */
import type { Work } from "../schemas";
import type { HttpEnv } from "./http-client";

export type WorkDraft = Omit<Work, "workKey" | "toolCallId">;

export interface MappedResults {
  readonly works: readonly WorkDraft[];
  /** Results dropped because they had no non-empty title. */
  readonly droppedResults: number;
}

/** The argument object of HttpClient.getJson without the schema. */
export type GetJsonRequest = {
  pathSegments: readonly string[];
  query: Readonly<Record<string, string>>;
  headers: Readonly<Record<string, string>>;
  notFoundOn404: boolean;
};

/** Value of an optional variable, or undefined when unset or empty. */
export function optionalEnv(env: HttpEnv, name: string): string | undefined {
  const value = env.get(name);
  return value === undefined || value === "" ? undefined : value;
}

export function yearOrNull(year: number | null | undefined): number | null {
  return typeof year === "number" && Number.isInteger(year) ? year : null;
}

export function nonEmptyOrNull(text: string | null | undefined): string | null {
  if (text === null || text === undefined) return null;
  return text.trim() === "" ? null : text;
}
