import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { DailyUpdate, WorkItem } from "@/lib/data/items";
import { stageName } from "@/lib/domain/stages";
import { saveDailyUpdate } from "@/app/(app)/my-day/actions";

// Daily update form (FR-UPD-01/03). Today's picks come from the person's own open items;
// the DB trigger drops anything else.

export const STATUS_LABEL: Record<DailyUpdate["status"], string> = {
  on_track: "On track",
  at_risk: "At risk",
  blocked: "Blocked",
  on_leave: "On leave",
};

export function UpdateForm({
  items,
  todayUpdate,
  previousPickTitles,
}: {
  items: WorkItem[];
  todayUpdate: DailyUpdate | null;
  /** Titles of the items picked in the previous update, as a hint for Yesterday. */
  previousPickTitles: string[];
}) {
  const picked = new Set(todayUpdate?.todayItemIds ?? []);

  return (
    <ActionForm action={saveDailyUpdate} label="Daily update" className="flex flex-col gap-5">
      <Field label="Yesterday">
        <Textarea
          name="yesterday"
          defaultValue={todayUpdate?.yesterday ?? ""}
          maxLength={4000}
          rows={3}
          className="text-base"
          placeholder={
            previousPickTitles.length
              ? `Last time you planned: ${previousPickTitles.join("; ")}`
              : "What did you finish or move forward?"
          }
        />
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-base font-medium">Today</legend>
        {items.length === 0 ? (
          <p className="text-base text-muted-foreground">No open items assigned to you.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((item) => (
              <li key={item.id}>
                <label className="flex items-start gap-3 text-base">
                  <input
                    type="checkbox"
                    name="todayItemIds"
                    value={item.id}
                    defaultChecked={picked.has(item.id)}
                    className="mt-1 size-5"
                  />
                  <span>
                    <span className="font-mono text-muted-foreground">{item.key}</span> {item.title}{" "}
                    <span className="text-muted-foreground">({stageName(item.stage)})</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      <Field label="Blockers">
        <Textarea
          name="blockersText"
          defaultValue={todayUpdate?.blockersText ?? ""}
          maxLength={2000}
          rows={2}
          className="text-base"
          placeholder="Anything stopping you? Raise item blockers from the item panel."
        />
      </Field>

      <div className="flex flex-wrap items-end gap-4">
        <Field label="Status">
          <NativeSelect name="status" defaultValue={todayUpdate?.status ?? "on_track"}>
            {(Object.keys(STATUS_LABEL) as DailyUpdate["status"][]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Button type="submit" size="lg" className="h-10 text-base">
          {todayUpdate ? "Update" : "Post update"}
        </Button>
      </div>
    </ActionForm>
  );
}
