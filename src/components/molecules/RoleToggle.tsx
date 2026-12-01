"use client";

import { useId } from "react";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

export type CreatorRole = "scientist" | "business";

const ROLES: readonly CreatorRole[] = ["scientist", "business"];

export type RoleToggleProps = {
  /** The chosen role, or null when none is chosen yet. */
  value: CreatorRole | null;
  onChange: (role: CreatorRole) => void;
  /** Option labels, resolved by the caller (Requirement 4.2). */
  labels: { scientist: string; business: string };
  /** Form field name; Radix renders a hidden input carrying the value. */
  name?: string;
  /** Id of the element that labels the group. */
  labelledBy?: string;
};

function isCreatorRole(value: string): value is CreatorRole {
  return value === "scientist" || value === "business";
}

/**
 * Scientist / Business role choice wrapping ui/radio-group (Requirements 4.1,
 * 4.2, 4.7). Client component because it handles selection events.
 */
export function RoleToggle({ value, onChange, labels, name, labelledBy }: RoleToggleProps) {
  const idPrefix = useId();
  return (
    <RadioGroup
      data-slot="role-toggle"
      className="flex flex-wrap gap-4"
      value={value === null ? "" : value}
      onValueChange={(next) => {
        if (isCreatorRole(next)) {
          onChange(next);
        }
      }}
      name={name}
      aria-labelledby={labelledBy}
    >
      {ROLES.map((role) => {
        const id = `${idPrefix}-${role}`;
        return (
          <div key={role} className="flex items-center gap-2">
            <RadioGroupItem id={id} value={role} />
            <Label htmlFor={id}>{labels[role]}</Label>
          </div>
        );
      })}
    </RadioGroup>
  );
}
