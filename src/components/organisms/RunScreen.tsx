"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

import type { AnswerResult, CancelRunResult } from "@/app/actions/pipeline-run";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import { NAV_LINK_CLASS } from "@/components/atoms/NavLink";
import { RunStateChip } from "@/components/atoms/RunStateChip";
import { RunNotFound } from "@/components/molecules/RunNotFound";
import {
  CommitteeBench,
  type CommitteeBenchItem,
} from "@/components/molecules/CommitteeBench";
import { FloorCard } from "@/components/molecules/FloorCard";
import { MinutesList } from "@/components/molecules/MinutesList";
import { StubNotice } from "@/components/molecules/StubNotice";
import { TemplateText } from "@/components/molecules/TemplateText";
import { BriefPanel } from "@/components/molecules/BriefPanel";
import { TerminalPanel } from "@/components/molecules/TerminalPanel";
import { CancelControl } from "@/components/organisms/CancelControl";
import { QuestionPanel } from "@/components/organisms/QuestionPanel";
import type { CommitteeLabels } from "@/lib/run-screen/committee-labels";
import { useRunPoller } from "@/lib/run-screen/use-run-poller";
import {
  STAGE_STATUS_TONE,
  RUN_STATUS_TONE,
  type RunScreenLabels,
  isTerminalStatus,
  type RunScreenView,
} from "@/lib/run-screen/view";

export type RunScreenProps = {
  runId: string;
  requestText: string | null;
  initialView: RunScreenView;
  labels: RunScreenLabels;
  committee: CommitteeLabels;
  pollIntervalSeconds: number;
  /** `runs.max_answer_chars`, the limit shown beside the free-text answer. */
  maxAnswerChars: number;
  answerAction: (interruptId: string, answer: unknown) => Promise<AnswerResult>;
  cancelAction: (runId: string) => Promise<CancelRunResult>;
};

/** Looks a key up in a label map; throws naming the missing key. */
function lookup<T>(map: Record<string, T>, key: string, mapName: string): T {
  if (!Object.hasOwn(map, key)) {
    throw new Error(`RunScreen: no label "${key}" in ${mapName}.`);
  }
  return map[key];
}

const CANCELLABLE = ["queued", "running", "awaiting_input"] as const;

