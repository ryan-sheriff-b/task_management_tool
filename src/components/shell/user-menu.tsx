"use client"

import { LogOut } from "lucide-react"
import { Avatar } from "@/components/dash/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

const SIGN_OUT_FORM_ID = "sign-out-form"

type UserMenuProps = {
  name: string
  email: string
  roleLabel: string
}

/**
 * Avatar trigger with the account header and Sign out. Sign out is a real POST form
 * (/auth/signout), so it works without JavaScript and cannot be triggered by a cross-site GET.
 */
export function UserMenu({ name, email, roleLabel }: UserMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Account menu for ${name}`}
        className="inline-grid shrink-0 place-items-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-focus/40"
      >
        <Avatar name={name} size="md" />
      </DropdownMenuTrigger>
      <form id={SIGN_OUT_FORM_ID} action="/auth/signout" method="post" hidden />
      <DropdownMenuContent align="end" sideOffset={8} className="w-64 p-1.5">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-3 px-2 py-2.5">
            <Avatar name={name} size="lg" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-sm font-semibold text-ink">{name}</span>
              <span className="truncate text-xs font-normal text-ink-3">{email}</span>
              <span className="text-xs font-normal text-ink-2">{roleLabel}</span>
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<button type="submit" form={SIGN_OUT_FORM_ID} />} className="text-[13px] text-ink">
          <LogOut aria-hidden="true" className="text-ink-3" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
