import { format, parseISO } from "date-fns";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { EmptyState } from "@/components/dash/empty-state";
import { Panel } from "@/components/dash/panel";
import { Chip } from "@/components/dash/pill";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/date-picker";
import type { Holiday } from "@/lib/data/holidays";
import type { IsoDate } from "@/lib/domain/dates";
import { addHoliday, removeHoliday } from "./actions";

// Company public holidays (FR-TEAM-04), system admins only (RLS, migration 0028). Holidays are
// not working days: capacity, stale flags, days in phase and blocker age all skip them.

export function HolidaysSection({ holidays, today }: { holidays: Holiday[]; today: IsoDate }) {
  // This year onward; older holidays still count for older tasks but are not listed.
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const shown = holidays.filter((h) => h.date >= yearStart);
  const upcoming = shown.filter((h) => h.date >= today).length;

  return (
    <Panel
      title="Public holidays (India)"
      subtitle={`Not working days for capacity, stale flags, days in phase and blocker age. ${upcoming} upcoming.`}
      padded={false}
    >
      {shown.length === 0 ? (
        <div className="px-6 pb-4">
          <EmptyState title="No holidays this year yet." body="Add the company's public holidays below." />
        </div>
      ) : (
        <ul className="mx-6 flex flex-col divide-y divide-border overflow-hidden rounded-[10px] border border-border">
          {shown.map((h) => (
            <li key={h.date} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-[13px]">
              <span className="flex flex-wrap items-center gap-2 text-ink">
                <Chip className="num">{format(parseISO(h.date), "EEE d MMM yyyy")}</Chip>
                <span className={h.date < today ? "text-ink-3" : "font-medium"}>{h.name}</span>
              </span>
              <ActionForm action={removeHoliday} label={`Remove holiday ${h.name} on ${h.date}`}>
                <input type="hidden" name="date" value={h.date} />
                <SubmitButton variant="ghost" size="sm" className="text-ink-2">
                  Remove
                </SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      )}

      <ActionForm
        action={addHoliday}
        label="Add holiday"
        className="grid grid-cols-1 items-end gap-3 px-6 pt-5 pb-6 sm:grid-cols-[11rem_minmax(12rem,1fr)_auto]"
      >
        <Field label="Date">
          <DatePicker name="date" today={today} clearable={false} placeholder="Choose a weekday" aria-label="Holiday date" />
        </Field>
        <Field label="Name">
          <Input name="name" required maxLength={80} placeholder="e.g. Diwali" />
        </Field>
        <SubmitButton>Add holiday</SubmitButton>
        <p className="text-xs text-ink-3 sm:col-span-3">
          Weekdays only (weekends are never working days). Entering a date again renames that holiday.
        </p>
      </ActionForm>
    </Panel>
  );
}
