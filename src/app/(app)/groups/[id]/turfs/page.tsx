import { Suspense } from "react";

import { bookTurf, cancelBooking, createTurf, deleteTurf } from "@/app/actions/turfs";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { LocalTime, TimeZoneField } from "@/components/local-time";
import { SectionSkeleton } from "@/components/skeletons";
import { DataLoadError, getGroupContext } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import type { Turf, TurfBooking } from "@/lib/types";

type Params = Promise<{ id: string }>;
type BookingRow = TurfBooking & { turfs: { name: string } | null; matches: { title: string } | null };

const money = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });

async function TurfsContent({ params }: { params: Params }) {
  const { id } = await params;
  const supabase = await createClient();
  const now = new Date().toISOString();

  const [context, turfsResult, bookingsResult] = await Promise.all([
    getGroupContext(id),
    supabase
      .from("turfs")
      .select("id,group_id,name,location,notes,cost_per_hour,created_by")
      .eq("group_id", id)
      .order("name"),
    supabase
      .from("turf_bookings")
      .select("id,turf_id,match_id,booked_by,starts_at,ends_at,status,notes,turfs(name),matches(title)")
      .eq("group_id", id)
      .eq("status", "reserved")
      .gte("ends_at", now)
      .order("starts_at")
      .limit(50),
  ]);

  if (turfsResult.error || bookingsResult.error) {
    throw new DataLoadError(turfsResult.error?.message ?? bookingsResult.error?.message);
  }

  const { viewer, isAdmin, memberName } = context;
  const turfs = turfsResult.data as Turf[];
  const bookings = bookingsResult.data as unknown as BookingRow[];

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Turfs</h2>
        <details className="panel p-5" open={turfs.length === 0}>
          <summary className="cursor-pointer text-sm font-medium text-emerald-300">+ Add a turf you play at</summary>
          <ActionForm action={createTurf} className="mt-4 grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="groupId" value={id} />
            <label className="text-sm text-slate-300">
              Name
              <input className="form-input mt-1" name="name" required minLength={2} maxLength={100} placeholder="Greenfield Arena" />
            </label>
            <label className="text-sm text-slate-300">
              Cost per hour <span className="text-slate-500">(optional)</span>
              <input className="form-input mt-1" name="costPerHour" type="number" min={0} step="0.01" placeholder="60" />
            </label>
            <label className="text-sm text-slate-300 sm:col-span-2">
              Address / area
              <input className="form-input mt-1" name="location" required minLength={2} maxLength={200} placeholder="12 North Road" />
            </label>
            <label className="text-sm text-slate-300 sm:col-span-2">
              Notes <span className="text-slate-500">(optional)</span>
              <input className="form-input mt-1" name="notes" maxLength={500} placeholder="Pitch 2 is floodlit; book via WhatsApp" />
            </label>
            <div className="sm:col-span-2">
              <SubmitButton pendingText="Adding…">Add turf</SubmitButton>
            </div>
          </ActionForm>
        </details>

        {turfs.length === 0 ? (
          <p className="text-sm text-slate-400">No turfs yet.</p>
        ) : (
          turfs.map((turf) => (
            <article key={turf.id} className="panel p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{turf.name}</h3>
                  <p className="text-sm text-slate-400">{turf.location}</p>
                </div>
                {turf.cost_per_hour !== null ? (
                  <span className="shrink-0 rounded-full bg-white/[0.06] px-3 py-1 text-xs text-slate-300">
                    {money.format(turf.cost_per_hour)}/hr
                  </span>
                ) : null}
              </div>
              {turf.notes ? <p className="mt-2 text-sm text-slate-300">{turf.notes}</p> : null}
              {turf.created_by === viewer.id || isAdmin ? (
                <ActionForm action={deleteTurf} confirmMessage={`Remove ${turf.name}? Its bookings are removed too.`} className="mt-3">
                  <input type="hidden" name="turfId" value={turf.id} />
                  <SubmitButton className="btn-ghost text-red-300" pendingText="…">
                    Remove
                  </SubmitButton>
                </ActionForm>
              ) : null}
            </article>
          ))
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Bookings</h2>
        {turfs.length > 0 ? (
          <div className="panel p-5">
            <h3 className="font-semibold">Book a slot</h3>
            <p className="mt-1 text-sm text-slate-400">
              Records your reservation so the group can see what&apos;s taken. Pay the turf directly.
            </p>
            <ActionForm action={bookTurf} className="mt-4 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="groupId" value={id} />
              <TimeZoneField />
              <label className="text-sm text-slate-300 sm:col-span-2">
                Turf
                <select className="form-input mt-1" name="turfId" required defaultValue={turfs[0]?.id}>
                  {turfs.map((turf) => (
                    <option key={turf.id} value={turf.id}>
                      {turf.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-slate-300">
                Starts
                <input className="form-input mt-1" type="datetime-local" name="startsAt" required />
              </label>
              <label className="text-sm text-slate-300">
                Duration
                <select className="form-input mt-1" name="durationMinutes" defaultValue="60">
                  <option value="60">1 hour</option>
                  <option value="90">90 minutes</option>
                  <option value="120">2 hours</option>
                  <option value="180">3 hours</option>
                </select>
              </label>
              <label className="text-sm text-slate-300 sm:col-span-2">
                Note <span className="text-slate-500">(optional)</span>
                <input className="form-input mt-1" name="notes" maxLength={200} placeholder="Paid deposit" />
              </label>
              <div className="sm:col-span-2">
                <SubmitButton pendingText="Booking…">Book slot</SubmitButton>
              </div>
            </ActionForm>
          </div>
        ) : null}

        {bookings.length === 0 ? (
          <p className="text-sm text-slate-400">No upcoming bookings.</p>
        ) : (
          <ul className="space-y-3">
            {bookings.map((booking) => (
              <li key={booking.id} className="panel flex items-start justify-between gap-3 p-4">
                <div className="min-w-0 text-sm">
                  <p className="font-medium">{booking.turfs?.name ?? "Turf"}</p>
                  <p className="text-slate-300">
                    <LocalTime iso={booking.starts_at} /> – <LocalTime iso={booking.ends_at} style="time" />
                  </p>
                  <p className="text-xs text-slate-500">
                    {booking.matches?.title ? `${booking.matches.title} · ` : ""}
                    Booked by {memberName(booking.booked_by)}
                    {booking.notes ? ` · ${booking.notes}` : ""}
                  </p>
                </div>
                {!booking.match_id && (booking.booked_by === viewer.id || isAdmin) ? (
                  <ActionForm action={cancelBooking} confirmMessage="Cancel this booking?">
                    <input type="hidden" name="bookingId" value={booking.id} />
                    <SubmitButton className="btn-ghost text-red-300" pendingText="…">
                      Cancel
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function TurfsPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<SectionSkeleton />}>
      <TurfsContent params={params} />
    </Suspense>
  );
}
