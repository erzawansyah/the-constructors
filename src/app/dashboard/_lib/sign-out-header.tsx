import { Button } from "@/components/ui/button";
import { signOut } from "@/app/actions/auth";

/** Page header with the sign-out control (Requirement 6.4). `label` is `auth.sign_out_button`. */
export function SignOutHeader({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-end">
      <form action={signOut}>
        <Button type="submit" variant="outline" size="sm">
          {label}
        </Button>
      </form>
    </div>
  );
}
