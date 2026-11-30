import { roundHours, roundPct, BAND_LABEL, type Availability } from "@/lib/domain/availability"
import { AvailabilityBar, toneForBand } from "./availability-bar"
import { Pill } from "./pill"

type AvailabilityDetailProps = {
  title: string
  availability: Availability
  /** Lists each project with its band, utilisation and hours. */
  showProjects?: boolean
  size?: "sm" | "lg"
}

/**
 * One availability period (today or this week) built from dash primitives: the meter bar, the
 * estimate note, and per-project rows. Every number comes from the domain Availability value.
 */
export function AvailabilityDetail({ title, availability, showProjects = false, size = "lg" }: AvailabilityDetailProps) {
  const a = availability
  const missing = a.estimateMissingCount

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-[13px] font-medium text-ink-2">{title}</h3>
        <AvailabilityBar capacityH={a.capacity} loadH={a.load} size={size} />
      </div>
      {missing > 0 ? (
        <p className="text-xs text-ink-3">
          {missing} item{missing === 1 ? "" : "s"} without an estimate counted at the project default.
        </p>
      ) : null}
      {showProjects && a.byProject.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-[10px] border border-border">
          {a.byProject.map((p) => {
            const pct = Number.isFinite(p.utilisationPct) ? `${roundPct(p.utilisationPct)}%` : "No capacity"
            return (
              <li
                key={p.key}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2.5 text-[13px]"
              >
                <span className="min-w-0 truncate text-ink">{p.label}</span>
                <span className="flex flex-wrap items-center gap-2.5">
                  <Pill tone={toneForBand(p.band)}>{BAND_LABEL[p.band]}</Pill>
                  <span className="num font-medium text-ink">{pct}</span>
                  <span className="num text-xs text-ink-3">
                    {roundHours(p.load)} h of {roundHours(p.capacity)} h
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
