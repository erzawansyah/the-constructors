import { Badge } from "@/components/ui/badge";

export type ScaleStatus = "draft" | "published" | "archived";

export type StatusLabelProps = {
  label: string;
  status: ScaleStatus;
};

const STATUS_CLASSES: Record<ScaleStatus, string> = {
  draft: "border-waiting/40 bg-waiting/15 text-foreground",
  published: "border-kept/40 bg-kept/15 text-kept",
  archived: "border-border bg-muted text-muted-foreground",
};

/** Colored scale-status chip (Requirement 10.2); text arrives through props. */
export function StatusLabel({ label, status }: StatusLabelProps) {
  return (
    <Badge
      variant="outline"
      data-slot="status-label"
      data-status={status}
      className={STATUS_CLASSES[status]}
    >
      {label}
    </Badge>
  );
}
