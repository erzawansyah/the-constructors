import { NavLink } from "@/components/atoms/NavLink";
import { PageShell } from "@/components/templates/PageShell";
import { withConfigErrorSurfaced } from "@/lib/config/surface-config-error";
import { copy } from "@/lib/copy/copy";

/** The app's not-found page: every unknown route, inside the site frame, with a link home. */
export default async function NotFound() {
  return withConfigErrorSurfaced(async () => (
    <PageShell>
      <section data-slot="not-found" className="flex min-w-0 flex-col items-start gap-6 py-10">
        <h1 className="font-heading text-2xl font-semibold break-words">{copy("site.not_found_heading")}</h1>
        <NavLink href="/">{copy("site.not_found_link")}</NavLink>
      </section>
    </PageShell>
  ));
}
