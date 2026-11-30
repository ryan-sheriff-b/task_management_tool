import { cn } from "@/lib/utils";
import { BAND_LABEL, roundHours, roundPct, type Availability, type Band } from "@/lib/domain/availability";

// Availability bar (FR-AVL-01/02). Every band colour is paired with a text label (CLAUDE.md).

const BAND_CLASS: Record<Band, string> = {
  free: "bg-sky-500",
  optimal: "bg-emerald-600",
  stretched: "bg-amber-500",
  over: "bg-red-600",
};

const BAND_TEXT_CLASS: Record<Band, string> = {
  free: "text-sky-800 dark:text-sky-300",
  optimal: "text-emerald-800 dark:text-emerald-300",
  stretched: "text-amber-800 dark:text-amber-300",
  over: "text-red-700 dark:text-red-300",
};

export function pctLabel(utilisationPct: number): string {
  return Number.isFinite(utilisationPct) ? `${roundPct(utilisationPct)}%` : "No capacity";
}

export function BandLabel({ band, className }: { band: Band; className?: string }) {
  return <span className={cn("font-semibold", BAND_TEXT_CLASS[band], className)}>{BAND_LABEL[band]}</span>;
}

export function AvailabilityBar({
  title,
  availability,
  showProjects = false,
  compact = false,
}: {
  title: string;
  availability: Availability;
  showProjects?: boolean;
  compact?: boolean;
}) {
  const { band, utilisationPct, capacity, load, free } = availability;
  const width = Number.isFinite(utilisationPct) ? Math.min(utilisationPct, 150) / 1.5 : 100;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className={cn("font-medium", compact ? "text-base" : "text-lg")}>{title}</span>
        <span className={compact ? "text-base" : "text-lg"}>
          <BandLabel band={band} /> · {pctLabel(utilisationPct)} · {roundHours(load)} h of {roundHours(capacity)} h ·{" "}
          {free >= 0 ? `${roundHours(free)} h free` : `${roundHours(-free)} h over`}
        </span>
      </div>
      <div
        role="img"
        aria-label={`${title}: ${BAND_LABEL[band]}, ${pctLabel(utilisationPct)} used`}
        className="relative h-3 w-full overflow-hidden rounded-full bg-muted"
      >
        <div className={cn("h-full rounded-full", BAND_CLASS[band])} style={{ width: `${width}%` }} />
        {/* 100% marker (two thirds of the track, since the track shows up to 150%) */}
        <div className="absolute inset-y-0 left-2/3 w-0.5 bg-foreground/60" aria-hidden />
      </div>
      {availability.estimateMissingCount > 0 ? (
        <p className="text-sm text-muted-foreground">
          {availability.estimateMissingCount} item{availability.estimateMissingCount === 1 ? "" : "s"} without an estimate
          counted at the project default.
        </p>
      ) : null}
      {showProjects && availability.byProject.length > 0 ? (
        <ul className="flex flex-col gap-1 text-base">
          {availability.byProject.map((p) => (
            <li key={p.key} className="flex flex-wrap justify-between gap-2">
              <span>{p.label}</span>
              <span>
                <BandLabel band={p.band} /> · {pctLabel(p.utilisationPct)} · {roundHours(p.load)} h of{" "}
                {roundHours(p.capacity)} h
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
