import { AuthForm } from "@/components/auth-form";
import { AuthShell } from "@/components/auth-shell";

// Reached from the email link via /auth/confirm, which signs the user in.
// The proxy redirects to /login when there is no session.
export default function ResetPasswordPage() {
  return (
    <AuthShell
      eyebrow="Password reset"
      title="Choose a new password"
      subtitle="You'll stay signed in after saving it."
    >
      <AuthForm mode="reset" />
    </AuthShell>
  );
}
