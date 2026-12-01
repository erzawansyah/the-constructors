"use client";

import { useId, useState } from "react";
import { FieldError } from "@/components/atoms/FieldError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RoleToggle, type CreatorRole } from "@/components/molecules/RoleToggle";

export type MeasureBoxProps = {
  heading: string;
  roleLabels: { scientist: string; business: string };
  generateLabel: string;
  /** Shown when the text is empty or no role is chosen (Requirement 4.6). */
  validationMessage: string;
  /**
   * Server action bound by the page. Receives the form fields `topic` and
   * `role`. It is not called when validation fails, so the visitor stays on
   * the Landing_Page.
   */
  action: (formData: FormData) => void | Promise<void>;
};

/**
 * The landing-page "what do you want to measure" form (Requirements 4.1,
 * 4.2, 4.6, 4.7). Client component: it holds the text and the role choice.
 */
export function MeasureBox({
  heading,
  roleLabels,
  generateLabel,
  validationMessage,
  action,
}: MeasureBoxProps) {
  const headingId = useId();
  const [topic, setTopic] = useState("");
  const [role, setRole] = useState<CreatorRole | null>(null);
  const [invalid, setInvalid] = useState(false);

  function submit(formData: FormData) {
    if (topic.trim() === "" || role === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    return action(formData);
  }

  return (
    <form
      data-slot="measure-box"
      action={submit}
      className="flex w-full flex-col gap-4"
    >
      <h2 id={headingId} className="text-xl font-semibold">
        {heading}
      </h2>
      <Input
        name="topic"
        value={topic}
        onChange={(event) => setTopic(event.target.value)}
        aria-labelledby={headingId}
      />
      <RoleToggle
        value={role}
        onChange={setRole}
        labels={roleLabels}
        name="role"
        labelledBy={headingId}
      />
      <FieldError message={invalid ? validationMessage : undefined} />
      <div>
        <Button type="submit">{generateLabel}</Button>
      </div>
    </form>
  );
}
