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
      className="gap-3"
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
          <div key={String(option.value)} className="flex items-center gap-3">
            <RadioGroupItem id={id} value={String(option.value)} />
            <Label htmlFor={id} className="font-normal">
              {option.label}
            </Label>
          </div>
        );
      })}
    </RadioGroup>
  );
}
