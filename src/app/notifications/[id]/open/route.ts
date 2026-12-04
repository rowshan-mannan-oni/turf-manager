import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { isUuid } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

/** Marks a notification as read, then follows its link. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) redirect("/notifications");

  const supabase = await createClient();
  const { data } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .select("link")
    .maybeSingle();

  const link = data?.link;
  redirect(link && link.startsWith("/") && !link.startsWith("//") ? link : "/notifications");
}
