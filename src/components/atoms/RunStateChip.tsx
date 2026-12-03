import type { LucideIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { Tone } from "@/lib/run-screen/view";

export type RunStateChipProps = {
  label: string;
  tone: Tone;
  icon?: LucideIcon;
};

const TONE_CLASSES: Record<Tone, string> = {
  waiting: "border-waiting/40 bg-waiting/15 text-foreground",
  kept: "border-kept/40 bg-kept/15 text-foreground",
  dropped: "border-dropped/40 bg-dropped/15 text-foreground",
  active: "border-accent-mark/40 bg-accent-mark/15 text-foreground",
  neutral: "border-border bg-muted text-muted-foreground",
};

/** Run or stage state chip (Requirements 5.1, 5.7); the label carries the meaning, the icon is decorative. */
export function RunStateChip({ label, tone, icon: Icon }: RunStateChipProps) {
  return (
    <Badge
      variant="outline"
      data-slot="run-state-chip"
      data-tone={tone}
      className={TONE_CLASSES[tone]}
    >
      {Icon ? <Icon aria-hidden="true" /> : null}
      {label}
    </Badge>
  );
}
