import { cn } from "@/lib/utils"
import { Meter } from "./meter"
import { Pill, type Tone } from "./pill"

export type BandKey = "free" | "optimal" | "stretched" | "over"

export type Band = {
  key: BandKey
  label: "Free" | "Optimal" | "Stretched" | "Over"
  tone: Tone
}

const FREE: Band = { key: "free", label: "Free", tone: "info" }
const OPTIMAL: Band = { key: "optimal", label: "Optimal", tone: "good" }
const STRETCHED: Band = { key: "stretched", label: "Stretched", tone: "warning" }
const OVER: Band = { key: "over", label: "Over", tone: "critical" }

/** Tone for a band key (domain bands use the same keys). Colour tints the mark only; the label is text. */
export function toneForBand(key: BandKey): Tone {
  return key === "free" ? FREE.tone : key === "optimal" ? OPTIMAL.tone : key === "stretched" ? STRETCHED.tone : OVER.tone
}

/**
 * FR-AVL-02 bands from utilisation (load / capacity x 100).
 * Free < 80, Optimal 80 to 100 (inclusive), Stretched above 100 up to 110, Over above 110.
 * The spec's "100-110" range overlaps at 100; 100 exactly is treated as Optimal.
 * Temporary home: moves to src/lib/domain in block 4.
 */
export function bandFor(pct: number): Band {
  if (pct < 80) return FREE
  if (pct <= 100) return OPTIMAL
  if (pct <= 110) return STRETCHED
  return OVER
}

/** Hours to at most one decimal place, without trailing zeros (2.8000000001 -> "2.8", 8 -> "8"). */
export function formatHours(hours: number): string {
  return String(Math.round(hours * 10) / 10)
}

type AvailabilityBarProps = {
  capacityH: number
  loadH: number
  size?: "sm" | "lg"
}

/** Utilisation for one person or project over a period. The band label is always shown as text. */
export function AvailabilityBar({ capacityH, loadH, size = "lg" }: AvailabilityBarProps) {
  if (!(capacityH > 0)) {
    return (
      <div className="flex flex-wrap items-center gap-2.5">
        <Pill tone="muted">No capacity</Pill>
        <span className="num text-xs text-ink-3">{formatHours(loadH)} h load</span>
      </div>
    )
  }

  const pct = (loadH / capacityH) * 100
  const band = bandFor(pct)
  const displayPct = Math.floor(pct + 0.5)
  const free = capacityH - loadH
  const capacityText = `${formatHours(capacityH)} h`
  const freeText =
    free >= 0
      ? `${formatHours(free)} h free of ${capacityText}`
      : `${formatHours(-free)} h over of ${capacityText}`

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <Pill tone={band.tone}>{band.label}</Pill>
        <span
          className={cn(
            "num font-semibold text-ink",
            size === "lg" ? "text-[22px] leading-none tracking-[-0.01em]" : "text-sm",
          )}
        >
          {displayPct}%
        </span>
        <span className="num text-xs text-ink-3">{freeText}</span>
      </div>
      <Meter
        value={pct}
        max={120}
        tone={band.tone}
        markers={[80, 100, 110]}
        label={`Utilisation ${displayPct} percent, ${band.label}`}
      />
    </div>
  )
}
