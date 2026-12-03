"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AtSign } from "lucide-react";
import { StatusBadge } from "@/components/dash/stage-badge";
import { Textarea } from "@/components/ui/textarea";
import { activeMention, rankMentionCandidates } from "@/lib/domain/mentions";
import type { ItemStatus } from "@/lib/domain/stages";
import { cn } from "@/lib/utils";

export type MentionOption = { id: string; key: string; title: string; status: ItemStatus; projectKey: string };

/**
 * A textarea where typing "@" suggests tasks (key or title). Arrow keys move, Enter or Tab inserts
 * "@KEY ", Esc closes. The value is plain text with @KEY mentions, posted under `name`.
 */
export function MentionTextarea({
  name,
  defaultValue,
  tasks,
  rows = 3,
  maxLength,
  placeholder,
  id,
  "aria-describedby": describedBy,
}: {
  name: string;
  defaultValue: string;
  tasks: readonly MentionOption[];
  rows?: number;
  maxLength?: number;
  placeholder?: string;
  id?: string;
  "aria-describedby"?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const [mention, setMention] = useState<{ query: string; start: number } | null>(null);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const listId = useId();

  const options = useMemo(() => (mention ? rankMentionCandidates(tasks, mention.query, 8) : []), [mention, tasks]);
  const open = mention !== null && options.length > 0;

  function sync(el: HTMLTextAreaElement) {
    const m = activeMention(el.value.slice(0, el.selectionStart ?? el.value.length));
    setMention(m);
    setActive(0);
  }

  function insert(option: MentionOption) {
    const el = ref.current;
    if (!el || !mention) return;
    const caret = el.selectionStart ?? value.length;
    const before = value.slice(0, mention.start);
    const after = value.slice(caret);
    const token = `@${option.key}${after.startsWith(" ") ? "" : " "}`;
    const next = `${before}${token}${after}`;
    setValue(next);
    setMention(null);
    const pos = before.length + token.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!open) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      insert(options[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setMention(null);
    }
  }

  return (
    <div className="relative">
      <Textarea
        ref={ref}
        id={id}
        name={name}
        value={value}
        rows={rows}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-describedby={describedBy}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onChange={(e) => {
          setValue(e.target.value);
          sync(e.target);
        }}
        onKeyDown={onKeyDown}
        onClick={(e) => sync(e.currentTarget)}
        onKeyUp={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") sync(e.currentTarget);
        }}
        onBlur={() => setMention(null)}
        className="leading-relaxed"
      />
      <span className="pointer-events-none absolute right-2.5 bottom-2 inline-flex items-center gap-1 text-[10.5px] text-ink-3">
        <AtSign aria-hidden="true" className="size-3" />
        to mention a task
      </span>
      {open ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="Tasks to mention"
          className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-72 overflow-y-auto rounded-[12px] border border-border bg-popover p-1 shadow-[0_18px_48px_-16px_rgba(11,11,11,0.35)]"
        >
          {options.map((o, i) => (
            <li
              key={o.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault(); // keep focus in the textarea
                insert(o);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-[13px]",
                i === active ? "bg-control-hover" : "",
              )}
            >
              <span className="shrink-0 font-mono text-[12px] font-semibold text-focus">{o.key}</span>
              <span className="min-w-0 flex-1 truncate text-ink">{o.title}</span>
              <StatusBadge status={o.status} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
