import "server-only";

import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { COMPANY_HOLIDAY_LOCATION, type IsoDate } from "@/lib/domain/dates";

// Company public holidays (FR-TEAM-04). Working days = Monday to Friday minus these, for capacity,
// stale flags, days in phase and blocker age alike. Everyone may read them (RLS); system admins
// maintain them on /admin.

export type Holiday = { date: IsoDate; name: string };

/** Every company holiday, oldest first (the list is small: about 10–15 a year). */
export const listHolidays = cache(async (): Promise<Holiday[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("holidays")
    .select("date, name")
    .eq("location", COMPANY_HOLIDAY_LOCATION)
    .order("date");
  if (error) {
    // Day counts fall back to Monday–Friday only; the page still loads.
    console.error("[data] holidays failed", { code: error.code });
    return [];
  }
  return (data ?? []).map((h) => ({ date: h.date, name: h.name }));
});

/** Holiday dates as a set, for the working-day maths in src/lib/domain. Cached per request. */
export const getHolidaySet = cache(async (): Promise<ReadonlySet<IsoDate>> => {
  return new Set((await listHolidays()).map((h) => h.date));
});
