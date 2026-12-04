"use client";

import { useState } from "react";
import { SubmitButton } from "@/components/atoms/SubmitButton";
import { LikertScale } from "@/components/molecules/LikertScale";
import { RoleToggle, type CreatorRole } from "@/components/molecules/RoleToggle";
import { AuthForm, type AuthFormState } from "@/components/organisms/AuthForm";
import { CancelControl } from "@/components/organisms/CancelControl";
import { QuestionPanel } from "@/components/organisms/QuestionPanel";
import { ConsentScreen } from "@/components/organisms/ConsentScreen";
import { ItemRunner, type SubmitOutcome } from "@/components/organisms/ItemRunner";
import { MeasureBox } from "@/components/organisms/MeasureBox";
import { RespondentFlow } from "@/components/organisms/RespondentFlow";
import { RenameScaleForm } from "@/components/molecules/RenameScaleForm";
import { PublishForm } from "@/components/organisms/PublishForm";
import { ReviewItems } from "@/components/organisms/ReviewItems";
import type { ReviewActionState, ReviewErrorCode } from "@/lib/review/state";
import {
  ShareLinkManager,
  type ShareCreateState,
} from "@/components/organisms/ShareLinkManager";
import {
  authLabels,
  cancelControl,
  consent,
  questionPanel,
  likertOptions,
  measureBox,
  reviewSample,
  roleLabels,
  runner,
  shareLinkItems,
  shareLinkRowLabels,
} from "./samples";

async function sampleReviewAction(): Promise<ReviewActionState> {
  return { status: "error", code: "save_error" };
}

/** Every review error code shows the same TEST ONLY text in the gallery. */
const reviewErrorTexts = new Proxy({} as Record<ReviewErrorCode, string>, {
  get: () => "TEST ONLY review error",
});

async function sampleAuthAction(): Promise<AuthFormState> {
  return { error: "TEST ONLY auth error" };
}

async function sampleShareAction(): Promise<ShareCreateState> {
  return { status: "error" };
}

async function sampleSubmitAction(): Promise<SubmitOutcome> {
  return { status: "ok", result: <p>TEST ONLY result page</p> };
}

const runnerProps = {
  ...runner,
  items: [...runner.items],
  responseFormat: { options: likertOptions.map((option) => ({ ...option })) },
  submitAction: sampleSubmitAction,
};

