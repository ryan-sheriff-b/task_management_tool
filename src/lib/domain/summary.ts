// Plain-text standup summary (FR-STD-05). Pure: the caller supplies everything it needs.

export type SummaryMember = {
  name: string;
  present: boolean;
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
  const present = input.members.filter((m) => m.present);
  const absent = input.members.filter((m) => !m.present);
  const overruns = input.members.filter((m) => m.spokeSecs > input.perPersonBudgetSecs);
  const lines: string[] = [];

  lines.push(`Standup – ${input.teamName} – ${input.date}${input.leadName ? ` (lead: ${input.leadName})` : ""}`);
  lines.push(
    `Duration ${formatDuration(input.totalSecs)} of ${input.timeboxMin}:00` +
      (input.totalSecs > input.timeboxMin * 60 ? " – over time" : ""),
  );
  lines.push(
    `Attendance: ${present.length}/${input.members.length}` +
      (absent.length ? ` (absent: ${absent.map((m) => m.name).join(", ")})` : ""),
  );
  lines.push("");

  for (const m of input.members) {
    lines.push(`${m.name} – ${m.present ? STATUS_LABEL[m.status] : "Absent"}`);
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
