import { SignOutButton } from "@/components/organisms/SignOutButton";
import { signOut } from "@/app/actions/auth";

/** Page header with the sign-out control (Requirement 6.4). `label` is `auth.sign_out_button`. */
export function SignOutHeader({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-end">
      <SignOutButton label={label} action={signOut} />
    </div>
  );
}
