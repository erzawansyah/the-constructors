/**
 * Placeholder resolution. `{kind:key}` is replaced with a value from the app
 * configuration (or APP_URL) at build time. Anything unresolvable throws an
 * error that names the placeholder, the reason and the source file.
 */
import { getByPath, type ConfigFileId, type LoadOptions } from "../../src/lib/config";
import { derived } from "./derived";

const PLACEHOLDER = /\{([a-z_]+):([^}\s]*)\}/g;
const CONFIG_KINDS: readonly string[] = ["procedure", "model", "copy"];

export interface PlaceholderContext {
  /** Value of APP_URL; undefined or empty fails the build. */
  appUrl: string | undefined;
  /** Config loader options (tests may point at another directory). */
  configOptions?: LoadOptions;
  /** Replaces the config lookup (tests). */
  lookup?: (file: ConfigFileId, keyPath: string) => unknown;
}

/** A validated http(s) URL from the environment variable `name`, without a trailing slash. */
function validUrl(name: string, value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new Error(`${name} is not a valid URL`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${name} must be an http or https URL`);
  }
  return value.trim().replace(/\/+$/, "");
}

/** The validated APP_URL, without a trailing slash. */
export function validAppUrl(appUrl: string | undefined): string {
  if (appUrl === undefined || appUrl.trim() === "") {
    throw new Error("APP_URL is not set");
  }
  return validUrl("APP_URL", appUrl);
}

/**
 * The validated SITE_URL (the public origin of this site, used for absolute
 * Open Graph URLs), without a trailing slash. Optional: unset or empty gives
 * undefined; a value that is set must be a valid http or https URL.
 */
export function validSiteUrl(siteUrl: string | undefined): string | undefined {
  if (siteUrl === undefined || siteUrl.trim() === "") return undefined;
  return validUrl("SITE_URL", siteUrl);
}

function scalar(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  throw new Error("the value is not a single string, number or boolean");
}

function resolveOne(kind: string, key: string, ctx: PlaceholderContext): string {
  if (kind === "env") {
    if (key !== "APP_URL") throw new Error(`only APP_URL is available, not ${key}`);
    return validAppUrl(ctx.appUrl);
  }
  if (kind === "derived") {
    const value = derived(key, ctx.configOptions);
    if (value === undefined) throw new Error(`unknown derived value ${key}`);
    return value;
  }
  if (CONFIG_KINDS.includes(kind)) {
    const file = kind as ConfigFileId;
    const value = ctx.lookup
      ? ctx.lookup(file, key)
      : getByPath(file, key, ctx.configOptions);
    return scalar(value);
  }
  throw new Error(`unknown placeholder kind ${kind}`);
}

/** Replaces every placeholder in `text`; `source` names the file in errors. */
export function resolvePlaceholders(
  text: string,
  ctx: PlaceholderContext,
  source: string,
): string {
  return text.replace(PLACEHOLDER, (match, kind: string, key: string) => {
    try {
      return resolveOne(kind, key, ctx);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${source}: placeholder ${match}: ${reason}`);
    }
  });
}
