import { MonoNumber } from "@/components/atoms/MonoNumber";
import { formatMetric } from "@/lib/report/format";

export type MetricValueProps = {
  /** The stored value; null is shown as the not-computed text, never as 0. */
  value: number | null;
  /** `ui.report_decimals`, read by the page. */
  decimals: number;
  /** Resolved `report.not_computed`. */
  notComputed: string;
};

/** One metric number through MonoNumber, or the not-computed text. */
export function MetricValue({ value, decimals, notComputed }: MetricValueProps) {
  if (value === null) {
    return <span data-slot="metric-not-computed">{notComputed}</span>;
  }
  return <MonoNumber value={formatMetric(value, decimals)} />;
}
