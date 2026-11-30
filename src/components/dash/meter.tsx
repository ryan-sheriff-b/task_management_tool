import { cn } from "@/lib/utils"
import { toneClass, type Tone } from "./pill"

type MeterProps = {
  value: number
  /** The value that means the track is full. Default 100. */
  max?: number
  /** Fill colour. Without a tone the fill is ink-2. */
  tone?: Tone
  /** Thin tick marks, in the same unit as `value` (e.g. [80, 100, 110]). */
  markers?: number[]
  /** Accessible name for the meter. */
  label?: string
  className?: string
}

/**
 * 4px track with a width-animated fill. The fill is clamped at `max`; a value above `max` shows an
 * overflow cap at the right end so the overrun stays visible.
 */
export function Meter({ value, max = 100, tone, markers = [], label, className }: MeterProps) {
  const safeMax = max > 0 ? max : 100
  const safeValue = Number.isFinite(value) ? Math.max(0, value) : 0
  const overflow = safeValue > safeMax
  const fillPct = (Math.min(safeValue, safeMax) / safeMax) * 100
  const fillColour = tone ? "bg-(--tone)" : "bg-ink-2"

  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={Math.min(safeValue, safeMax)}
      aria-valuetext={overflow ? `${formatMeterValue(safeValue)}, above the ${formatMeterValue(safeMax)} scale` : undefined}
      className={cn("relative h-1 w-full rounded-full bg-track", tone ? toneClass(tone) : null, className)}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-y-0 left-0 rounded-full transition-[width] duration-[600ms] ease-[cubic-bezier(0.2,0.7,0.2,1)] animate-meter-grow",
          fillColour,
        )}
        style={{ width: `${fillPct}%` }}
      />
      {markers
        .filter((m) => m >= 0 && m <= safeMax)
        .map((m) => (
          <span
            key={m}
            aria-hidden="true"
            className="absolute -top-[3px] -bottom-[3px] w-px -translate-x-1/2 bg-ink-3"
            style={{ left: `${(m / safeMax) * 100}%` }}
          />
        ))}
      {overflow ? (
        <span
          aria-hidden="true"
          className={cn("absolute -top-[3px] -right-[3px] -bottom-[3px] w-[3px] rounded-full", fillColour)}
        />
      ) : null}
    </div>
  )
}

function formatMeterValue(n: number): string {
  return String(Math.round(n * 10) / 10)
}
