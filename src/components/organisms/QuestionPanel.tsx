"use client";

import { useState, useTransition, type FormEvent } from "react";
import type { AnswerResult } from "@/app/actions/pipeline-run";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { buildAnswer } from "@/lib/run-screen/answer";

/**
 * Open Stage_Question of a run (run-screen Requirements 7.1 to 7.8, 7.10).
 * Every text arrives by props; the answer action arrives as a prop. The
 * question, the stage name and the option strings are rendered as text
 * children only.
 */
export function QuestionPanel({
  questionHeading,
  answerOptionsLabel,
  answerTextLabel,
  answerSubmit,
  answerEmpty,
  stageName,
  question,
  options,
  interruptId,
  answerAction,
  onAnswered,
}: {
  questionHeading: string;
  answerOptionsLabel: string;
  answerTextLabel: string;
  answerSubmit: string;
  answerEmpty: string;
  stageName: string;
  question: string;
  options: string[] | null;
  interruptId: string;
  answerAction: (interruptId: string, answer: unknown) => Promise<AnswerResult>;
  onAnswered: (interruptId: string) => void;
}) {
  const [optionIndex, setOptionIndex] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [answered, setAnswered] = useState(false);
  const [pending, startTransition] = useTransition();

  const disabled = pending || answered;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const built = buildAnswer(options, { optionIndex, text });
    if (!built.ok) {
      setMessage(answerEmpty);
      return;
    }
    setMessage(null);
    startTransition(async () => {
      const result = await answerAction(interruptId, built.answer);
      if (result.status === "answered") {
        setAnswered(true);
        onAnswered(interruptId);
      } else {
        setMessage(result.message);
      }
    });
  }

  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-lg border p-4">
      <h2 className="text-base font-semibold">{questionHeading}</h2>
      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
        {stageName}
      </p>
      <p className="min-w-0 text-sm [overflow-wrap:anywhere]">{question}</p>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        {options !== null ? (
          <fieldset className="flex min-w-0 flex-col gap-2" disabled={disabled}>
            <legend className="mb-2 text-sm font-medium">
              {answerOptionsLabel}
            </legend>
            <RadioGroup
              aria-label={answerOptionsLabel}
              value={optionIndex === null ? "" : String(optionIndex)}
              onValueChange={(value) => setOptionIndex(Number(value))}
              disabled={disabled}
            >
              {options.map((option, index) => (
                <div key={index} className="flex items-start gap-2">
                  <RadioGroupItem
                    value={String(index)}
                    id={`${interruptId}-option-${index}`}
                  />
                  <Label
                    htmlFor={`${interruptId}-option-${index}`}
                    className="min-w-0 leading-snug [overflow-wrap:anywhere]"
                  >
                    {option}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </fieldset>
        ) : (
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${interruptId}-answer`}>{answerTextLabel}</Label>
            <Input
              id={`${interruptId}-answer`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={disabled}
            />
          </div>
        )}
        <Button type="submit" disabled={disabled} className="self-start">
          {answerSubmit}
        </Button>
        {message !== null ? (
          <p role="status" aria-live="polite" className="text-sm">
            {message}
          </p>
        ) : null}
      </form>
    </section>
  );
}
