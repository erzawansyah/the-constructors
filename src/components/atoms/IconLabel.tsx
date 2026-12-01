import type { LucideIcon } from "lucide-react";

export type IconLabelProps = {
  /** A lucide icon component (Requirement 2.3). */
  icon: LucideIcon;
  label: string;
};

/** A lucide icon followed by its text label. The icon is decorative. */
export function IconLabel({ icon: Icon, label }: IconLabelProps) {
  return (
    <span data-slot="icon-label" className="inline-flex items-center gap-1.5">
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span>{label}</span>
    </span>
  );
}
