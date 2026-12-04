"use client";

import { Button } from "@/components/ui/button";
import { clearPendingRequest } from "@/lib/pending-request/pending-request";

/**
 * Sign-out control. Clears the Pending_Request entry of this tab, then runs the
 * server action. `label` is `auth.sign_out_button`, passed by the server header.
 */
export function SignOutButton({
  label,
  action,
  className,
}: {
  label: string;
  action: () => void | Promise<void>;
  /** Extra classes on the button (size in the page header). */
  className?: string;
}) {
  return (
    <form
      action={async () => {
        clearPendingRequest(window.sessionStorage);
        await action();
      }}
    >
      <Button type="submit" variant="outline" size="sm" className={className}>
        {label}
      </Button>
    </form>
  );
}
