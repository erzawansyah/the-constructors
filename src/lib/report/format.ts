/**
 * Metric number formatting for the report (report-and-review task 8.1,
 * FR-REP-48). Pure. Decimals follow `ui.report_decimals`; the caller passes
 * the configured value, there is no default here. Display only: the JSON
 * export keeps full precision.
 */

/** The digit string of `value` with `decimals` decimals. A negative zero shows as zero. */
export function formatMetric(value: number, decimals: number): string {
  if (!Number.isFinite(value)) {
    throw new RangeError(`formatMetric: value must be finite, got ${String(value)}`);
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 100) {
    throw new RangeError(
      `formatMetric: decimals must be an integer from 0 to 100, got ${String(decimals)}`,
    );
  }
  const text = value.toFixed(decimals);
  return Number(text) === 0 ? text.replace(/^-/, "") : text;
}
