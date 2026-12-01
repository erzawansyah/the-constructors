import "server-only";

/**
 * Server-only run date formatter (run-screen Requirement 11.5).
 *
 * Fixed locale and UTC zone, so the text is the same on every server and
 * the Run_List created line does not depend on the host's settings.
 */
export const RUN_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

/** Formats an ISO timestamp as e.g. `2 Dec 2026, 14:05 UTC`. */
export function formatRunDate(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) {
    throw new Error(`Unparsable run created_at "${iso}".`);
  }
  return `${RUN_DATE_FORMAT.format(new Date(time))} UTC`;
}
