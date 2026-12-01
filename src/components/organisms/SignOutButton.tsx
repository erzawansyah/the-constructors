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
}: {
  label: string;
  action: () => void | Promise<void>;
}) {
  return (
    <form
      action={async () => {
        clearPendingRequest(window.sessionStorage);
        await action();
      }}
    >
      <Button type="submit" variant="outline" size="sm">
        {label}
      </Button>
    </form>
  );
}
