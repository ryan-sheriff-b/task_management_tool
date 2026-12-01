import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * Status tones. Badges get a soft tinted surface, a hairline tone border and tone-tinted text
 * (mixed toward ink so it stays readable). Every band, phase or status also carries a text
 * label, so colour is never the only signal.
 */
export type Tone =
  | "good"
  | "warning"
  | "serious"
  | "critical"
  | "info"
  | "muted"
  | "neutral"
  | "phase-1"
  | "phase-2"
  | "phase-3"
  | "phase-4"
  | "phase-5"
  | "phase-6"
  | "phase-7"

const TONE_CLASS: Record<Tone, string> = {
  good: "tone-good",
  warning: "tone-warning",
  serious: "tone-serious",
  critical: "tone-critical",
  info: "tone-info",
  muted: "tone-muted",
  neutral: "tone-neutral",
  "phase-1": "tone-phase-1",
  "phase-2": "tone-phase-2",
  "phase-3": "tone-phase-3",
  "phase-4": "tone-phase-4",
  "phase-5": "tone-phase-5",
  "phase-6": "tone-phase-6",
  "phase-7": "tone-phase-7",
}

export function toneClass(tone: Tone): string {
  return TONE_CLASS[tone]
}

type PillProps = {
  tone?: Tone
  icon?: ReactNode
  /** Leading tone dot when there is no icon (default on for pills, off for tags). */
  dot?: boolean
  children: ReactNode
  className?: string
}

function Lead({ icon, dot, size }: { icon?: ReactNode; dot: boolean; size: "sm" | "md" }) {
  if (icon) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex shrink-0 text-(--tone) [&>svg]:[stroke-width:2.2]",
          size === "md" ? "[&>svg]:size-3.5" : "[&>svg]:size-3",
        )}
      >
        {icon}
      </span>
    )
  }
  if (!dot) return null
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block shrink-0 rounded-full bg-(--tone) shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--tone)_22%,transparent)]",
        size === "md" ? "size-1.5" : "size-[5px]",
      )}
    />
  )
}

/** Status pill: soft tinted surface, hairline tone border, leading dot or icon, tinted text. */
export function Pill({ tone = "neutral", icon, dot = true, children, className }: PillProps) {
  return (
    <span
      className={cn(
        "badge-surface tone-text inline-flex h-6 items-center gap-1.5 rounded-full pr-2.5 pl-2 text-xs leading-none font-medium tracking-[-0.005em] whitespace-nowrap",
        toneClass(tone),
        className,
      )}
    >
      <Lead icon={icon} dot={dot} size="md" />
      {children}
    </span>
  )
}

/** Compact label for flags, phases and statuses: 20px tall, 6px radius, same surface as Pill. */
export function Tag({ tone = "neutral", icon, dot = false, children, className }: PillProps) {
  return (
    <span
      className={cn(
        "badge-surface tone-text inline-flex h-5 items-center gap-1 rounded-[6px] px-1.5 text-[11px] leading-none font-medium tracking-[-0.003em] whitespace-nowrap",
        (icon || dot) && "pl-[5px]",
        toneClass(tone),
        className,
      )}
    >
      <Lead icon={icon} dot={dot} size="sm" />
      {children}
    </span>
  )
}

/** A 7px status dot. Decorative: pair it with text. */
export function Dot({ tone = "muted", className }: { tone?: Tone; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-[7px] shrink-0 rounded-full bg-(--tone) shadow-[0_0_0_3px_color-mix(in_srgb,var(--tone)_18%,transparent)]",
        toneClass(tone),
        className,
      )}
    />
  )
}

/** Neutral chip for keys, projects and other identifiers that are too many to colour. */
export function Chip({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-[22px] max-w-full items-center overflow-hidden rounded-[6px] border border-border bg-card px-2 text-xs font-medium text-ink-2 text-ellipsis whitespace-nowrap shadow-[0_1px_0_rgba(11,11,11,0.04),inset_0_1px_0_rgba(255,255,255,0.6)] dark:bg-control dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]",
        className,
      )}
    >
      {children}
    </span>
  )
}
