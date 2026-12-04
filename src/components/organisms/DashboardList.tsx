import Link from "next/link";
import { StatusLabel, type ScaleStatus } from "@/components/atoms/StatusLabel";
import { CommitteeParade } from "@/components/molecules/CommitteeParade";
import { ValidityBadge } from "@/components/molecules/ValidityBadge";

export type DashboardScale = {
  id: string;
  name: string;
  status: ScaleStatus;
  /** `scales.validity_tier`; null shows no badge. */
  validityTier: number | null;
};

export type DashboardListProps = {
  scales: DashboardScale[];
  /** `dashboard.status_*` texts keyed by status. */
  statusLabels: Readonly<Record<ScaleStatus, string>>;
  /** `dashboard.empty`. */
  emptyText: string;
  /** Resolved rung labels keyed by rung number as a string ("0".."5"). */
  rungLabels: Readonly<Record<string, string>>;
  /** Raw `badge.rung_template`. */
  badgeTemplate: string;
};

function lookup(map: Readonly<Record<string, string>>, key: string, what: string): string {
  if (!Object.hasOwn(map, key)) {
    throw new Error(`DashboardList has no ${what} for ${JSON.stringify(key)}.`);
  }
  return map[key];
}

/** The Creator's scales with status and Badge-size ladder (Requirements 10.1–10.3). */
export function DashboardList({
  scales,
  statusLabels,
  emptyText,
  rungLabels,
  badgeTemplate,
}: DashboardListProps) {
  if (scales.length === 0) {
    return (
      <div
        data-slot="dashboard-empty-box"
        className="flex min-w-0 flex-col items-center gap-4 rounded-3xl border-2 border-dashed p-7 text-center"
      >
        <CommitteeParade tone="idle" size="md" />
        <p data-slot="dashboard-empty" className="text-muted-foreground">
          {emptyText}
        </p>
      </div>
    );
  }
  return (
    <ul data-slot="dashboard-list" className="flex flex-col divide-y overflow-hidden rounded-[1.5rem] border bg-card shadow-card">
      {scales.map((scale) => (
        <li
          key={scale.id}
          className="flex min-w-0 flex-col gap-2 px-5 py-4 hover:bg-muted/50 sm:flex-row sm:items-center sm:justify-between"
        >
          <Link
            href={`/dashboard/scales/${encodeURIComponent(scale.id)}`}
            className="min-w-0 break-words font-medium underline-offset-4 hover:underline"
          >
            {scale.name}
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <StatusLabel
              status={scale.status}
              label={lookup(statusLabels, scale.status, "status label")}
            />
            {scale.validityTier === null ? null : (
              <ValidityBadge
                tier={scale.validityTier}
                label={lookup(rungLabels, String(scale.validityTier), "rung label")}
                template={badgeTemplate}
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
