import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/dash/empty-state";
import { Chip, type Tone } from "@/components/dash/pill";
import type { DailyUpdate, WorkItem } from "@/lib/data/items";
import { stageName } from "@/lib/domain/stages";
import { saveDailyUpdate } from "@/app/(app)/my-day/actions";
import { SubmitButton } from "@/components/submit-button";

// Daily update form (FR-UPD-01/03). Today's picks come from the person's own open items;
// the DB trigger drops anything else.

export const STATUS_LABEL: Record<DailyUpdate["status"], string> = {
  on_track: "On track",
  at_risk: "At risk",
  blocked: "Blocked",
  on_leave: "On leave",
};

/** Daily status tones (spec): On track good, At risk warning, Blocked critical, On leave muted. */
export const STATUS_TONE: Record<DailyUpdate["status"], Tone> = {
  on_track: "good",
  at_risk: "warning",
  blocked: "critical",
  on_leave: "muted",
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
    <ActionForm action={saveDailyUpdate} label="Daily update" className="flex flex-col gap-4">
      <Field label="Yesterday">
        <Textarea
          name="yesterday"
          defaultValue={todayUpdate?.yesterday ?? ""}
          maxLength={4000}
          rows={3}
          placeholder={
            previousPickTitles.length
              ? `Last time you planned: ${previousPickTitles.join("; ")}`
              : "What did you finish or move forward?"
          }
        />
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-xs font-medium text-ink-2">Today</legend>
        {items.length === 0 ? (
          <EmptyState title="No open items assigned to you." className="py-6" />
        ) : (
          <ul className="flex flex-col overflow-hidden rounded-[10px] border border-border">
            {items.map((item) => (
              <li key={item.id} className="border-b border-border last:border-b-0">
                <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 transition-colors hover:bg-row-hover">
                  <input
                    type="checkbox"
                    name="todayItemIds"
                    value={item.id}
                    defaultChecked={picked.has(item.id)}
                    className="mt-0.5 size-4 accent-(--focus)"
                  />
                  <span className="flex min-w-0 flex-wrap items-center gap-2 text-[13px] leading-snug text-ink">
                    <Chip className="font-mono text-[11px]">{item.key}</Chip>
                    <span className="min-w-0">{item.title}</span>
                    <span className="text-xs text-ink-3">{stageName(item.stage)}</span>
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
          placeholder="Anything stopping you? Raise item blockers from the item panel."
        />
      </Field>

      <div className="flex flex-wrap items-end gap-3">
        <Field label="Status" className="w-44">
          <NativeSelect name="status" defaultValue={todayUpdate?.status ?? "on_track"}>
            {(Object.keys(STATUS_LABEL) as DailyUpdate["status"][]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <SubmitButton className="ml-auto">
          {todayUpdate ? "Update" : "Post update"}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
