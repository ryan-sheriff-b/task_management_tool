import { Meter } from "@/components/dash/meter";
import { toneClass, type Tone } from "@/components/dash/pill";
import { toneForBand, formatHours } from "@/components/dash/availability-bar";
import { NonProjectTime } from "@/components/my-day/non-project-time";
import { MyLeave } from "@/components/my-day/my-leave";
import type { LeaveRow } from "@/lib/data/projects";
import type { NonProjectEntry } from "@/lib/data/items";
import { BAND_LABEL, roundPct, type Availability, type AvailabilityInput, type Band } from "@/lib/domain/availability";
import type { IsoDate } from "@/lib/domain/dates";
import { weekdayOf, workingDaysIn } from "@/lib/domain/working-days";
import { cn } from "@/lib/utils";

// "My availability · this week" (FR-AVL-01/02): free hours, planned task hours vs capacity, the
// band, the planned limit (default 80%), and planned hours per project (masked projects show only
// their client code, NFR-08). Band colour is always paired with its text label.

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function BandText({ band, pct, className }: { band: Band; pct: number; className?: string }) {
  const tone: Tone = toneForBand(band);
  return (
    <span className={cn(toneClass(tone), "font-semibold text-(--tone)", className)}>
      {Number.isFinite(pct) ? `${roundPct(pct)}%` : "No capacity ·"} {BAND_LABEL[band]}
    </span>
  );
}

/** "4 working days · 1 day leave (Wed)" for the week. */
function weekSummary(input: AvailabilityInput, week: { from: IsoDate; to: IsoDate }): string {
  const days = workingDaysIn(week.from, week.to, new Set(input.holidays));
  const leave = input.leave.filter((l) => days.includes(l.date) && l.portion > 0);
  const leaveDays = leave.reduce((sum, l) => sum + (l.portion >= 1 ? 1 : 0.5), 0);
  const working = days.length - leaveDays;
  const parts = [`${formatHours(working)} working day${working === 1 ? "" : "s"}`];
  if (leaveDays > 0) {
    const when = leave.map((l) => `${WEEKDAY_SHORT[weekdayOf(l.date)]}${l.portion < 1 ? " ½" : ""}`).join(", ");
    parts.push(`${formatHours(leaveDays)} day${leaveDays === 1 ? "" : "s"} leave (${when})`);
  }
  return parts.join(" · ");
}

/** Hours of non-project time that fall in this week (dated entries + weekly ones once each). */
function nonProjectHours(entries: NonProjectEntry[], week: { from: IsoDate; to: IsoDate }): number {
  return entries.reduce(
    (sum, e) => sum + (e.weekday !== null || (e.date !== null && e.date >= week.from && e.date <= week.to) ? e.hours : 0),
    0,
  );
}

