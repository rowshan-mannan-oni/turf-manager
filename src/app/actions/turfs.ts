"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { dbMessage, fail, field, firstIssue, ok } from "@/lib/action-helpers";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { localDateTimeToUtc } from "@/lib/time";
import type { ActionResult } from "@/lib/types";

export async function createTurf(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const viewer = await requireViewer();
  const parsed = z
    .object({
      groupId: z.uuid(),
      name: z.string().trim().min(2, "Turf name must be at least 2 characters.").max(100),
      location: z.string().trim().min(2, "Add the turf's address or area.").max(200),
      costPerHour: z
        .union([z.literal(""), z.coerce.number().min(0, "Cost can't be negative.").max(100000)])
        .transform((value) => (value === "" ? null : value)),
      notes: z.string().trim().max(500, "Notes must be 500 characters or fewer."),
    })
    .safeParse({
      groupId: field(formData, "groupId"),
      name: field(formData, "name"),
      location: field(formData, "location"),
      costPerHour: field(formData, "costPerHour"),
      notes: field(formData, "notes"),
    });
  if (!parsed.success) return fail(firstIssue(parsed.error, "Check the turf details."));

  const supabase = await createClient();
  const { error } = await supabase.from("turfs").insert({
    group_id: parsed.data.groupId,
    name: parsed.data.name,
    location: parsed.data.location,
    cost_per_hour: parsed.data.costPerHour,
    notes: parsed.data.notes || null,
    created_by: viewer.id,
  });
  if (error) return fail(dbMessage(error, "Could not add the turf."));

  refresh();
  return ok(`${parsed.data.name} added.`);
}

export async function bookTurf(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const viewer = await requireViewer();
  const parsed = z
    .object({
      groupId: z.uuid(),
      turfId: z.uuid("Choose a turf."),
      startsAt: z.string().min(1, "Choose a start time."),
      durationMinutes: z.coerce.number().int().min(15).max(24 * 60),
      notes: z.string().trim().max(200),
    })
    .safeParse({
      groupId: field(formData, "groupId"),
      turfId: field(formData, "turfId"),
      startsAt: field(formData, "startsAt"),
      durationMinutes: field(formData, "durationMinutes"),
      notes: field(formData, "notes"),
    });
  if (!parsed.success) return fail(firstIssue(parsed.error, "Check the booking details."));

  const startsAt = localDateTimeToUtc(parsed.data.startsAt, field(formData, "timeZone"));
  if (!startsAt) return fail("Enter a valid start time.");
  const endsAt = new Date(startsAt.getTime() + parsed.data.durationMinutes * 60_000);

  const supabase = await createClient();
  const { error } = await supabase.from("turf_bookings").insert({
    turf_id: parsed.data.turfId,
    group_id: parsed.data.groupId,
    booked_by: viewer.id,
    starts_at: startsAt.toISOString(),
    ends_at: endsAt.toISOString(),
    notes: parsed.data.notes || null,
  });
  if (error) return fail(dbMessage(error, "Could not save the booking."));

  refresh();
  return ok("Slot booked.");
}

export async function cancelBooking(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const bookingId = field(formData, "bookingId");
  if (!z.uuid().safeParse(bookingId).success) return fail("Invalid booking.");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("turf_bookings")
    .update({ status: "cancelled" })
    .eq("id", bookingId)
    .select("id");
  if (error || !data?.length) return fail("Only the person who booked or a group admin can cancel.");

  refresh();
  return ok("Booking cancelled.");
}

export async function deleteTurf(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const turfId = field(formData, "turfId");
  if (!z.uuid().safeParse(turfId).success) return fail("Invalid turf.");

  const supabase = await createClient();
  const { data, error } = await supabase.from("turfs").delete().eq("id", turfId).select("id");
  if (error || !data?.length) return fail("Only the person who added it or a group admin can remove it.");

  refresh();
  return ok("Turf removed.");
}
