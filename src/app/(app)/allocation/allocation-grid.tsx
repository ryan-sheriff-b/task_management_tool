"use client";

import { useActionState, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/lib/actions/result";
import type { GridPerson, GridProject } from "@/lib/data/allocation-grid";

// Live allocation grid: totals update as you type. Any person above the planned limit blocks Save
// with a message naming them; the database enforces the same limit when saving (strict).

type Props = {
  action: (previous: ActionResult, formData: FormData) => Promise<ActionResult>;
  weekStart: string;
  weekLabel: string;
  cap: number;
  projects: GridProject[];
  people: GridPerson[];
  cells: Record<string, number>;
};

const key = (userId: string, projectId: string) => `${userId}:${projectId}`;

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function AllocationGrid({ action, weekStart, weekLabel, cap, projects, people, cells }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, fmt(v)])),
  );
  const [onlyAllocatable, setOnlyAllocatable] = useState(true);

  const num = (k: string) => {
    const raw = values[k];
    if (raw === undefined || raw.trim() === "") return 0;
    const n = Number(raw);
    return Number.isFinite(n) ? n : NaN;
  };

  const rows = useMemo(
    () =>
      people
        .filter((p) => !onlyAllocatable || p.memberOf.length > 0 || p.otherPercent > 0)
        .map((p) => {
          const inGrid = projects.reduce((sum, pr) => sum + (num(key(p.id, pr.id)) || 0), 0);
          const total = Math.round((inGrid + p.otherPercent) * 100) / 100;
          const invalid = projects.some((pr) => {
            const n = num(key(p.id, pr.id));
            return Number.isNaN(n) || n < 0 || n > 100;
          });
          return { person: p, total, over: total > cap, invalid };
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- num reads `values`, which is listed.
    [people, projects, values, cap, onlyAllocatable],
  );

  const changed = Object.keys({ ...cells, ...values }).some((k) => (num(k) || 0) !== (cells[k] ?? 0));
  const overRows = rows.filter((r) => r.over);
  const invalidRows = rows.filter((r) => r.invalid);
  const blocked = overRows.length > 0 || invalidRows.length > 0;

  return (
    <form action={formAction} aria-label={`Allocations for ${weekLabel}`} className="flex flex-col gap-4">
      <input type="hidden" name="weekStart" value={weekStart} />

      <div className="flex flex-wrap items-center justify-between gap-3 px-6">
        <label className="flex items-center gap-2 text-[13px] text-ink-2">
          <input
            type="checkbox"
            checked={onlyAllocatable}
            onChange={(e) => setOnlyAllocatable(e.target.checked)}
            className="size-4 accent-[var(--focus)]"
          />
          Only people on a project
        </label>
        <p className="text-xs text-ink-3">
          Planned limit {fmt(cap)}% per person · {fmt(100 - cap)}% stays free for ad hoc work · cells are % of the week
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-border text-left text-xs text-ink-3">
              <th scope="col" className="sticky left-0 z-[1] bg-card py-2.5 pr-3 pl-6 font-medium">
                Person
              </th>
              {projects.map((p) => (
                <th key={p.id} scope="col" className="px-2 py-2.5 text-center font-medium" title={p.name}>
                  {p.key}
                </th>
              ))}
              <th scope="col" className="px-2 py-2.5 text-center font-medium" title="Projects you cannot edit or see">
                Other
              </th>
              <th scope="col" className="py-2.5 pr-6 pl-2 text-right font-medium">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ person, total, over, invalid }) => (
              <tr key={person.id} className={cn("border-b border-border last:border-b-0", over && "bg-critical/5")}>
                <th scope="row" className="sticky left-0 z-[1] bg-card py-2 pr-3 pl-6 text-left font-medium text-ink">
                  {person.name}
                  {person.memberOf.length === 0 ? (
                    <span className="block text-xs font-normal text-ink-3">Not on your projects</span>
                  ) : null}
                </th>
                {projects.map((pr) => {
                  const k = key(person.id, pr.id);
                  const member = person.memberOf.includes(pr.id);
                  if (!member) {
                    return (
                      <td key={pr.id} className="px-2 py-2 text-center text-ink-3" title="Not a member of this project">
                        –
                      </td>
                    );
                  }
                  const n = num(k);
                  const bad = Number.isNaN(n) || n < 0 || n > 100;
                  return (
                    <td key={pr.id} className="px-2 py-1.5 text-center">
                      <input type="hidden" name={`orig:${k}`} value={cells[k] ?? 0} />
                      <input
                        name={`pct:${k}`}
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={100}
                        step={5}
                        value={values[k] ?? ""}
                        placeholder="0"
                        onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))}
                        aria-label={`${person.name} on ${pr.key}, percent`}
                        aria-invalid={bad || over || undefined}
                        className={cn(
                          "num h-8 w-16 rounded-[8px] border bg-control px-2 text-right text-[13px] text-ink outline-none",
                          "focus-visible:border-focus focus-visible:ring-3 focus-visible:ring-focus/40",
                          bad || over ? "border-critical" : "border-border",
                        )}
                      />
                    </td>
                  );
                })}
                <td className="num px-2 py-2 text-center text-ink-2">{person.otherPercent ? `${fmt(person.otherPercent)}%` : "–"}</td>
                <td className="num py-2 pr-6 pl-2 text-right">
                  <span className={cn("font-semibold", over ? "text-critical" : "text-ink")}>{fmt(total)}%</span>
                  <span className="block text-xs text-ink-3">
                    {invalid ? "Use 0–100 per cell" : over ? `${fmt(total - cap)}% over the limit` : `${fmt(Math.max(0, cap - total))}% left to plan`}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-3 border-t border-border px-6 pt-4 pb-6">
        {blocked ? (
          <div role="alert" className="rounded-[10px] border border-critical/40 bg-critical/5 p-3 text-[13px] text-ink">
            <p className="font-semibold">Cannot save: fix these first.</p>
            <ul className="mt-1 list-disc pl-5">
              {overRows.map((r) => (
                <li key={r.person.id}>
                  {r.person.name}: {fmt(r.total)}% planned – the limit is {fmt(cap)}% ({fmt(100 - cap)}% stays free for ad hoc
                  work).
                </li>
              ))}
              {invalidRows.map((r) => (
                <li key={`${r.person.id}-invalid`}>{r.person.name}: each cell must be a number from 0 to 100.</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <fieldset className="flex flex-wrap items-center gap-4 text-[13px] text-ink">
            <legend className="sr-only">Apply to</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="mode" value="week" defaultChecked className="accent-[var(--focus)]" />
              This week only ({weekLabel})
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="mode" value="onward" className="accent-[var(--focus)]" />
              From this week onwards
            </label>
          </fieldset>
          <div className="flex items-center gap-3">
            <span role="status" aria-live="polite" className={cn("text-[13px]", state?.ok === false ? "text-critical" : "text-ink-3")}>
              {pending ? "Saving…" : state ? (state.ok ? state.message : state.error) : changed ? "Unsaved changes" : ""}
            </span>
            <Button type="submit" disabled={pending || blocked || !changed} aria-busy={pending || undefined}>
              {pending ? <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : null}
              Save allocations
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}