/** Gallery entries that need state or function props, so they live in a client module. */
export function GalleryInteractive() {
  const [role, setRole] = useState<CreatorRole | null>(null);
  const [selected, setSelected] = useState<number | null>(null);

  return (
    <>
      <GalleryBlock title="SubmitButton (atom)">
        <div className="flex flex-wrap gap-2">
          <SubmitButton label="TEST ONLY submit" pending={false} />
          <SubmitButton label="TEST ONLY submitting" pending />
        </div>
      </GalleryBlock>
      <GalleryBlock title="RoleToggle (molecule)">
        <RoleToggle value={role} onChange={setRole} labels={roleLabels} name="role" />
      </GalleryBlock>
      <GalleryBlock title="LikertScale (molecule)">
        <LikertScale options={likertOptions} selected={selected} onSelect={setSelected} />
      </GalleryBlock>
      <GalleryBlock title="MeasureBox (organism)">
        <MeasureBox
          {...measureBox}
          roleLabels={roleLabels}
          generate={async () => ({
            status: "refused" as const,
            message: "TEST ONLY refusal",
          })}
        />
      </GalleryBlock>
      <GalleryBlock title="QuestionPanel with options (organism)">
        <QuestionPanel
          {...questionPanel}
          options={["TEST ONLY option A", "TEST ONLY option B"]}
          maxAnswerChars={2000 /* TEST ONLY */}
          interruptId="TEST-ONLY-interrupt-1"
          answerAction={async () => ({ status: "answered" })}
          onAnswered={() => { }}
        />
      </GalleryBlock>
      <GalleryBlock title="QuestionPanel free text (organism)">
        <QuestionPanel
          {...questionPanel}
          options={null}
          maxAnswerChars={2000 /* TEST ONLY */}
          interruptId="TEST-ONLY-interrupt-2"
          answerAction={async () => ({ status: "answered" })}
          onAnswered={() => { }}
        />
      </GalleryBlock>
      <GalleryBlock title="CancelControl (organism)">
        <CancelControl
          {...cancelControl}
          cancelAction={async () => ({ status: "not_found" })}
          onResult={() => { }}
        />
      </GalleryBlock>
      <GalleryBlock title="AuthForm sign-in (organism)">
        <AuthForm mode="sign-in" labels={authLabels} action={sampleAuthAction} />
      </GalleryBlock>
      <GalleryBlock title="AuthForm sign-up (organism)">
        <AuthForm mode="sign-up" labels={authLabels} action={sampleAuthAction} presetRole="scientist" />
      </GalleryBlock>
      <GalleryBlock title="ConsentScreen (organism)">
        <ConsentScreen {...consent} onAgree={() => { }} />
      </GalleryBlock>
      <GalleryBlock title="ItemRunner (organism)">
        <ItemRunner {...runnerProps} />
      </GalleryBlock>
      <GalleryBlock title="RespondentFlow (organism)">
        <RespondentFlow consent={consent} runner={runnerProps} />
      </GalleryBlock>
      <GalleryBlock title="ShareLinkManager published (organism)">
        <ShareLinkManager
          scaleId="TEST ONLY scale 2"
          published
          links={shareLinkItems}
          createAction={sampleShareAction}
          needsPublishedText="TEST ONLY needs published"
          createLabel="TEST ONLY create link"
          errorText="TEST ONLY create error"
          rowLabels={shareLinkRowLabels}
        />
      </GalleryBlock>
      {[false, true].map((isDark) => (
        <GalleryBlock key={String(isDark)} title={`Review items, rename and publish (${isDark ? "dark" : "light"})`}>
          <div
            data-slot={`review-samples-${isDark ? "dark" : "light"}`}
            className={(isDark ? "dark " : "") + "flex min-w-0 flex-col gap-6 rounded-lg bg-background p-3 text-foreground"}
          >
            <RenameScaleForm
              scaleId={reviewSample.scaleId}
              updatedAt={reviewSample.updatedAt}
              name={reviewSample.name}
              maxNameChars={80}
              fieldLabel={reviewSample.renameLabel}
              saveLabel={reviewSample.labels.save}
              errorTexts={reviewErrorTexts}
              action={sampleReviewAction}
            />
            <ReviewItems
              scaleId={reviewSample.scaleId}
              updatedAt={reviewSample.updatedAt}
              items={reviewSample.items}
              dimensions={reviewSample.dimensions}
              minimum={2}
              warningTemplate={reviewSample.warningTemplate}
              editedItemIds={[reviewSample.items[1].id]}
              addedItemIds={[]}
              maxItemChars={160}
              labels={reviewSample.labels}
              errorTexts={reviewErrorTexts}
              editAction={sampleReviewAction}
              deleteAction={sampleReviewAction}
            />
            <section className="flex min-w-0 flex-col gap-4 rounded-[28px] bg-[color-mix(in_oklch,var(--accent-mark)_10%,var(--card))] p-5">
              <h3 className="m-0 font-heading text-[26px] font-bold">{reviewSample.publish.heading}</h3>
              <PublishForm
                scaleId={reviewSample.scaleId}
                updatedAt={reviewSample.updatedAt}
                role="business"
                policySentence={reviewSample.publish.policySentence}
                confirmLabel={reviewSample.publish.confirmLabel}
                publishLabel={reviewSample.publish.publishLabel}
                hideResults={reviewSample.publish.hideResults}
                errorTexts={reviewErrorTexts}
                action={sampleReviewAction}
              />
            </section>
          </div>
        </GalleryBlock>
      ))}
      <GalleryBlock title="ShareLinkManager draft (organism)">
        <ShareLinkManager
          scaleId="TEST ONLY scale 1"
          published={false}
          links={[]}
          createAction={sampleShareAction}
          needsPublishedText="TEST ONLY needs published"
          createLabel="TEST ONLY create link"
          errorText="TEST ONLY create error"
          rowLabels={shareLinkRowLabels}
        />
      </GalleryBlock>
    </>
  );
}

function GalleryBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-lg border p-4">
      <h2 className="font-mono text-xs text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}
