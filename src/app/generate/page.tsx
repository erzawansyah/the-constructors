import { redirect } from "next/navigation";

/** Retired Pipeline_Pending_Page: `/generate` now redirects to the landing page. */
export default function GenerateRedirect() {
  redirect("/");
}
