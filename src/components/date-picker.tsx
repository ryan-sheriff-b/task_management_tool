"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Popover } from "@base-ui/react/popover";
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";

const ISO = "yyyy-MM-dd";
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type Props = {
  /** Form field name: a hidden input carries the value (YYYY-MM-DD, "" = none). */
  name?: string;
  /** Controlled value (YYYY-MM-DD or ""). Leave undefined to use defaultValue. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** The business date (YYYY-MM-DD): highlighted and used by the quick picks. */
  today: string;
  min?: string;
  max?: string;
  placeholder?: string;
  /** Accessible name when there is no visible label wrapping the picker. */
  "aria-label"?: string;
  disabled?: boolean;
  /** Show "No date" and allow clearing (default true). */
  clearable?: boolean;
  className?: string;
  /** Opens the calendar on mount (inline editing). */
  autoOpen?: boolean;
};

function inRange(day: string, min?: string, max?: string) {
  return (!min || day >= min) && (!max || day <= max);
}

/**
 * Date picker matching the design system: a trigger showing "Tue, 8 Dec 2026", a Monday-first
 * month grid (today ringed, selection filled, weekends muted, out-of-range days disabled), month
 * navigation and quick picks. Keyboard: arrows move a day/week, PageUp/PageDown a month, Home/End
 * the week, Enter selects, Esc closes. Dates are plain YYYY-MM-DD strings (no time zone shifts).
 */
