import { Tag, type Tone } from "./pill"
import type { ItemStatus } from "@/lib/domain/stages"

/** Phase number 1–7. 8 is the retired "Done" stage, which only appears in old history. */
export type StageNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7

export const STAGES: readonly { n: StageNumber; name: string; tone: Tone }[] = [
  { n: 1, name: "Backlog", tone: "muted" },
  { n: 2, name: "Requirements", tone: "info" },
  { n: 3, name: "Design", tone: "info" },
  { n: 4, name: "Development", tone: "info" },
  { n: 5, name: "Code review", tone: "info" },
  { n: 6, name: "QA / Testing", tone: "info" },
  { n: 7, name: "UAT", tone: "info" },
] as const

/** Phase as a tagged label, e.g. "4 · Development". Tone follows the phase, text carries the meaning. */
export function StageBadge({ stage }: { stage: number }) {
  if (stage === 8) return <Tag tone="good">Done (old stage)</Tag>
  const meta = STAGES.find((s) => s.n === stage)
  if (!meta) return null
  return (
    <Tag tone={meta.tone}>
      {meta.n} · {meta.name}
    </Tag>
  )
}

export const STATUS_META: Record<ItemStatus, { name: string; tone: Tone }> = {
  todo: { name: "To do", tone: "neutral" },
  in_progress: { name: "In progress", tone: "info" },
  done: { name: "Done", tone: "good" },
}

/** Task status inside its phase. Always text plus tone. */
export function StatusBadge({ status }: { status: ItemStatus }) {
  const meta = STATUS_META[status]
  return <Tag tone={meta.tone}>{meta.name}</Tag>
}
