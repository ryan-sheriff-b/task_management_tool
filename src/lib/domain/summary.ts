// Plain-text standup summary (FR-STD-05). Pure: the caller supplies everything it needs.

/** Attendance recorded in Standup Mode. */
export type AttendanceState = "present" | "late" | "absent";

export const ATTENDANCE_STATES: readonly AttendanceState[] = ["present", "late", "absent"];

export const ATTENDANCE_LABEL: Record<AttendanceState, string> = {
  present: "Present",
  late: "Late",
  absent: "Absent",
};

export type SummaryMember = {
  name: string;
  /** "on_leave" = skipped because the person is on leave today (not counted in attendance). */
  attendance: AttendanceState | "on_leave";
  status: "on_track" | "at_risk" | "blocked" | "on_leave" | "no_update";
  todayItems: string[];
  blockers: { description: string; ageDays: number }[];
  spokeSecs: number;
};

export type SummaryInput = {
  teamName: string;
  date: string;
  leadName: string | null;
  timeboxMin: number;
  perPersonBudgetSecs: number;
  totalSecs: number;
  members: SummaryMember[];
  parkingLot: string[];
};

const STATUS_LABEL: Record<SummaryMember["status"], string> = {
  on_track: "On track",
  at_risk: "At risk",
  blocked: "Blocked",
  on_leave: "On leave",
  no_update: "No update",
};

export function formatDuration(totalSecs: number): string {
  const secs = Math.max(0, Math.round(totalSecs));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function standupSummary(input: SummaryInput): string {
  const expected = input.members.filter((m) => m.attendance !== "on_leave");
  const attended = expected.filter((m) => m.attendance === "present" || m.attendance === "late");
  const late = expected.filter((m) => m.attendance === "late");
  const absent = expected.filter((m) => m.attendance === "absent");
  const onLeave = input.members.filter((m) => m.attendance === "on_leave");
  const overruns = input.members.filter((m) => m.spokeSecs > input.perPersonBudgetSecs);
  const lines: string[] = [];

  lines.push(`Standup – ${input.teamName} – ${input.date}${input.leadName ? ` (lead: ${input.leadName})` : ""}`);
  lines.push(
    `Duration ${formatDuration(input.totalSecs)} of ${input.timeboxMin}:00` +
      (input.totalSecs > input.timeboxMin * 60 ? " – over time" : ""),
  );
  const notes = [
    late.length ? `late: ${late.map((m) => m.name).join(", ")}` : "",
    absent.length ? `absent: ${absent.map((m) => m.name).join(", ")}` : "",
    onLeave.length ? `on leave: ${onLeave.map((m) => m.name).join(", ")}` : "",
  ].filter(Boolean);
  lines.push(`Attendance: ${attended.length}/${expected.length}` + (notes.length ? ` (${notes.join("; ")})` : ""));
  lines.push("");

  for (const m of input.members) {
    const label =
      m.attendance === "on_leave"
        ? "On leave"
        : m.attendance === "absent"
          ? "Absent"
          : `${STATUS_LABEL[m.status]}${m.attendance === "late" ? " (late)" : ""}`;
    lines.push(`${m.name} – ${label}`);
    if (m.todayItems.length) lines.push(`  Today: ${m.todayItems.join("; ")}`);
    for (const b of m.blockers) {
      lines.push(`  Blocker (${b.ageDays} working day${b.ageDays === 1 ? "" : "s"}): ${b.description}`);
    }
  }

  const blockerCount = input.members.reduce((n, m) => n + m.blockers.length, 0);
  lines.push("");
  lines.push(`Open blockers: ${blockerCount}`);
  if (overruns.length) {
    lines.push(
      `Over time: ${overruns.map((m) => `${m.name} ${formatDuration(m.spokeSecs)}`).join(", ")}`,
    );
  }
  if (input.parkingLot.length) {
    lines.push("Parking lot:");
    for (const note of input.parkingLot) lines.push(`  - ${note}`);
  }
  return lines.join("\n");
}