export function DatePicker({
  name,
  value: controlled,
  defaultValue = "",
  onChange,
  today,
  min,
  max,
  placeholder = "Pick a date",
  "aria-label": ariaLabel,
  disabled,
  clearable = true,
  className,
  autoOpen = false,
}: Props) {
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  const value = controlled ?? uncontrolled;
  const [open, setOpen] = useState(autoOpen);
  const [month, setMonth] = useState(() => startOfMonth(parseISO(value || today)));
  const [focused, setFocused] = useState(value || today);
  const gridRef = useRef<HTMLDivElement>(null);
  const labelId = useId();

  function commit(next: string) {
    if (controlled === undefined) setUncontrolled(next);
    onChange?.(next);
    setOpen(false);
  }

  function openAt(day: string) {
    setFocused(day);
    setMonth(startOfMonth(parseISO(day)));
  }

  const weeks = useMemo(() => {
    const start = startOfWeek(month, { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(month), { weekStartsOn: 1 });
    const days: Date[] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
    const rows: Date[][] = [];
    for (let i = 0; i < days.length; i += 7) rows.push(days.slice(i, i + 7));
    return rows;
  }, [month]);

  function moveFocus(next: string) {
    openAt(next);
    requestAnimationFrame(() => gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus());
  }

  function onGridKey(e: KeyboardEvent) {
    const d = parseISO(focused);
    const map: Record<string, () => Date> = {
      ArrowLeft: () => addDays(d, -1),
      ArrowRight: () => addDays(d, 1),
      ArrowUp: () => addDays(d, -7),
      ArrowDown: () => addDays(d, 7),
      PageUp: () => addMonths(d, -1),
      PageDown: () => addMonths(d, 1),
      Home: () => startOfWeek(d, { weekStartsOn: 1 }),
      End: () => endOfWeek(d, { weekStartsOn: 1 }),
    };
    const fn = map[e.key];
    if (fn) {
      e.preventDefault();
      moveFocus(format(fn(), ISO));
    }
  }

  const quick = [
    { label: "Today", day: today },
    { label: "Tomorrow", day: format(addDays(parseISO(today), 1), ISO) },
    { label: "Next Monday", day: format(addDays(startOfWeek(parseISO(today), { weekStartsOn: 1 }), 7), ISO) },
    { label: "In 1 week", day: format(addDays(parseISO(today), 7), ISO) },
  ].filter((q) => inRange(q.day, min, max));

  const prevMonthEnd = format(addDays(month, -1), ISO);
  const nextMonthStart = format(addMonths(month, 1), ISO);
  const canPrev = !min || prevMonthEnd >= min;
  const canNext = !max || nextMonthStart <= max;
  const shown = value ? format(parseISO(value), "EEE, d MMM yyyy") : null;

  return (
    <div className={cn("relative min-w-0", className)}>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          if (next) openAt(value || today);
          setOpen(next);
        }}
      >
        <Popover.Trigger
          disabled={disabled}
          aria-label={ariaLabel ? `${ariaLabel}: ${shown ?? "no date"}` : undefined}
          className={cn(
            "flex h-9 w-full min-w-0 items-center gap-2 rounded-[10px] border border-border bg-control px-3 text-left text-sm transition-colors outline-none",
            "hover:border-border-hover focus-visible:border-focus focus-visible:ring-3 focus-visible:ring-focus/40",
            "disabled:cursor-not-allowed disabled:opacity-50 data-[popup-open]:border-focus",
          )}
        >
          <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
          <span className={cn("num min-w-0 flex-1 truncate", shown ? "text-ink" : "text-ink-3")}>{shown ?? placeholder}</span>
          {value && value < today ? <span className="shrink-0 text-[11px] font-medium text-warning">Past</span> : null}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-[60]">
            <Popover.Popup
              aria-labelledby={labelId}
              className="w-[296px] origin-[var(--transform-origin)] rounded-[14px] border border-border bg-popover p-3 text-ink shadow-[0_18px_48px_-16px_rgba(11,11,11,0.35)] transition-[opacity,transform] duration-150 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setMonth((m) => addMonths(m, -1))}
                  disabled={!canPrev}
                  aria-label="Previous month"
                  className="grid size-8 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-control-hover hover:text-ink disabled:pointer-events-none disabled:opacity-30"
                >
                  <ChevronLeft aria-hidden="true" className="size-4" />
                </button>
                <span id={labelId} aria-live="polite" className="text-[13px] font-semibold tracking-[-0.01em]">
                  {format(month, "MMMM yyyy")}
                </span>
                <button
                  type="button"
                  onClick={() => setMonth((m) => addMonths(m, 1))}
                  disabled={!canNext}
                  aria-label="Next month"
                  className="grid size-8 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-control-hover hover:text-ink disabled:pointer-events-none disabled:opacity-30"
                >
                  <ChevronRight aria-hidden="true" className="size-4" />
                </button>
              </div>

              <div role="grid" aria-labelledby={labelId} ref={gridRef} onKeyDown={onGridKey} className="flex flex-col gap-0.5">
                <div role="row" className="grid grid-cols-7">
                  {WEEKDAYS.map((w, i) => (
                    <span
                      key={w}
                      role="columnheader"
                      aria-label={w}
                      className={cn("py-1 text-center text-[10.5px] font-medium tracking-wide uppercase", i >= 5 ? "text-ink-3/70" : "text-ink-3")}
                    >
                      {w.slice(0, 2)}
                    </span>
                  ))}
                </div>
                {weeks.map((week) => (
                  <div key={format(week[0], ISO)} role="row" className="grid grid-cols-7 gap-0.5">
                    {week.map((d) => {
                      const day = format(d, ISO);
                      const outside = !isSameMonth(d, month);
                      const selected = day === value;
                      const isToday = day === today;
                      const weekend = d.getDay() === 0 || d.getDay() === 6;
                      const allowed = inRange(day, min, max);
                      return (
                        <button
                          key={day}
                          type="button"
                          role="gridcell"
                          data-day={day}
                          tabIndex={day === focused ? 0 : -1}
                          disabled={!allowed}
                          aria-selected={selected}
                          aria-current={isToday ? "date" : undefined}
                          aria-label={format(d, "EEEE, d MMMM yyyy")}
                          onClick={() => commit(day)}
                          onFocus={() => setFocused(day)}
                          className={cn(
                            "num relative grid h-9 place-items-center rounded-[9px] text-[13px] transition-colors outline-none",
                            "focus-visible:ring-2 focus-visible:ring-focus/60",
                            selected
                              ? "bg-primary font-semibold text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                              : "hover:bg-control-hover",
                            !selected && isToday && "font-semibold text-focus ring-1 ring-focus/50 ring-inset",
                            !selected && !isToday && (outside ? "text-ink-3/50" : weekend ? "text-ink-3" : "text-ink"),
                            !allowed && "cursor-not-allowed line-through opacity-30",
                          )}
                        >
                          {format(d, "d")}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                {quick.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => commit(q.day)}
                    className={cn(
                      "rounded-full border border-border px-2.5 py-1 text-[11.5px] font-medium transition-colors hover:border-border-hover hover:bg-control-hover",
                      q.day === value ? "border-focus text-focus" : "text-ink-2",
                    )}
                  >
                    {q.label}
                  </button>
                ))}
                {clearable && value ? (
                  <button
                    type="button"
                    onClick={() => commit("")}
                    className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] font-medium text-ink-3 transition-colors hover:bg-control-hover hover:text-ink"
                  >
                    <X aria-hidden="true" className="size-3" />
                    No date
                  </button>
                ) : null}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
