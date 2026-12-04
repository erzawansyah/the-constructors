import { NavLink } from "@/components/atoms/NavLink";
import { CommitteeParade } from "@/components/molecules/CommitteeParade";
import { PageShell } from "@/components/templates/PageShell";
import { withConfigErrorSurfaced } from "@/lib/config/surface-config-error";
import { copy } from "@/lib/copy/copy";

/** The app's not-found page: every unknown route, inside the site frame, with a link home. */
export default async function NotFound() {
  return withConfigErrorSurfaced(async () => (
    <PageShell>
      <section
        data-slot="not-found"
        className="flex min-w-0 flex-col items-center gap-7 py-12 text-center min-[760px]:py-20"
      >
        <CommitteeParade tone="idle" />
        <h1 className="display max-w-[18ch] text-[clamp(2rem,5vw,3.25rem)] break-words text-balance">
          {copy("site.not_found_heading")}
        </h1>
        <NavLink href="/">{copy("site.not_found_link")}</NavLink>
      </section>
    </PageShell>
  ));
}
