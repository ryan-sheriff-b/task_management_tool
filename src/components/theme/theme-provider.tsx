"use client"

import type { ReactNode } from "react"
import { ThemeProvider as NextThemesProvider } from "next-themes"

// Dark is the default (warm near-black). Light is a toggle. The `.dark` class on <html> selects the tokens in globals.css.
export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem={false}
      storageKey="standuphub-theme"
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  )
}
