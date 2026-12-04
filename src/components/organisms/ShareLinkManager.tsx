"use client";

import { useActionState } from "react";
import { FieldError } from "@/components/atoms/FieldError";
import { PILL_PRIMARY_CLASS } from "@/components/atoms/pill-classes";
import { SubmitButton } from "@/components/atoms/SubmitButton";
import { ShareLinkRow, type ShareLinkRowLabels } from "@/components/molecules/ShareLinkRow";

export type ShareCreateState = { status: "idle" | "ok" | "error" };

export type ShareLinkItem = {
  /** Full `/s/{token}` URL built by the page. */
  url: string;
  active: boolean;
  useCount: number;
  expiresAt: string | null;
  maxUses: number | null;
};

export type ShareLinkManagerProps = {
  scaleId: string;
  published: boolean;
  links: ShareLinkItem[];
  /** Bound server action; inserts a `share` link with only scale_id and purpose. */
  createAction: (previous: ShareCreateState, formData: FormData) => Promise<ShareCreateState>;
  /** `share.needs_published`. */
  needsPublishedText: string;
  /** `share.create_button`. */
  createLabel: string;
  /** `share.create_error`. */
  errorText: string;
  /** `share.label_*`. */
  rowLabels: ShareLinkRowLabels;
};

const INITIAL_STATE: ShareCreateState = { status: "idle" };

/** Share-link list and create control (Requirements 11.1–11.7). */
export function ShareLinkManager({
  scaleId,
  published,
  links,
  createAction,
  needsPublishedText,
  createLabel,
  errorText,
  rowLabels,
}: ShareLinkManagerProps) {
  const [state, formAction, pending] = useActionState(createAction, INITIAL_STATE);
  return (
    <section data-slot="share-link-manager" className="flex min-w-0 flex-col gap-4">
      {published ? (
        <form action={formAction} className="flex flex-col items-start gap-2">
          <input type="hidden" name="scale_id" value={scaleId} />
          <SubmitButton label={createLabel} pending={pending} className={PILL_PRIMARY_CLASS} />
          <FieldError message={state.status === "error" ? errorText : undefined} />
        </form>
      ) : (
        <p className="m-0 rounded-[18px] bg-muted px-[18px] py-3.5 text-sm text-muted-foreground">{needsPublishedText}</p>
      )}
      <ul className="flex flex-col gap-3">
        {links.map((link, index) => (
          <li key={`${index}:${link.url}`} className="min-w-0">
            <ShareLinkRow {...link} labels={rowLabels} />
          </li>
        ))}
      </ul>
    </section>
  );
}
