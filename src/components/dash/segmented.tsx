import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type SegmentedItem = {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  /** Renders a link (with aria-current when active). Omit for a button. */
  href?: string;
  active: boolean;
  disabled?: boolean;
};

/**
 * Segmented control. Items with `href` are links; items without are buttons with aria-pressed.
 * Server-compatible: buttons have no click handler here, so wire them from a client component.
 */
export function Segmented({
  items,
  label,
  className,
  renderLinkAddon,
  scroll = false,
}: {
  items: SegmentedItem[];
  label: string;
  className?: string;
  /** Extra content rendered inside each link (client callers only), e.g. a pending indicator. */
  renderLinkAddon?: (item: SegmentedItem) => ReactNode;
  /** One row that scrolls sideways when it does not fit (main navigation on phones). Default: wrap. */
  scroll?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "inline-flex max-w-full items-center gap-0.5 rounded-[10px] border border-border bg-control p-[3px]",
        scroll ? "flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" : "flex-wrap",
        className,
      )}
    >
      {items.map((item) => {
        const classes = cn(
          "inline-flex items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 py-1.5 text-xs font-medium text-ink-2 transition-colors hover:bg-control-hover hover:text-ink disabled:pointer-events-none disabled:opacity-50",
          item.active &&
            "bg-card text-ink shadow-[inset_0_0_0_1px_var(--border-hover)]",
        );
        const content = (
          <>
            {item.icon ? (
              <span
                aria-hidden="true"
                className="inline-flex shrink-0 [&>svg]:size-3.5"
              >
                {item.icon}
              </span>
            ) : null}
            {item.label}
          </>
        );
        return item.href ? (
          <Link
            key={item.key}
            href={item.href}
            aria-current={item.active ? "page" : undefined}
            className={classes}
          >
            {content}
            {renderLinkAddon ? renderLinkAddon(item) : null}
          </Link>
        ) : (
          <button
            key={item.key}
            type="button"
            aria-pressed={item.active}
            disabled={item.disabled}
            className={classes}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
