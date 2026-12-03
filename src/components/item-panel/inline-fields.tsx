"use client";

import { Fragment, useState, useTransition, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Check, Loader2, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DatePicker } from "@/components/date-picker";
import { NativeSelect } from "@/components/native-select";
import { Dot } from "@/components/dash/pill";
import { updateItemField } from "@/app/(app)/items/actions";
import type { ItemField } from "@/lib/validation/setup";

type FieldInput =
  | { kind: "text"; maxLength: number; required?: boolean }
  | { kind: "number" }
  | { kind: "date"; today: string; min?: string; max?: string }
  | { kind: "select"; options: { value: string; label: string }[] }
  | { kind: "textarea"; maxLength: number };

export type InlineFieldDef = {
  /** Unique row key; also the field saved when `field` is set. */
  key: string;
  label: string;
  /** What the row shows when not editing. */
  display: ReactNode;
  /** Set when the viewer may change this field (UX only; RLS and triggers enforce it). */
  field?: ItemField;
  /** Current value as the input expects it ("" = empty). */
  value?: string;
  input?: FieldInput;
  /**
   * The display holds its own control (e.g. a link), so it must not sit inside the edit button:
   * the value is shown as is and a separate pencil button starts editing.
   */
  interactiveDisplay?: boolean;
};

/**
 * Item details as label / value rows. Rows the viewer may change show a pencil on hover (always
 * on touch screens); clicking the value turns that one row into an input. Enter or ✓ saves,
 * Esc or ✕ cancels. Each save calls updateItemField, which applies the same checks as before.
 */
export function InlineFields({ itemId, rows }: { itemId: string; rows: InlineFieldDef[] }) {
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <dl className="grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] items-center gap-x-6 gap-y-1 text-[13px]">
      {rows.map((row) => (
        <Fragment key={row.key}>
          <dt className="py-1.5 text-ink-3">{row.label}</dt>
          <dd className="min-w-0">
            {editing === row.key && row.field && row.input ? (
              <EditRow itemId={itemId} row={row} onClose={() => setEditing(null)} />
            ) : row.field && row.input && row.interactiveDisplay ? (
              <div className="group -mx-2 flex min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-ink transition-colors hover:bg-row-hover">
                <span className="min-w-0 break-words">{row.display}</span>
                <button
                  type="button"
                  onClick={() => setEditing(row.key)}
                  aria-label={`Edit ${row.label.toLowerCase()}`}
                  title={`Edit ${row.label.toLowerCase()}`}
                  className="grid size-6 shrink-0 place-items-center rounded-md text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-control-hover hover:text-ink focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-focus/40 focus-visible:outline-none [@media(hover:none)]:opacity-60"
                >
                  <Pencil aria-hidden="true" className="size-3.5" />
                </button>
              </div>
            ) : row.field && row.input ? (
              <button
                type="button"
                onClick={() => setEditing(row.key)}
                aria-label={`Edit ${row.label.toLowerCase()}`}
                className="group -mx-2 flex w-[calc(100%+1rem)] min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-ink transition-colors hover:bg-row-hover focus-visible:bg-row-hover focus-visible:ring-2 focus-visible:ring-focus/40 focus-visible:outline-none"
              >
                <span className="min-w-0 break-words whitespace-pre-wrap">{row.display}</span>
                <Pencil
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-60"
                />
              </button>
            ) : (
              <span className="block min-w-0 py-1.5 break-words whitespace-pre-wrap text-ink">{row.display}</span>
            )}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}

function EditRow({ itemId, row, onClose }: { itemId: string; row: InlineFieldDef; onClose: () => void }) {
  const [value, setValue] = useState(row.value ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const input = row.input!;

  function save(event?: FormEvent, next: string = value) {
    event?.preventDefault();
    if (next === (row.value ?? "")) {
      onClose();
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await updateItemField({ itemId, field: row.field!, value: next });
      if (result?.ok) {
        if (result.message) toast.success(result.message);
        onClose();
      } else {
        setError(result?.error ?? "Could not save. Try again.");
      }
    });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation(); // keep the panel open
      onClose();
      return;
    }
    // Long text: Enter adds a line; Ctrl/Cmd + Enter saves.
    if (input.kind === "textarea" && event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      save();
    }
  }


  const common = {
    value,
    autoFocus: true,
    disabled: pending,
    "aria-label": row.label,
    onKeyDown,
    className: "h-8 text-[13px]",
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-1.5 py-0.5">
      <div className={input.kind === "textarea" ? "flex items-start gap-1.5" : "flex items-center gap-1.5"}>
        <div className="min-w-0 flex-1">
          {input.kind === "textarea" ? (
            <Textarea
              value={value}
              autoFocus
              disabled={pending}
              aria-label={row.label}
              onKeyDown={onKeyDown}
              onChange={(e) => setValue(e.target.value)}
              maxLength={input.maxLength}
              rows={6}
              placeholder="Add details, acceptance criteria, links…"
              className="min-h-28 text-[13px] leading-relaxed"
            />
          ) : input.kind === "select" ? (
            <NativeSelect {...common} onChange={(e) => setValue(e.target.value)}>
              {input.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </NativeSelect>
          ) : input.kind === "date" ? (
            // Picking a day saves at once; ✕ or Esc cancels.
            <DatePicker
              value={value}
              onChange={(next) => {
                setValue(next);
                save(undefined, next);
              }}
              today={input.today}
              min={input.min}
              max={input.max}
              aria-label={row.label}
              placeholder="No due date"
              disabled={pending}
              autoOpen
            />
          ) : (
            <Input
              {...common}
              onChange={(e) => setValue(e.target.value)}
              type={input.kind as "text" | "number"}
              {...(input.kind === "text" ? { maxLength: input.maxLength, required: input.required } : {})}
              {...(input.kind === "number"
                ? { min: "0.25", max: "999", step: "0.25", inputMode: "decimal" as const, placeholder: "Empty = no estimate" }
                : {})}
            />
          )}
        </div>
        <Button type="submit" size="icon-sm" disabled={pending} aria-label={`Save ${row.label.toLowerCase()}`} title="Save (Enter)">
          {pending ? <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Check aria-hidden="true" />}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={pending}
          onClick={onClose}
          aria-label="Cancel"
          title="Cancel (Esc)"
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      {input.kind === "textarea" ? (
        <p className="text-[11px] text-ink-3">
          {value.length}/{input.maxLength} · Ctrl/⌘ + Enter to save · Esc to cancel
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-xs text-ink-2">
          <Dot tone="critical" className="mt-1" />
          <span>{error}</span>
        </p>
      ) : null}
    </form>
  );
}
