import { cn } from "cn";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import { Progress } from "@/components/ui/progress";
import { TemplateText } from "./TemplateText";

export type ProgressBarProps = {
  current: number;
  total: number;
  /**
   * Raw copy template, placeholders unfilled, for example
   * `respondent.progress_template` or `respondent.norms_progress_template`.
   */
  template: string;
  /** Copy key of `template`; named in errors only. */
  templateName: string;
  /** Placeholder names of the two numbers inside `template`. */
  placeholders: { current: string; total: string };
  /** Extra classes on the root, for example to recolour the indicator. */
  className?: string;
};

/**
 * A progress bar with its label (Requirements 8.3, 9.15). Both numbers render
 * through MonoNumber inside the owner's template (Requirements 9.14, 13.5).
 * The bar is capped at full when `current` exceeds `total`.
 */
export function ProgressBar({
  current,
  total,
  template,
  templateName,
  placeholders,
  className,
}: ProgressBarProps) {
  if (!Number.isFinite(total) || total <= 0) {
    throw new Error(`ProgressBar total must be a positive number; received ${String(total)}.`);
  }
  if (!Number.isFinite(current) || current < 0) {
    throw new Error(`ProgressBar current must be a non-negative number; received ${String(current)}.`);
  }
  const percent = Math.min(100, (current / total) * 100);
  return (
    <div data-slot="progress-bar" className={cn("flex flex-col gap-2", className)}>
      <p className="text-sm text-muted-foreground">
        <TemplateText
          templateName={templateName}
          template={template}
          values={{
            [placeholders.current]: <MonoNumber value={current} />,
            [placeholders.total]: <MonoNumber value={total} />,
          }}
        />
      </p>
      <Progress value={percent} />
    </div>
  );
}
