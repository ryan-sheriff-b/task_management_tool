import { format, parseISO } from "date-fns";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { DatePicker } from "@/components/date-picker";
import { EmptyState } from "@/components/dash/empty-state";
import { Chip } from "@/components/dash/pill";
import { SubmitButton } from "@/components/submit-button";
import { leaveLabel } from "@/lib/domain/availability";
import { addYearsIso, type IsoDate } from "@/lib/domain/dates";
import type { LeaveRow } from "@/lib/data/projects";
import { addMyLeave, removeMyLeave } from "@/app/(app)/my-day/actions";

// Your own leave (FR-TEAM-03). A full day removes that day's capacity; a half day halves it.
// No reason is recorded (NFR-07). Working days from today up to a year ahead (migration 0025;
// the action and the database check the same rule – the date input limits are a convenience).

export function MyLeave({ leave, today }: { leave: LeaveRow[]; today: IsoDate }) {
  return (
    <div className="flex flex-col gap-4">
      {leave.length === 0 ? (
        <EmptyState title="No upcoming leave." className="py-6" />
      ) : (
        <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-[10px] border border-border">
          {leave.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-[13px]">
              <span className="flex flex-wrap items-center gap-2 text-ink">
                <span className="font-medium">{format(parseISO(l.date), "EEE d MMM yyyy")}</span>
                <Chip>{leaveLabel(l.portion)}</Chip>
              </span>
              <ActionForm action={removeMyLeave} label={`Remove leave on ${l.date}`}>
                <input type="hidden" name="id" value={l.id} />
                <SubmitButton variant="ghost" size="sm" className="text-ink-2">
                  Remove
                </SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      )}

      <ActionForm action={addMyLeave} label="Add leave" className="grid grid-cols-2 items-end gap-3">
        <Field label="Date">
          <DatePicker name="date" today={today} min={today} max={addYearsIso(today, 1)} clearable={false} aria-label="Leave date" />
        </Field>
        <Field label="Portion">
          <NativeSelect name="portion" defaultValue="1">
            <option value="1">Full day</option>
            <option value="0.5">Half day</option>
          </NativeSelect>
        </Field>
        <SubmitButton className="col-span-2 sm:col-span-1">Add leave</SubmitButton>
        <p className="col-span-2 text-xs text-ink-3">Working days (Monday to Friday) from today, up to a year ahead.</p>
      </ActionForm>
    </div>
  );
}
