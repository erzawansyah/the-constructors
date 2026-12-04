"use client";

import { BookOpen, Briefcase } from "lucide-react";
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
  /** Optional description line per tile, resolved by the caller. */
  descriptions?: { scientist: string; business: string };
};

const ROLE_ICONS = { scientist: BookOpen, business: Briefcase } as const;

function isCreatorRole(value: string): value is CreatorRole {
  return value === "scientist" || value === "business";
}

/**
 * Scientist / Business role choice wrapping ui/radio-group (Requirements 4.1,
 * 4.2, 4.7). Client component because it handles selection events.
 */
export function RoleToggle({
  value,
  onChange,
  labels,
  name,
  labelledBy,
  descriptions,
}: RoleToggleProps) {
  const idPrefix = useId();
  return (
    <RadioGroup
      data-slot="role-toggle"
      className="flex flex-wrap gap-3"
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
        const description = descriptions?.[role];
        const descId = `${id}-desc`;
        const Icon = ROLE_ICONS[role];
        return (
          <div
            key={role}
            data-slot="role-tile"
            onClick={(event) => {
              // The radio button and its label already select the role; a click anywhere else on
              // the tile (icon, description, padding) selects it and keeps focus on the radio.
              const target = event.target as HTMLElement;
              if (target.closest("[data-slot=radio-group-item], label") !== null) return;
              onChange(role);
              event.currentTarget.querySelector<HTMLElement>("[data-slot=radio-group-item]")?.focus();
            }}
            className="flex min-w-0 cursor-pointer flex-[1_1_240px] flex-col gap-1 rounded-[20px] bg-card px-[18px] py-4 shadow-[inset_0_0_0_1.5px_var(--border)] transition-[box-shadow,background-color] duration-150 hover:shadow-[inset_0_0_0_1.5px_var(--input)] has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 has-[[data-state=checked]]:bg-[color-mix(in_oklch,var(--accent-mark)_8%,var(--card))] has-[[data-state=checked]]:shadow-[inset_0_0_0_2.5px_var(--foreground)] has-[[data-state=checked]]:hover:shadow-[inset_0_0_0_2.5px_var(--foreground)]"
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem
                id={id}
                value={role}
                aria-describedby={description !== undefined ? descId : undefined}
              />
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <Label htmlFor={id} className="cursor-pointer font-bold">
                {labels[role]}
              </Label>
            </div>
            {description !== undefined ? (
              <p id={descId} className="pl-6 text-sm text-muted-foreground">
                {description}
              </p>
            ) : null}
          </div>
        );
      })}
    </RadioGroup>
  );
}
