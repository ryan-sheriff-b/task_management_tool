"use client";

import { useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { format, getISOWeek, parseISO } from "date-fns";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Monday + n weeks, as YYYY-MM-DD (date-only maths, no time zone shifts). */
function addWeeks(monday: string, n: number): string {
  const d = new Date(`${monday}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n * 7);
  return d.toISOString().slice(0, 10);
}

function weeksBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / (7 * 86_400_000));
}

function relativeLabel(diff: number): string {
  if (diff === 0) return "This week";
  if (diff === -1) return "Last week";
  if (diff === 1) return "Next week";
  return diff < 0 ? `${-diff} weeks ago` : `In ${diff} weeks`;
}

/**
 * Week picker for the Team Board. The default week comes from today's date; ‹ › step one week
 * (no limit, so any past week can be viewed), the calendar jumps to the week of any date, and
 * "This week" returns to the current one. The server snaps any date to its Monday.
 */
export function WeekNavigator({
  basePath,
  params,
  weekFrom,
  weekTo,
  currentMonday,
}: {
  basePath: string;
  /** Other filters to keep (e.g. project). `week` is set here. */
  params: Record<string, string>;
  weekFrom: string;
  weekTo: string;
  currentMonday: string;
}) {
  const router = useRouter();
  const dateRef = useRef<HTMLInputElement>(null);

  const hrefFor = (monday: string) => {
    const q = new URLSearchParams(params);
    if (monday !== currentMonday) q.set("week", monday);
    else q.delete("week");
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };

  const diff = weeksBetween(currentMonday, weekFrom);
  const from = parseISO(weekFrom);
  const to = parseISO(weekTo);
  const sameYear = from.getFullYear() === to.getFullYear();
  const range = `${format(from, sameYear ? "d MMM" : "d MMM yyyy")} – ${format(to, "d MMM yyyy")}`;

  function openPicker() {
    const input = dateRef.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
    }
  }

  const iconButton = cn(buttonVariants({ variant: "outline", size: "icon" }), "size-9");

  return (
    <div role="group" aria-label="Week" className="flex w-full items-center gap-1.5 sm:w-auto">
      <span className="mr-0.5 text-[13px] text-ink-3">Week</span>
      <Link href={hrefFor(addWeeks(weekFrom, -1))} scroll={false} className={iconButton} aria-label="Previous week" title="Previous week">
        <ChevronLeft aria-hidden="true" />
      </Link>

      <div className="relative min-w-0 flex-1 sm:flex-none">
        <button
          type="button"
          onClick={openPicker}
          className="flex h-9 w-full min-w-0 items-center gap-2 rounded-[10px] border border-border bg-control px-3 text-left text-sm text-ink transition-colors hover:border-border-hover focus-visible:border-focus focus-visible:ring-3 focus-visible:ring-focus/40 focus-visible:outline-none sm:w-auto"
          aria-label={`${range}, week ${getISOWeek(from)}. Choose another week`}
        >
          <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
          <span className="num truncate">{range}</span>
          <span className={cn("num shrink-0 text-xs", diff === 0 ? "font-medium text-focus" : "text-ink-3")}>
            W{getISOWeek(from)} · {relativeLabel(diff)}
          </span>
        </button>
        {/* Native date picker anchored under the button; any date jumps to its week. */}
        <input
          key={weekFrom}
          ref={dateRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          defaultValue={weekFrom}
          onChange={(e) => {
            if (e.target.value) router.push(hrefFor(e.target.value), { scroll: false });
          }}
          className="pointer-events-none absolute bottom-0 left-0 h-0 w-full opacity-0"
        />
      </div>

      <Link href={hrefFor(addWeeks(weekFrom, 1))} scroll={false} className={iconButton} aria-label="Next week" title="Next week">
        <ChevronRight aria-hidden="true" />
      </Link>
      {diff !== 0 ? (
        <Link href={hrefFor(currentMonday)} scroll={false} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-9")}>
          This week
        </Link>
      ) : null}
    </div>
  );
}
