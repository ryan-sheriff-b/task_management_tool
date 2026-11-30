"use client"

import { useSyncExternalStore } from "react"
import { useTheme } from "next-themes"
import { Moon, Sun } from "lucide-react"
import { cn } from "@/lib/utils"

const noopSubscribe = () => () => {}

/**
 * Icon button that flips between light and dark. Renders the same markup on the server and on
 * the first client render (theme is unknown until mount), so there is no hydration mismatch.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const mounted = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  )
  const { resolvedTheme, setTheme } = useTheme()

  const isLight = mounted && resolvedTheme === "light"
  const target = isLight ? "dark" : "light"

  return (
    <button
      type="button"
      onClick={() => setTheme(target)}
      aria-label={`Switch to ${target} theme`}
      title={`Switch to ${target} theme`}
      className={cn(
        "inline-grid size-[34px] shrink-0 place-items-center rounded-[10px] border border-border bg-control text-ink-2 transition-colors hover:border-border-hover hover:bg-control-hover hover:text-ink",
        className,
      )}
    >
      {mounted ? (
        isLight ? (
          <Moon className="size-4" aria-hidden="true" />
        ) : (
          <Sun className="size-4" aria-hidden="true" />
        )
      ) : (
        <span className="size-4" aria-hidden="true" />
      )}
    </button>
  )
}
