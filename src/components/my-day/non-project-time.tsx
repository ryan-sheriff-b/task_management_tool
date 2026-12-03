import { format, parseISO } from "date-fns";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/date-picker";
import { companyToday } from "@/lib/domain/dates";
import { EmptyState } from "@/components/dash/empty-state";
import { Chip } from "@/components/dash/pill";
import type { NonProjectEntry } from "@/lib/data/items";
import { addNonProjectTime, removeNonProjectTime } from "@/app/(app)/my-day/actions";
import { SubmitButton } from "@/components/submit-button";

// Non-project time (training, pre-sales, meetings…): reduces capacity (§8.1).

const CATEGORY_LABEL: Record<string, string> = {
  training: "Training",
  pre_sales: "Pre-sales",
  internal_meeting: "Internal meeting",
  interview: "Interview",
  other: "Other",
};

const WEEKDAY_LABEL = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

export function NonProjectTime({ entries }: { entries: NonProjectEntry[] }) {
  return (
    <div className="flex flex-col gap-4">
      {entries.length === 0 ? (
        <EmptyState title="No non-project time logged for this week onwards." className="py-6" />
      ) : (
        <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-[10px] border border-border">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-[13px]">
              <span className="flex flex-wrap items-center gap-2 text-ink">
                <span className="font-medium">{CATEGORY_LABEL[e.category] ?? e.category}</span>
                <Chip className="num">{e.hours} h</Chip>
                <span className="text-ink-3">
                  {e.date ? format(parseISO(e.date), "EEE d MMM yyyy") : `Every ${WEEKDAY_LABEL[e.weekday ?? 0]}`}
                </span>
              </span>
              <ActionForm action={removeNonProjectTime} label={`Remove ${CATEGORY_LABEL[e.category] ?? e.category} entry`}>
                <input type="hidden" name="id" value={e.id} />
                <SubmitButton variant="ghost" size="sm" className="text-ink-2">
                  Remove
                </SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      )}

      <ActionForm action={addNonProjectTime} label="Add non-project time" className="grid grid-cols-2 items-end gap-3">
        <Field label="Category" className="col-span-2">
          <NativeSelect name="category" defaultValue="internal_meeting">
            {Object.entries(CATEGORY_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Hours">
          <Input name="hours" type="number" min="0.25" max="24" step="0.25" required />
        </Field>
        <Field label="On date">
          <DatePicker name="date" today={companyToday()} placeholder="Choose a day" aria-label="On date" />
        </Field>
        <Field label="Or every week on">
          <NativeSelect name="weekday" defaultValue="">
            <option value="">—</option>
            {WEEKDAY_LABEL.slice(1).map((label, i) => (
              <option key={label} value={i + 1}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <SubmitButton>Add</SubmitButton>
      </ActionForm>
    </div>
  );
}
