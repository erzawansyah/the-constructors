"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import type { AnswerResult } from "@/app/actions/pipeline-run";
import { Button } from "@/components/ui/button";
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
  maxAnswerChars,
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
  /** `runs.max_answer_chars`; shown as the limit of the live count. */
  maxAnswerChars: number;
  answerAction: (interruptId: string, answer: unknown) => Promise<AnswerResult>;
  onAnswered: (interruptId: string) => void;
}) {
  const [optionIndex, setOptionIndex] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [answered, setAnswered] = useState(false);
  const [pending, startTransition] = useTransition();

  const disabled = pending || answered;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Grow with the content: reset, then fit to the scroll height.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  const messageId = `${interruptId}-message`;
  const countId = `${interruptId}-count`;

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
    <section className="flex min-w-0 flex-col gap-3 rounded-lg border-l-4 border-waiting-ink bg-waiting/15 p-4 text-foreground">
      <h2 className="text-base font-semibold">{questionHeading}</h2>
      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
        {stageName}
      </p>
      <p className="min-w-0 font-serif text-read [overflow-wrap:anywhere]">{question}</p>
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
            <textarea
              ref={textareaRef}
              id={`${interruptId}-answer`}
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={disabled}
              aria-invalid={message !== null ? true : undefined}
              aria-describedby={message !== null ? messageId : undefined}
              className="min-h-20 w-full resize-none overflow-hidden rounded-md border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            />
            <p id={countId} className="text-xs text-muted-foreground">
              {text.length} / {maxAnswerChars}
            </p>
          </div>
        )}
        <Button type="submit" disabled={disabled} className="self-start">
          {answerSubmit}
        </Button>
        {message !== null ? (
          <p id={messageId} role="status" aria-live="polite" className="text-sm">
            {message}
          </p>
        ) : null}
      </form>
    </section>
  );
}
