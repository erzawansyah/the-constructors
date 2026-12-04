import Link from "next/link";
import { signUp } from "@/app/actions/auth";
import { CommitteeParade } from "@/components/molecules/CommitteeParade";
import { AuthForm } from "@/components/organisms/AuthForm";
import { CenteredCard } from "@/components/templates/CenteredCard";
import { PageShell } from "@/components/templates/PageShell";
import { signInHref } from "@/lib/auth/auth-links";
import { resolveReturnPath } from "@/lib/auth/return-path";
import { copy } from "@/lib/copy/copy";
import { RETURN_PATH_PARAM } from "@/lib/supabase/proxy";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Query parameter the Measure_Box uses to hand the chosen role to sign-up (Requirement 4.7). */
const ROLE_PARAM = "role";

export default async function SignUpPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const rawNext = params[RETURN_PATH_PARAM];
  const next = resolveReturnPath(typeof rawNext === "string" ? rawNext : undefined);
  const rawRole = params[ROLE_PARAM];
  const presetRole = rawRole === "scientist" || rawRole === "business" ? rawRole : undefined;
  return (
    <PageShell>
      <CenteredCard>
        <CommitteeParade size="md" className="mb-6 [--parade-ring:var(--card)]" />
        <AuthForm
          mode="sign-up"
          labels={{
            email: copy("auth.email_label"),
            password: copy("auth.password_label"),
            submit: copy("auth.sign_up_button"),
            roleLabels: {
              scientist: copy("measure.role_scientist"),
              business: copy("measure.role_business"),
            },
          }}
          action={signUp.bind(null, next)}
          presetRole={presetRole}
        />
        <p className="mt-4 text-sm">
          <Link href={signInHref(rawNext)} className="underline">
            {copy("auth.to_sign_in_link")}
          </Link>
        </p>
      </CenteredCard>
    </PageShell>
  );
}
