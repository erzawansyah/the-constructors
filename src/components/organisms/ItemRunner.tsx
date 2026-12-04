"use client";

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { FieldError } from "@/components/atoms/FieldError";
import { SubmitButton } from "@/components/atoms/SubmitButton";
import { LikertScale, type LikertOption } from "@/components/molecules/LikertScale";
import { ProgressBar } from "@/components/molecules/ProgressBar";
import { Button } from "@/components/ui/button";
import { buildAnswers, type Answers } from "@/lib/respondent/submission";

export type RunnerItem = { id: string; text: string };

/**
 * Result of the bound submit action. `ok` carries the server-rendered result
 * page (Requirement 8.11); `unavailable` maps `share link is not available`
 * (8.9); `invalid` maps an `invalid submission:` error (8.10).
 */
export type SubmitOutcome =
  | { status: "ok"; result: ReactNode }
  | { status: "unavailable" }
  | { status: "invalid" };

export type ItemRunnerProps = {
  /** The scale's items in stored order (Requirement 8.5). */
  items: readonly RunnerItem[];
  responseFormat: { options: readonly LikertOption[] };
  /** Raw `respondent.progress_template`, placeholders `{current}` and `{total}`. */
  progressTemplate: string;
  backLabel: string;
  nextLabel: string;
  submitLabel: string;
  /** `respondent.unavailable` (Requirement 8.9). */
  unavailableText: string;
  /** `respondent.submit_error` (Requirement 8.10). */
  errorText: string;
  /**
   * Server action bound to the token by the page. Receives the answers
   * object and the start and end timestamps in milliseconds; the page builds
   * the RPC arguments with `buildSubmitArgs`.
   */
  submitAction: (
    answers: Answers,
    startedAt: number,
    endedAt: number,
  ) => Promise<SubmitOutcome>;
};

/**
 * One item per screen with Back/Next/Submit (Requirements 8.1-8.12).
 * Selections live in a Map keyed by item id, so a scale item id such as
 * "__proto__" is an ordinary key.
 */
export function ItemRunner({
  items,
  responseFormat,
  progressTemplate,
  backLabel,
  nextLabel,
  submitLabel,
  unavailableText,
  errorText,
  submitAction,
}: ItemRunnerProps) {
  const itemTextId = useId();
  const [index, setIndex] = useState(0);
  const [selections, setSelections] = useState<ReadonlyMap<string, number>>(new Map());
  const [pending, startTransition] = useTransition();
  const [outcome, setOutcome] = useState<SubmitOutcome | null>(null);
  const startedAt = useRef<number | null>(null);

  // The runner mounts when the first item is shown (Requirement 8.7).
  useEffect(() => {
    startedAt.current = Date.now();
  }, []);

  if (outcome !== null && outcome.status === "ok") {
    return <>{outcome.result}</>;
  }
  if (outcome !== null && outcome.status === "unavailable") {
    return (
      <p data-slot="item-runner-unavailable" role="alert">
        {unavailableText}
      </p>
    );
  }

  const item = items[index];
  if (item === undefined) {
    throw new Error("ItemRunner: the scale has no items.");
  }
  const isLast = index === items.length - 1;
  const selected = selections.has(item.id) ? (selections.get(item.id) ?? null) : null;

  function select(value: number) {
    const next = new Map(selections);
    next.set(item.id, value);
    setSelections(next);
  }

  function submit() {
    const endedAt = Date.now();
    const answers = buildAnswers(
      items,
      Object.fromEntries(selections),
      responseFormat.options,
    );
    const started = startedAt.current === null ? endedAt : startedAt.current;
    startTransition(async () => {
      setOutcome(await submitAction(answers, started, endedAt));
    });
  }

  return (
    <form
      data-slot="item-runner"
      className="flex w-full flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (isLast && selected !== null && !pending) {
          submit();
        }
      }}
    >
      <ProgressBar
        current={index + 1}
        total={items.length}
        template={progressTemplate}
        templateName="respondent.progress_template"
        placeholders={{ current: "current", total: "total" }}
        className="[&_[data-slot=progress-indicator]]:bg-accent-mark [&_[data-slot=progress-indicator]]:motion-reduce:transition-none [&_[data-slot=progress]]:h-1.5"
      />
      <p
        id={itemTextId}
        data-slot="item-text"
        className="font-display text-[1.5rem] leading-snug font-[650] break-words [font-variation-settings:'SOFT'_60,'WONK'_1]"
      >
        {item.text}
      </p>
      <LikertScale
        key={item.id}
        options={responseFormat.options}
        selected={selected}
        onSelect={select}
        labelledBy={itemTextId}
        disabled={pending}
      />
      <FieldError message={outcome !== null && outcome.status === "invalid" ? errorText : undefined} />
      <div className="flex flex-wrap items-center gap-3">
        {index > 0 ? (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => setIndex(index - 1)}
            className="h-12 px-5 text-[15.5px] font-[650]"
          >
            {backLabel}
          </Button>
        ) : null}
        {isLast ? (
          <SubmitButton
            label={submitLabel}
            pending={pending}
            disabled={selected === null}
            className="ml-auto h-12 px-6 text-[15.5px] font-[650]"
          />
        ) : (
          <Button
            type="button"
            disabled={selected === null || pending}
            onClick={() => setIndex(index + 1)}
            className="ml-auto h-12 px-6 text-[15.5px] font-[650]"
          >
            {nextLabel}
          </Button>
        )}
      </div>
    </form>
  );
}
