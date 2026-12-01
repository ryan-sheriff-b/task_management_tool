import { cn } from "@/lib/utils"
import { Tag, toneClass, type Tone } from "./pill"
import type { ItemStatus } from "@/lib/domain/stages"

/** Phase number 1–7. 8 is the retired "Done" stage, which only appears in old history. */
export type StageNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7

/** Each phase has its own hue (always shown with its number and name). */
export const STAGES: readonly { n: StageNumber; name: string; tone: Tone }[] = [
  { n: 1, name: "Backlog", tone: "phase-1" },
  { n: 2, name: "Requirements", tone: "phase-2" },
  { n: 3, name: "Design", tone: "phase-3" },
  { n: 4, name: "Development", tone: "phase-4" },
  { n: 5, name: "Code review", tone: "phase-5" },
  { n: 6, name: "QA / Testing", tone: "phase-6" },
  { n: 7, name: "UAT", tone: "phase-7" },
] as const

/**
 * Phase badge, e.g. [④ Development]: a numbered token in the phase hue, then the name.
 * The number and name carry the meaning; the hue helps scanning a board.
 */
export function StageBadge({ stage, className }: { stage: number; className?: string }) {
  if (stage === 8) {
    return (
      <Tag tone="good" icon={<StatusGlyph status="done" />} className={className}>
        Done (old stage)
      </Tag>
    )
  }
  const meta = STAGES.find((s) => s.n === stage)
  if (!meta) return null
  return (
    <span
      className={cn(
        "badge-surface tone-text inline-flex h-5 items-center gap-1.5 rounded-[6px] pr-1.5 pl-[3px] text-[11px] leading-none font-medium tracking-[-0.003em] whitespace-nowrap",
        toneClass(meta.tone),
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="num grid size-[14px] shrink-0 place-items-center rounded-[4px] bg-(--tone) text-[9.5px] leading-none font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25)] dark:text-[#0b0b0c]"
      >
        {meta.n}
      </span>
      <span className="sr-only">Phase {meta.n}: </span>
      {meta.name}
    </span>
  )
}

export const STATUS_META: Record<ItemStatus, { name: string; tone: Tone }> = {
  todo: { name: "To do", tone: "neutral" },
  in_progress: { name: "In progress", tone: "info" },
  done: { name: "Done", tone: "good" },
}

/**
 * Status glyphs: To do = dashed ring, In progress = half-filled ring, Done = filled check.
 * Decorative (the status name is always printed next to it); drawn in the current tone.
 */
export function StatusGlyph({ status, className }: { status: ItemStatus; className?: string }) {
  const common = { viewBox: "0 0 14 14", fill: "none", "aria-hidden": true, className: cn("size-3", className) } as const
  if (status === "todo") {
    return (
      <svg {...common}>
        <circle cx="7" cy="7" r="5.25" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2.4 1.9" />
      </svg>
    )
  }
  if (status === "in_progress") {
    return (
      <svg {...common}>
        <circle cx="7" cy="7" r="5.25" stroke="currentColor" strokeWidth="1.6" />
        <path d="M7 3.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <circle cx="7" cy="7" r="6" fill="currentColor" />
      <path d="M4.4 7.2l1.75 1.75L9.7 5.3" stroke="var(--card, #fff)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Task status inside its phase: glyph plus name, in the status tone. */
export function StatusBadge({ status, className }: { status: ItemStatus; className?: string }) {
  const meta = STATUS_META[status]
  return (
    <Tag tone={meta.tone} icon={<StatusGlyph status={status} />} className={className}>
      {meta.name}
    </Tag>
  )
}
