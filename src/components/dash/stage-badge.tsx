import { Tag, type Tone } from "./pill"

export type StageNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

export const STAGES: readonly { n: StageNumber; name: string; tone: Tone }[] = [
  { n: 1, name: "Backlog", tone: "muted" },
  { n: 2, name: "Requirements", tone: "info" },
  { n: 3, name: "Design", tone: "info" },
  { n: 4, name: "Development", tone: "info" },
  { n: 5, name: "Code review", tone: "info" },
  { n: 6, name: "QA / Testing", tone: "info" },
  { n: 7, name: "UAT", tone: "info" },
  { n: 8, name: "Done", tone: "good" },
] as const

/** SDLC stage as a tagged label, e.g. "4 · Development". Tone follows the stage, text carries the meaning. */
export function StageBadge({ stage }: { stage: StageNumber }) {
  const meta = STAGES.find((s) => s.n === stage)
  if (!meta) return null
  return (
    <Tag tone={meta.tone}>
      {meta.n} · {meta.name}
    </Tag>
  )
}
