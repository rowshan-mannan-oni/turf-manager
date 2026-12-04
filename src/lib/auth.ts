import { redirect } from "next/navigation";
import { cache } from "react";

import { getSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

export type Viewer = {
  id: string;
  email: string | null;
  displayName: string;
};

/**
 * The signed-in user, verified from the session JWT.
 *
 * getClaims() verifies the token signature locally with the project's cached
 * public signing keys, so it does not make a network round-trip to Supabase
 * Auth on every request (getUser() did). Cached per request.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  if (!getSupabaseConfig()) {
    return null;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;

  if (error || !claims?.sub) {
    return null;
  }

  const email = typeof claims.email === "string" ? claims.email : null;
  const metadataName = claims.user_metadata?.display_name;

  return {
    id: claims.sub,
    email,
    displayName:
      typeof metadataName === "string" && metadataName.trim()
        ? metadataName
        : (email?.split("@")[0] ?? "Player"),
  };
});

/** For pages, layouts, and Server Actions that require a signed-in user. */
export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer();

  if (!viewer) {
    redirect("/login");
  }

  return viewer;
}
