import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { formatHours } from "@/components/dash/availability-bar";
import { BAND_LABEL, band as bandOf, roundPct, type Band } from "@/lib/domain/availability";

// Small presentational pieces of the Team Board (S2). Colour always comes with a text label.

/** Text colour per band (the band word is always printed next to it). */
export const BAND_TEXT: Record<Band, string> = {
  free: "text-focus",
  optimal: "text-good",
  stretched: "text-warning",
  over: "text-critical",
};

const BAND_FILL: Record<Band, string> = {
  free: "bg-focus",
  optimal: "bg-good",
  stretched: "bg-warning",
  over: "bg-critical",
};

/** The track shows up to 125%; the 100% line sits at 80% of its width. */
const TRACK_MAX = 125;

/**
 * Compact load-vs-capacity bar with a 100% line, then "17 / 32 h · 53% Free · 15 h free".
 * Used in the members table.
 */
export function MemberBar({ loadH, capacityH }: { loadH: number; capacityH: number }) {
  if (!(capacityH > 0)) {
    return <span className="text-xs text-ink-3">{formatHours(loadH)} h load · no capacity</span>;
  }
  const pct = (loadH / capacityH) * 100;
  const band = bandOf(pct);
  const free = capacityH - loadH;
  return (
    <div className="flex min-w-[200px] flex-col gap-1.5">
      <div
        role="img"
        aria-label={`${roundPct(pct)} percent used, ${BAND_LABEL[band]}`}
        className="relative h-2 w-full max-w-[200px] overflow-hidden rounded-full bg-control"
      >
        <div
          className={cn("h-full rounded-full", BAND_FILL[band])}
          style={{ width: `${(Math.min(pct, TRACK_MAX) / TRACK_MAX) * 100}%` }}
        />
        <div aria-hidden="true" className="absolute inset-y-[-2px] w-0.5 bg-ink" style={{ left: `${(100 / TRACK_MAX) * 100}%` }} />
      </div>
      <span className="num text-xs text-ink-2">
        <span className="font-semibold text-ink">
          {formatHours(loadH)} / {formatHours(capacityH)} h
        </span>{" "}
        ·{" "}
        <span className={cn("font-medium", BAND_TEXT[band])}>
          {roundPct(pct)}% {BAND_LABEL[band]}
        </span>
        {free > 0 ? ` · ${formatHours(free)} h free` : free < 0 ? ` · ${formatHours(-free)} h over` : ""}
      </span>
    </div>
  );
}

/** "+ Add" in a panel header that opens a small popover (a native <details>, so no JS needed). */
export function HeaderPopover({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group relative">
      <summary className="inline-flex h-8 cursor-pointer list-none items-center gap-1 rounded-[10px] border border-border bg-card px-3 text-xs font-medium text-ink hover:border-border-hover [&::-webkit-details-marker]:hidden">
        {label}
      </summary>
      <div className="surface absolute right-0 z-20 mt-2 w-72 p-3">{children}</div>
    </details>
  );
}
