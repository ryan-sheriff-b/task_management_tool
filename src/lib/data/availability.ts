import "server-only";
import { createClient } from "@/lib/supabase/server";
import { DataError } from "@/lib/data/projects";
import {
  parseAvailabilityInput,
  periodAvailability,
  todayAvailability,
  type Availability,
  type AvailabilityInput,
} from "@/lib/domain/availability";
import type { IsoDate } from "@/lib/domain/dates";
import { workWeekOf } from "@/lib/domain/working-days";

// Availability for people the caller may view (FR-AVL-01/02/03). The RPC returns masked
// aggregates for projects the caller is not in (section 4.4); the maths is in lib/domain.

export type PersonAvailability = {
  userId: string;
  today: IsoDate;
  input: AvailabilityInput;
  week: Availability;
  day: Availability;
};

/**
 * Week and today availability per person. `today` defaults to each person's own today.
 * `week` (Monday–Friday) defaults to the week containing `viewerToday`; the Team Board passes
 * another week for its week selector.
 */
export async function getAvailability(
  userIds: string[],
  viewerToday: IsoDate,
  week: { from: IsoDate; to: IsoDate } = workWeekOf(viewerToday),
): Promise<Map<string, PersonAvailability>> {
  const result = new Map<string, PersonAvailability>();
  if (userIds.length === 0) return result;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("availability_inputs", {
    p_user_ids: userIds,
    p_from: week.from,
    p_to: week.to,
  });
  if (error) {
    console.error("[data] availability failed", { code: error.code });
    throw new DataError("Could not load availability.");
  }

  for (const row of data ?? []) {
    const raw = row.data as Record<string, unknown> | null;
    const today = typeof raw?.today === "string" ? raw.today : viewerToday;
    const input = parseAvailabilityInput(raw);
    result.set(row.user_id, {
      userId: row.user_id,
      today,
      input,
      week: periodAvailability(input, week, today),
      day: todayAvailability(input, today),
    });
  }
  return result;
}