/** Creator run screen (run-screen Requirements 4.5, 5, 6, 7, 8, 10). */
export function RunScreen({
  runId,
  requestText,
  initialView,
  labels,
  committee,
  pollIntervalSeconds,
  maxAnswerChars,
  answerAction,
  cancelAction,
}: RunScreenProps) {
  const poller = useRunPoller({
    runId,
    initialStatus: initialView.status,
    initialView,
    pollIntervalSeconds,
  });
  const [cancelMessage, setCancelMessage] = useState<string | null>(null);
  const [cancelNotFound, setCancelNotFound] = useState(false);
  const [cancelInFlight, setCancelInFlight] = useState(false);
  const [cancelRequested, setCancelRequested] = useState(false);
  const [answeredQuestionId, setAnsweredQuestionId] = useState<string | null>(
    null,
  );

  const terminalRef = useRef<HTMLElement>(null);
  const terminalShown = poller.view.terminal !== null;
  // After a cancel result, move focus to the terminal outcome once it shows (FR-VIS-50).
  useEffect(() => {
    if (cancelRequested && terminalShown) terminalRef.current?.focus();
  }, [cancelRequested, terminalShown]);

  // Clear the sent text when the run is terminal or a different question opened.
  if (
    answeredQuestionId !== null &&
    (isTerminalStatus(poller.view.status) ||
      (poller.view.status === "awaiting_input" &&
        poller.view.openQuestion?.id !== answeredQuestionId))
  ) {
    setAnsweredQuestionId(null);
  }

  if (poller.notFound || cancelNotFound) {
    return (
      <RunNotFound text={labels.notFound} backLabel={labels.backToDashboard} />
    );
  }

  const view = poller.view;
  const items: CommitteeBenchItem[] = view.stages.map((stage) => ({
    key: stage.name,
    memberName: lookup(committee.memberNames, stage.name, "committee.memberNames"),
    roleName: lookup(labels.stageNames, stage.name, "labels.stageNames"),
    statusLabel:
      stage.status === "answered"
        ? labels.answeredLabel
        : lookup(labels.attemptStatus, stage.status, "labels.attemptStatus"),
    tone: lookup(STAGE_STATUS_TONE, stage.status, "STAGE_STATUS_TONE"),
    status: stage.status,
  }));
  const statusLabel = view.preparingNextQuestion
    ? labels.preparingNextQuestion
    : lookup(labels.runStatus, view.status, "labels.runStatus");
  const statusTone = lookup(RUN_STATUS_TONE, view.status, "RUN_STATUS_TONE");
  // A pending cancel request hides the question form (follow-up 6).
  const cancelPending =
    cancelInFlight || (cancelRequested && !isTerminalStatus(view.status));
  const question =
    view.status === "awaiting_input" && !cancelPending ? view.openQuestion : null;
  const cancellable = (CANCELLABLE as readonly string[]).includes(view.status);
  const asking =
    question !== null ? items.find((i) => i.key === question.stage) : undefined;
  const working =
    question === null &&
    !cancelPending &&
    !isTerminalStatus(view.status) &&
    view.currentStage !== null
      ? items.find((i) => i.key === view.currentStage)
      : undefined;

  const cancelledSlot = items.find((i) => i.status === "cancelled");
  const cancelledBody =
    view.terminal?.kind === "cancelled" && cancelledSlot !== undefined ? (
      <TemplateText
        templateName="run_page.cancelled_stage_template"
        template={committee.cancelledStageTemplate}
        values={{ stage: cancelledSlot.roleName }}
      />
    ) : undefined;
  const stepProgressFor = (key: string) => (
    <TemplateText
      templateName="run_page.step_progress_template"
      template={committee.stepProgressTemplate}
      values={{
        n: <MonoNumber value={items.findIndex((i) => i.key === key) + 1} />,
        total: <MonoNumber value={items.length} />,
      }}
    />
  );
  const hasMinutes = items.some((i) => i.status !== "not_started");
  const minutes = hasMinutes ? (
    <MinutesList heading={committee.minutesHeading} items={items} />
  ) : null;
  // Only a live run has a floor card; without one, the Minutes take the full width.
  const floorCard =
    asking !== undefined && question !== null ? (
      <FloorCard
        stage={asking.key}
        memberName={asking.memberName}
        roleName={asking.roleName}
        eyebrow={labels.currentStepLabel}
        stepProgress={stepProgressFor(asking.key)}
        state="asking"
        statusLabel={asking.statusLabel}
      >
        <QuestionPanel
          key={question.id}
          questionHeading={labels.questionHeading}
          answerOptionsLabel={labels.answerOptionsLabel}
          answerTextLabel={labels.answerTextLabel}
          answerSubmit={labels.answerSubmit}
          answerEmpty={labels.answerEmpty}
          stageName={lookup(labels.stageNames, question.stage, "labels.stageNames")}
          question={question.question}
          options={question.options}
          interruptId={question.id}
          maxAnswerChars={maxAnswerChars}
          answerAction={answerAction}
          onAnswered={setAnsweredQuestionId}
        />
      </FloorCard>
    ) : working !== undefined ? (
      <FloorCard
        stage={working.key}
        memberName={working.memberName}
        roleName={working.roleName}
        eyebrow={labels.currentStepLabel}
        stepProgress={stepProgressFor(working.key)}
        state="working"
        statusLabel={
          view.preparingNextQuestion
            ? labels.preparingNextQuestion
            : working.statusLabel
        }
      />
    ) : null;

  function onCancelResult(result: CancelRunResult) {
    if (result.status === "not_found") {
      setCancelNotFound(true);
      return;
    }
    if (result.status === "cancelled") setCancelRequested(true);
    setCancelMessage(result.message);
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Link href="/dashboard" className={`${NAV_LINK_CLASS} self-start`}>
        {labels.backToDashboard}
      </Link>
      <h1 className="text-2xl font-semibold">{labels.heading}</h1>
      {requestText !== null ? (
        <p className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {requestText}
        </p>
      ) : null}
      {view.terminal !== null ? (
        <TerminalPanel
          panelRef={terminalRef}
          terminal={view.terminal}
          cancelledLabel={labels.runStatus.cancelled}
          cancelledBody={cancelledBody}
        />
      ) : (
        <div>
          <RunStateChip label={statusLabel} tone={statusTone} />
        </div>
      )}
      <div role="status" aria-live="polite" className="[overflow-wrap:anywhere]">
        {answeredQuestionId !== null ? labels.answerSent : null}
      </div>
      {view.stubCoverage === "all" ? (
        <StubNotice text={labels.stubNotice} />
      ) : view.stubCoverage === "some" ? (
        <StubNotice text={labels.partialStubNotice} />
      ) : null}
      <div aria-live="polite">
        {poller.pollError ? (
          <p className="text-sm text-muted-foreground">{labels.pollError}</p>
        ) : null}
      </div>
      <CommitteeBench
        heading={labels.stagesHeading}
        currentStage={view.currentStage}
        items={items}
        stepProgressTemplate={committee.stepProgressTemplate}
      />
      {floorCard !== null ? (
        <div
          data-slot="run-floor-layout"
          className="grid min-w-0 gap-6 min-[960px]:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]"
        >
          <div className="min-w-0">{floorCard}</div>
          {minutes}
        </div>
      ) : (
        minutes
      )}
      {view.brief !== null ? <BriefPanel brief={view.brief} /> : null}
      {cancellable ? (
        <CancelControl
          cancelButton={labels.cancelButton}
          cancelPrompt={labels.cancelPrompt}
          cancelYes={labels.cancelYes}
          cancelNo={labels.cancelNo}
          runId={runId}
          cancelAction={cancelAction}
          onResult={onCancelResult}
          onPendingChange={setCancelInFlight}
        />
      ) : null}
      {cancelMessage !== null && !isTerminalStatus(view.status) ? (
        <p role="status" className="[overflow-wrap:anywhere]">
          {cancelMessage}
        </p>
      ) : null}
    </div>
  );
}
