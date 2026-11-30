import Link from "next/link";
import { cn } from "@/lib/utils";

// Project screen tabs (S4). Plain links driven by `?tab=`, so they work without client JS and
// keep the URL shareable. Switching tabs drops `item` and the item filters on purpose.

export const PROJECT_TABS = [
  { key: "items", label: "Work items" },
  { key: "members", label: "Members & allocation" },
  { key: "leave", label: "Leave & non-project time" },
  { key: "settings", label: "Settings" },
] as const;

export type ProjectTab = (typeof PROJECT_TABS)[number]["key"];

export function parseProjectTab(value: string | undefined): ProjectTab {
  return PROJECT_TABS.some((t) => t.key === value) ? (value as ProjectTab) : "items";
}

export function ProjectTabs({ active }: { active: ProjectTab }) {
  return (
    <nav aria-label="Project sections" className="border-b border-border">
      <ul className="-mb-px flex flex-wrap gap-1">
        {PROJECT_TABS.map((tab) => {
          const isActive = tab.key === active;
          return (
            <li key={tab.key}>
              <Link
                href={tab.key === "items" ? "?" : `?tab=${tab.key}`}
                scroll={false}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "inline-flex items-center border-b-2 px-3.5 py-2.5 text-[13px] font-medium transition-colors",
                  isActive
                    ? "border-focus text-ink"
                    : "border-transparent text-ink-3 hover:border-border-hover hover:text-ink",
                )}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
