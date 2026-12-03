"use client";

import { usePathname } from "next/navigation";
import { OctagonAlert, FolderKanban, LayoutDashboard, LayoutGrid, ShieldCheck, Timer } from "lucide-react";
import { Segmented, type SegmentedItem } from "@/components/dash/segmented";
import { LinkPendingReporter } from "@/components/shell/navigation-pending";
import type { SkeletonVariant } from "@/components/shell/page-skeletons";

const LINKS = [
  {
    key: "my-day",
    label: "My Day",
    href: "/my-day",
    icon: <LayoutDashboard />,
  },
  { key: "board", label: "Team Board", href: "/board", icon: <LayoutGrid /> },
  { key: "timesheet", label: "Timesheet", href: "/timesheet", icon: <Timer /> },
  {
    key: "blockers",
    label: "Blockers",
    href: "/blockers",
    icon: <OctagonAlert />,
  },
  {
    key: "projects",
    label: "Projects",
    href: "/projects",
    icon: <FolderKanban />,
  },
  {
    key: "admin",
    label: "Admin",
    href: "/admin",
    icon: <ShieldCheck />,
    sysadminOnly: true,
  },
] as const;

/** Main navigation. The active item follows the pathname (and stays active on nested routes). */
export function NavLinks({ isSysadmin }: { isSysadmin: boolean }) {
  const pathname = usePathname();

  const items: SegmentedItem[] = LINKS.filter(
    (link) => !("sysadminOnly" in link) || isSysadmin,
  ).map((link) => ({
    key: link.key,
    label: link.label,
    icon: link.icon,
    href: link.href,
    active: pathname === link.href || pathname.startsWith(`${link.href}/`),
  }));

  return (
    <nav aria-label="Main" className="min-w-0 max-w-full">
      <Segmented
        items={items}
        label="Main navigation"
        scroll
        renderLinkAddon={(item) =>
          // Show on every tab except the exact page you are on (so /projects/<id> → Projects works).
          pathname === item.href ? null : (
            <LinkPendingReporter variant={item.key as SkeletonVariant} />
          )
        }
      />
    </nav>
  );
}
