import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";

import { getSupabaseConfig } from "./config";

async function createSupabaseServerClient() {
  const config = getSupabaseConfig();

  if (!config) {
    throw new Error(
      "Supabase is not configured. Add the values from .env.example to .env.local.",
    );
  }

  const cookieStore = await cookies();

  return createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot write cookies. The proxy refreshes the
          // session before rendering, so this is safe to ignore here.
        }
      },
    },
  });
}

/**
 * One Supabase client per request. React's cache() shares it between the
 * layout, page, and every component that renders during the same request.
 */
export const createClient = cache(createSupabaseServerClient);
