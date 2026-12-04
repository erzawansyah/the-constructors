import { submitResponse } from "@/app/actions/submit";
import { RespondentFlow } from "@/components/organisms/RespondentFlow";
import { CenteredCard } from "@/components/templates/CenteredCard";
import { PageShell } from "@/components/templates/PageShell";
import { get } from "@/lib/config";
import { withConfigErrorSurfaced } from "@/lib/config/surface-config-error";
import { consentPolicyKey } from "@/lib/copy/consent";
import { copy } from "@/lib/copy/copy";
import { parseResolvedLink } from "@/lib/respondent/resolved-link";
import { createClient } from "@/lib/supabase/server";

type Params = Promise<{ token: string }>;

/**
 * Respondent_Flow at `/s/[token]` (Requirements 7, 8). Anonymous: the
 * Session_Client runs as `anon`. The result is built by the submit action
 * (`src/lib/respondent/submit-flow.tsx`) and shown by the runner.
 */
export default async function RespondentPage({ params }: { params: Params }) {
  const { token } = await params;
  return withConfigErrorSurfaced(async () => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("resolve_share_link", { p_token: token });
    if (error !== null) {
      throw new Error(error.message);
    }
    const link = parseResolvedLink(data);
    if (link === null) {
      return (
        <PageShell>
          <CenteredCard>
            <p role="alert">{copy("respondent.unavailable")}</p>
          </CenteredCard>
        </PageShell>
      );
    }
    const policy = copy(consentPolicyKey(link.dataPolicy));
    return (
      <PageShell>
        <div className="mx-auto flex w-full min-w-0 max-w-xl flex-col gap-3">
          <p
            data-slot="scale-name"
            className="px-2 font-display text-lg leading-snug font-[750] break-words text-foreground [font-variation-settings:'SOFT'_60,'WONK'_1]"
          >
            {link.scaleName}
          </p>
          <CenteredCard>
            <RespondentFlow
              consent={{
                title: copy("informed_consent.title"),
                intro: copy("respondent.intro_template", {
                  scale_name: link.scaleName,
                  item_count: link.items.length,
                }),
                body: copy("informed_consent.body", { data_policy: policy }),
                agreeLabel: copy("informed_consent.agree_button"),
                declineLabel: copy("informed_consent.decline_button"),
                declineClosing: copy("consent.decline_closing"),
                catalogLink: { href: "/", label: copy("respondent.decline_catalog_link") },
              }}
              runner={{
                items: link.items,
                responseFormat: { options: link.options },
                progressTemplate: get("copy", "respondent.progress_template"),
                backLabel: copy("respondent.back_button"),
                nextLabel: copy("respondent.next_button"),
                submitLabel: copy("respondent.submit_button"),
                unavailableText: copy("respondent.unavailable"),
                errorText: copy("respondent.submit_error"),
                submitAction: submitResponse.bind(null, token),
              }}
            />
          </CenteredCard>
        </div>
      </PageShell>
    );
  });
}
