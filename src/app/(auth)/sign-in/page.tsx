import Link from "next/link";
import { signIn } from "@/app/actions/auth";
import { CommitteeParade } from "@/components/molecules/CommitteeParade";
import { AuthForm } from "@/components/organisms/AuthForm";
import { CenteredCard } from "@/components/templates/CenteredCard";
import { PageShell } from "@/components/templates/PageShell";
import { signUpHref } from "@/lib/auth/auth-links";
import { resolveReturnPath } from "@/lib/auth/return-path";
import { copy } from "@/lib/copy/copy";
import { RETURN_PATH_PARAM } from "@/lib/supabase/proxy";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function SignInPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const rawNext = params[RETURN_PATH_PARAM];
  const next = resolveReturnPath(typeof rawNext === "string" ? rawNext : undefined);
  return (
    <PageShell>
      <CenteredCard>
        <CommitteeParade size="md" className="mb-6 [--parade-ring:var(--card)]" />
        <AuthForm
          mode="sign-in"
          labels={{
            email: copy("auth.email_label"),
            password: copy("auth.password_label"),
            submit: copy("auth.sign_in_button"),
          }}
          action={signIn.bind(null, next)}
        />
        <p className="mt-4 text-sm">
          <Link href={signUpHref(rawNext, params.role)} className="underline">
            {copy("auth.to_sign_up_link")}
          </Link>
        </p>
      </CenteredCard>
    </PageShell>
  );
}
