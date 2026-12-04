import type { NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    "/",
    "/dashboard/:path*",
    "/groups/:path*",
    "/join/:path*",
    "/tournaments/:path*",
    "/profile/:path*",
    "/notifications/:path*",
    "/reset-password",
    "/login",
    "/signup",
    "/forgot-password",
  ],
};
