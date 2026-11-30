import { format, parseISO } from "date-fns";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { NonProjectEntry } from "@/lib/data/items";
import { addNonProjectTime, removeNonProjectTime } from "@/app/(app)/my-day/actions";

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
        <p className="text-lg text-muted-foreground">No non-project time logged for this week onwards.</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-lg">
              <span>
                {CATEGORY_LABEL[e.category] ?? e.category} · {e.hours} h ·{" "}
                {e.date ? format(parseISO(e.date), "EEE d MMM yyyy") : `Every ${WEEKDAY_LABEL[e.weekday ?? 0]}`}
              </span>
              <ActionForm action={removeNonProjectTime} label={`Remove ${CATEGORY_LABEL[e.category] ?? e.category} entry`}>
                <input type="hidden" name="id" value={e.id} />
                <Button type="submit" variant="destructive" className="h-10 text-base">
                  Remove
                </Button>
              </ActionForm>
            </li>
          ))}
        </ul>
      )}

      <ActionForm action={addNonProjectTime} label="Add non-project time" className="flex flex-wrap items-end gap-4">
        <Field label="Category">
          <NativeSelect name="category" defaultValue="internal_meeting">
            {Object.entries(CATEGORY_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Hours">
          <Input name="hours" type="number" min="0.25" max="24" step="0.25" required className="h-10 w-24 text-base" />
        </Field>
        <Field label="On date">
          <Input name="date" type="date" className="h-10 text-base" />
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
        <Button type="submit" size="lg" className="h-10 text-base">
          Add
        </Button>
      </ActionForm>
    </div>
  );
}
