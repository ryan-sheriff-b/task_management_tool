import Link from "next/link"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { NavLinks } from "./nav-links"
import { UserMenu } from "./user-menu"

// The client company name shown beside the product name.
const COMPANY_NAME = "Makoitlab"

type TopBarProps = {
  name: string
  email: string
  isSysadmin: boolean
  /** System admins and project admins see the Allocation tab. */
  canAllocate: boolean
}

/** Sticky frosted bar: brand and company on the left; navigation, theme and account on the right. */
export function TopBar({ name, email, isSysadmin, canAllocate }: TopBarProps) {
  return (
    <header className="sticky top-0 z-20 frosted border-b border-border">
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-4 px-6 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            href="/my-day"
            className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-focus/40"
          >
            <span aria-hidden="true" className="brand-mark" />
            <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">StandupHub</span>
          </Link>
          <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border" />
          <span className="truncate text-[13px] text-ink-2">{COMPANY_NAME}</span>
        </div>

        <div className="flex min-w-0 flex-wrap items-center justify-end gap-3">
          <NavLinks isSysadmin={isSysadmin} canAllocate={canAllocate} />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <UserMenu name={name} email={email} roleLabel={isSysadmin ? "System admin" : "Member"} />
          </div>
        </div>
      </div>
    </header>
  )
}
