import { cn } from "cn";

export type MonoNumberProps = {
  value: number | string;
  className?: string;
};

/**
 * The single atom every metric number renders through (Requirement 13.5):
 * rung numbers, counts, the norms target, progress counts, scores and
 * percentages. Geist Mono with tabular figures (Requirement 2.2).
 */
export function MonoNumber({ value, className }: MonoNumberProps) {
  return (
    <span data-slot="mono-number" className={cn("font-mono tabular-nums", className)}>
      {value}
    </span>
  );
}
