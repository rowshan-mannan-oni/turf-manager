import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

/**
 * Handles every email link Supabase sends (sign-up confirmation, password
 * reset). Supports both link styles:
 *  - `?code=` from Supabase's default email templates (PKCE flow)
 *  - `?token_hash=&type=` from customised templates
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const requestedNext = searchParams.get("next") ?? "/dashboard";
  const next =
    requestedNext.startsWith("/") && !requestedNext.startsWith("//") ? requestedNext : "/dashboard";

  const supabase = await createClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) redirect(next);

    // The email is already confirmed by Supabase at this point; the code just
    // could not be exchanged (e.g. the link was opened in another browser).
    redirect(
      `/login?message=${encodeURIComponent("Your email link worked. Please sign in to continue.")}&next=${encodeURIComponent(next)}`,
    );
  }

  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) redirect(next);
  }

  redirect(`/login?error=${encodeURIComponent("The link is invalid or expired.")}`);
}
