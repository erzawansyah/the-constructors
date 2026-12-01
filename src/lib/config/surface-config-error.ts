import "server-only";

import { ConfigError } from "./errors";

/**
 * Surfaces a ConfigError to the segment's `error.tsx` (ui-shell Requirement 1.12).
 *
 * Next.js strips the message of an error thrown in a Server Component in
 * production, so the ConfigError key must be logged and rethrown as a plain
 * `Error`. The message is the loader's own `ConfigError.message` (built in
 * code, names the key and file), never copy text: `errors.page_config` may be
 * the unset key itself. Other errors pass through unchanged, including the
 * control-flow errors of `redirect()` and `notFound()`.
 */
export function surfaceConfigError(error: unknown): never {
  if (error instanceof ConfigError) {
    // The production client receives only a digest; this line holds the full text.
    console.error(`[config] ${error.message}`);
    throw new Error(error.message, { cause: error });
  }
  throw error;
}

/** Runs `render`; a ConfigError it throws is rethrown through `surfaceConfigError`. */
export async function withConfigErrorSurfaced<T>(
  render: () => T | Promise<T>,
): Promise<T> {
  try {
    return await render();
  } catch (error) {
    return surfaceConfigError(error);
  }
}
