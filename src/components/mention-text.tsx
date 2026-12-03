import Link from "next/link";
import { splitMentions } from "@/lib/domain/mentions";
import type { ItemStatus } from "@/lib/domain/stages";
import { cn } from "@/lib/utils";

export type MentionTarget = { id: string; title: string; status: ItemStatus };

/**
 * Shows update text with "@KEY" mentions as links that open the task's side panel (`?item=`).
 * Mentions of tasks the viewer cannot see (or that no longer exist) stay plain text.
 */
export function MentionText({
  text,
  targets,
  itemHref,
  className,
}: {
  text: string;
  targets: ReadonlyMap<string, MentionTarget> | Record<string, MentionTarget>;
  itemHref: (id: string) => string;
  className?: string;
}) {
  const lookup = (key: string) => (targets instanceof Map ? targets.get(key) : (targets as Record<string, MentionTarget>)[key]);
  return (
    <p className={cn("whitespace-pre-wrap break-words", className)}>
      {splitMentions(text).map((part, i) => {
        if (part.kind === "text") return <span key={i}>{part.text}</span>;
        const target = lookup(part.key);
        if (!target) return <span key={i}>{part.raw}</span>;
        return (
          <Link
            key={i}
            href={itemHref(target.id)}
            scroll={false}
            title={`${part.key} ${target.title}`}
            className={cn(
              "mx-px inline-flex items-baseline rounded-[5px] px-1 font-mono text-[0.9em] font-semibold text-focus",
              "bg-[color-mix(in_srgb,var(--focus)_10%,transparent)] underline-offset-2 hover:underline",
              target.status === "done" && "line-through decoration-1",
            )}
          >
            @{part.key}
          </Link>
        );
      })}
    </p>
  );
}
