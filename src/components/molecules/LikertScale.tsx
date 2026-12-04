"use client";

import { useId } from "react";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

export type LikertOption = { value: number; label: string };

export type LikertScaleProps = {
  /** The scale's `response_format.options`, in stored order. */
  options: readonly LikertOption[];
  /** The selected option value, or null when the item is unanswered. */
  selected: number | null;
  /** Receives the numeric `value` of the chosen option, never its label. */
  onSelect: (value: number) => void;
  /** Id of the element holding the item text, which labels the group. */
  labelledBy?: string;
  disabled?: boolean;
};

/**
 * One choice per response option (Requirements 8.1, 8.2): each option shows
 * its `label` and reports its numeric `value`. Wraps ui/radio-group; client
 * component because it handles selection events.
 */
export function LikertScale({
  options,
  selected,
  onSelect,
  labelledBy,
  disabled,
}: LikertScaleProps) {
  const idPrefix = useId();
  return (
    <RadioGroup
      data-slot="likert-scale"
      className="gap-2.5"
      value={selected === null ? "" : String(selected)}
      onValueChange={(next) => {
        // Map back through the options list instead of parsing the string,
        // so only a real option value is ever reported.
        const option = options.find((candidate) => String(candidate.value) === next);
        if (option !== undefined) {
          onSelect(option.value);
        }
      }}
      aria-labelledby={labelledBy}
      disabled={disabled}
    >
      {options.map((option, index) => {
        const id = `${idPrefix}-${index}`;
        return (
          // The label is the whole tile, so a click anywhere on it selects the option; the radio
          // button inside keeps the role, the aria-checked state and the arrow-key behaviour.
          <Label
            key={String(option.value)}
            htmlFor={id}
            data-slot="likert-tile"
            className="min-h-14 w-full min-w-0 cursor-pointer gap-3 rounded-[18px] bg-card px-4 py-3.5 text-base leading-snug font-normal break-words shadow-[inset_0_0_0_1.5px_var(--input)] transition-[box-shadow,background-color] duration-150 hover:shadow-[inset_0_0_0_1.5px_var(--foreground)] has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 has-[[data-state=checked]]:bg-[color-mix(in_oklch,var(--accent-mark)_8%,var(--card))] has-[[data-state=checked]]:shadow-[inset_0_0_0_2.5px_var(--foreground)] has-[[data-state=checked]]:hover:shadow-[inset_0_0_0_2.5px_var(--foreground)] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60"
          >
            <RadioGroupItem id={id} value={String(option.value)} />
            <span className="min-w-0">{option.label}</span>
          </Label>
        );
      })}
    </RadioGroup>
  );
}