export function WeekAvailability({
  availability,
  input,
  week,
  today,
  projectLabels,
  nonProject,
  leave,
  capPct,
}: {
  availability: Availability;
  input: AvailabilityInput;
  week: { from: IsoDate; to: IsoDate };
  today: IsoDate;
  /** projectId → "PAY · C-014" for projects the viewer can see. */
  projectLabels: Map<string, string>;
  nonProject: NonProjectEntry[];
  /** Your leave from today on (logged here; no reason is recorded). */
  leave: LeaveRow[];
  /** Planned-load limit in percent (default 80). */
  capPct: number;
}) {
  const { capacity, load, free, utilisationPct, band } = availability;
  const tone = toneForBand(band);
  const npHours = nonProjectHours(nonProject, week);

  const aboveLimit = utilisationPct > capPct;
  void today;

  return (
    <div className="flex flex-col gap-5">
      <p className="-mt-2 text-xs text-ink-3">{weekSummary(input, week)}</p>

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span
          className={cn(
            "num text-4xl leading-none font-semibold tracking-[-0.02em]",
            free < 0 ? cn(toneClass("critical"), "text-(--tone)") : "text-ink",
          )}
        >
          {free >= 0 ? `${formatHours(free)} h free` : `${formatHours(-free)} h over`}
        </span>
        <span className="text-sm text-ink-2">
          <span className="num">
            Planned {formatHours(load)} of {formatHours(capacity)} h
          </span>{" "}
          · <BandText band={band} pct={utilisationPct} /> · <span className="num">limit {roundPct(capPct)}%</span>
        </span>
      </div>

      {/* Full bar = the week's capacity (45 h standard = 100%); the tick is the planned limit. */}
      <div className="flex flex-col gap-1.5">
        <Meter
          value={Number.isFinite(utilisationPct) ? utilisationPct : 150}
          max={100}
          tone={tone}
          markers={[capPct]}
          label={`Utilisation ${Number.isFinite(utilisationPct) ? roundPct(utilisationPct) : "over"} percent, ${BAND_LABEL[band]}`}
          className="h-2.5"
        />
        <div aria-hidden="true" className="num relative h-4 text-[11px] text-ink-3">
          <span className="absolute left-0">0 h</span>
          <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${Math.min(Math.max(capPct, 0), 100)}%` }}>
            Limit {roundPct(capPct)}% · {formatHours((capacity * capPct) / 100)} h
          </span>
          <span className="absolute right-0">{formatHours(capacity)} h</span>
        </div>
      </div>

      {aboveLimit ? (
        <p role="note" className="rounded-[10px] border border-critical/40 bg-critical/5 px-3 py-2 text-[13px] text-ink">
          Above the {roundPct(capPct)}% planned limit. New work or extra hours for this week will be refused until planned
          hours drop to {formatHours((capacity * capPct) / 100)} h or less, so {roundPct(100 - capPct)}% stays free for ad hoc work.
        </p>
      ) : null}

      {availability.byProject.length > 0 ? (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-border text-left text-xs text-ink-3">
              <th scope="col" className="py-2 pr-3 font-medium">Project</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">Planned</th>
              <th scope="col" className="py-2 text-right font-medium">Share of week</th>
            </tr>
          </thead>
          <tbody>
            {availability.byProject.map((p) => (
              <tr key={p.key} className="border-b border-border last:border-b-0">
                <td className="py-2.5 pr-3 text-ink">
                  {p.projectId ? (projectLabels.get(p.projectId) ?? p.label) : p.label}
                </td>
                <td className="num py-2.5 pr-3 text-right text-ink">{formatHours(p.load)} h</td>
                <td className="num py-2.5 text-right text-ink">
                  {Number.isFinite(p.sharePct) ? `${roundPct(p.sharePct)}%` : "No capacity"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      {availability.estimateMissingCount > 0 ? (
        <p className="text-xs text-ink-3">
          {availability.estimateMissingCount} item{availability.estimateMissingCount === 1 ? "" : "s"} without an estimate
          counted at the project default.
        </p>
      ) : null}

      <details className="group border-t border-border pt-4">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
          <span className="text-[13px] text-ink-2">
            Non-project time this week: <span className="num font-medium text-ink">{formatHours(npHours)} h</span>
          </span>
          <span className="inline-flex h-9 items-center rounded-[9px] border border-border bg-background px-3.5 text-[13px] font-medium text-ink transition-colors group-open:bg-control hover:bg-control">
            <span className="group-open:hidden">+ Log non-project time</span>
            <span className="hidden group-open:inline">Close</span>
          </span>
        </summary>
        <div className="mt-4">
          <NonProjectTime entries={nonProject} />
        </div>
      </details>

      <details className="group/leave border-t border-border pt-4">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
          <span className="text-[13px] text-ink-2">
            Upcoming leave:{" "}
            <span className="num font-medium text-ink">
              {leave.length === 0 ? "none" : `${leave.reduce((d, l) => d + l.portion, 0)} day${leave.reduce((d, l) => d + l.portion, 0) === 1 ? "" : "s"}`}
            </span>
          </span>
          <span className="inline-flex h-9 items-center rounded-[9px] border border-border bg-background px-3.5 text-[13px] font-medium text-ink transition-colors group-open/leave:bg-control hover:bg-control">
            <span className="group-open/leave:hidden">+ Log leave</span>
            <span className="hidden group-open/leave:inline">Close</span>
          </span>
        </summary>
        <div className="mt-4">
          <MyLeave leave={leave} />
        </div>
      </details>
    </div>
  );
}
