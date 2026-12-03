import { ActionForm } from "@/components/action-form";
import { MentionTextarea, type MentionOption } from "@/components/mention-textarea";
import { EmptyState } from "@/components/dash/empty-state";
import type { Tone } from "@/components/dash/pill";
import type { DailyUpdate, WorkItem } from "@/lib/data/items";
import { countsInLoad, isOpen, stageName, statusName } from "@/lib/domain/stages";
import { cn } from "@/lib/utils";
import { saveDailyUpdate } from "@/app/(app)/my-day/actions";
import { SubmitButton } from "@/components/submit-button";

// Daily update form (FR-UPD-01/02/03). Today's picks come from the person's own open items;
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

const STATUSES = Object.keys(STATUS_LABEL) as DailyUpdate["status"][];

function hoursLabel(item: WorkItem): string {
  return item.estimateH !== null ? `${item.estimateH} h` : "no estimate";
}

function SectionLabel({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="text-[13px] font-semibold text-ink">
      {children}
    </label>
  );
}

export function UpdateForm({
  items,
  todayUpdate,
  yesterdayPrefill,
  prefillHint,
  mentionables,
}: {
  items: WorkItem[];
  /** Tasks that can be mentioned with @ (open, or completed in the last 14 days). */
  mentionables: MentionOption[];
  todayUpdate: DailyUpdate | null;
  /** Text built from the person's own phase moves, starts and completions since the previous working day (FR-UPD-02). */
  yesterdayPrefill: string;
  /** e.g. "Pre-filled from tasks you moved, started or completed since Friday"; null when nothing was pre-filled. */
  prefillHint: string | null;
}) {
  const picked = new Set(todayUpdate?.todayItemIds ?? []);
  // Open tasks only (done tasks cannot be picked): phases 2–7 first, then Backlog.
  const ordered = items
    .filter((i) => isOpen(i.status))
    .sort(
      (a, b) =>
        Number(countsInLoad(b.stage, b.status)) - Number(countsInLoad(a.stage, a.status)) || a.stage - b.stage,
    );
  const status = todayUpdate?.status ?? "on_track";

  return (
    <ActionForm action={saveDailyUpdate} label="Daily update" className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <SectionLabel htmlFor="update-yesterday">Yesterday</SectionLabel>
        <MentionTextarea
          id="update-yesterday"
          name="yesterday"
          defaultValue={todayUpdate ? todayUpdate.yesterday : yesterdayPrefill}
          tasks={mentionables}
          maxLength={4000}
          rows={3}
          placeholder="What did you finish or move forward? Type @ to mention a task."
          aria-describedby={prefillHint ? "update-yesterday-hint" : undefined}
        />
        {prefillHint ? (
          <p id="update-yesterday-hint" className="text-xs text-ink-3">
            {prefillHint}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <SectionLabel htmlFor="update-today">Today</SectionLabel>
        <MentionTextarea
          id="update-today"
          name="todayText"
          defaultValue={todayUpdate?.todayText ?? ""}
          tasks={mentionables}
          maxLength={2000}
          rows={2}
          placeholder="What will you work on? Type @ to mention a task."
          aria-describedby="update-today-hint"
        />
        <p id="update-today-hint" className="text-xs text-ink-3">
          Your own open tasks mentioned here are added to your Today picks below when you save.
        </p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[13px] font-semibold text-ink">Today · pick from your bucket</legend>
        {ordered.some((item) => !countsInLoad(item.stage, item.status)) ? (
          <p className="-mt-1 mb-1 text-xs text-ink-3">
            Backlog tasks can be picked but don&apos;t count toward today&apos;s load. Move a task to Requirements or a
            later phase to plan its hours.
          </p>
        ) : null}
        {ordered.length === 0 ? (
          <EmptyState title="No open tasks assigned to you." className="py-6" />
        ) : (
          <ul className="flex flex-col gap-2">
            {ordered.map((item) => (
              <li key={item.id}>
                <label
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-3 rounded-[10px] border border-border bg-card px-4 py-3 transition-colors",
                    "hover:border-border-hover",
                    "has-[:checked]:border-focus/60 has-[:checked]:bg-focus/[0.06]",
                    "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-focus/40",
                  )}
                >
                  <input
                    type="checkbox"
                    name="todayItemIds"
                    value={item.id}
                    defaultChecked={picked.has(item.id)}
                    className="sr-only"
                  />
                  <span className="min-w-0 break-words text-[13px] leading-snug text-ink">
                    <span className="font-mono text-xs font-medium">{item.key}</span> {item.title}
                  </span>
                  <span className="num shrink-0 text-xs text-ink-3">
                    {stageName(item.stage)} · {statusName(item.status)} · {hoursLabel(item)}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      <div className="flex flex-col gap-2">
        <SectionLabel htmlFor="update-blockers">Blockers</SectionLabel>
        <MentionTextarea
          id="update-blockers"
          name="blockersText"
          defaultValue={todayUpdate?.blockersText ?? ""}
          tasks={mentionables}
          maxLength={2000}
          rows={2}
          placeholder="Anything stopping you? Type @ to mention the blocked task."
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[13px] font-semibold text-ink">Status</legend>
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <label
              key={s}
              className={cn(
                "inline-flex h-10 cursor-pointer items-center rounded-[10px] border border-border bg-card px-4 text-[13px] font-medium text-ink transition-colors",
                "hover:border-border-hover",
                "has-[:checked]:border-2 has-[:checked]:border-focus has-[:checked]:px-[15px]",
                "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-focus/40",
              )}
            >
              <input type="radio" name="status" value={s} defaultChecked={s === status} className="sr-only" />
              {STATUS_LABEL[s]}
            </label>
          ))}
        </div>
      </fieldset>

      <SubmitButton size="lg" className="h-11 w-full text-sm" pendingLabel="Saving…">
        {todayUpdate ? "Update" : "Submit update"}
      </SubmitButton>
    </ActionForm>
  );
}
