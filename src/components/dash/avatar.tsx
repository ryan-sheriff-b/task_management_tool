import { cn } from "@/lib/utils"

export type AvatarSize = "sm" | "md" | "lg"

const SIZE_CLASS: Record<AvatarSize, string> = {
  sm: "size-[26px] text-[10px]",
  md: "size-8 text-[11px]",
  lg: "size-11 text-sm",
}

/** Initials for a name: first and last word ("Arun Kumar" -> "AK", "Arun" -> "A"). */
export function initialsFor(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return "?"
  const first = words[0][0] ?? ""
  const last = words.length > 1 ? (words[words.length - 1][0] ?? "") : ""
  return (first + last).toUpperCase()
}

type AvatarProps = {
  name: string
  size?: AvatarSize
  className?: string
}

/** Initials in a circle with a 2px ring in the card colour, so overlapping avatars separate cleanly. */
export function Avatar({ name, size = "md", className }: AvatarProps) {
  return (
    <span
      role="img"
      aria-label={name}
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full bg-control-hover font-semibold tracking-[0.02em] text-ink-2 ring-2 ring-card",
        SIZE_CLASS[size],
        className,
      )}
    >
      <span aria-hidden="true">{initialsFor(name)}</span>
    </span>
  )
}

type AvatarStackProps = {
  names: string[]
  max?: number
  size?: AvatarSize
  className?: string
}

/** Overlapping avatars (-8px) with a "+n" overflow chip. */
export function AvatarStack({ names, max = 4, size = "sm", className }: AvatarStackProps) {
  const shown = names.slice(0, max)
  const rest = names.length - shown.length
  return (
    <div className={cn("inline-flex items-center", className)}>
      {shown.map((name, index) => (
        <Avatar key={`${name}-${index}`} name={name} size={size} className={index > 0 ? "-ml-2" : undefined} />
      ))}
      {rest > 0 ? (
        <span
          aria-label={`${rest} more`}
          className={cn(
            "-ml-2 inline-grid shrink-0 place-items-center rounded-full bg-control font-medium text-ink-3 ring-2 ring-card",
            SIZE_CLASS[size],
          )}
        >
          <span aria-hidden="true">+{rest}</span>
        </span>
      ) : null}
    </div>
  )
}
