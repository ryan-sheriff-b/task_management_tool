"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

// A thin progress bar at the top of the window for every navigation: link clicks, GET filter
// forms, opening an item (?item=), sign-out. Server Action forms are skipped (their submit button
// shows its own spinner). Done when the URL changes; a safety timeout hides it if nothing happens.
// Client-only, so server responses and status codes are unchanged.

const SAFETY_TIMEOUT_MS = 15_000;

function isPlainLeftClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const url = `${pathname}?${searchParams.toString()}`;
  // The URL the navigation started from; the bar shows while we are still on it.
  const [startedAt, setStartedAt] = useState<string | null>(null);

  useEffect(() => {
    function start() {
      // Same shape as `url` above, read at click time.
      const params = new URLSearchParams(window.location.search).toString();
      setStartedAt(`${window.location.pathname}?${params}`);
    }

    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || !isPlainLeftClick(event)) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const next = new URL(anchor.href, window.location.href);
      if (next.origin !== window.location.origin) return;
      const current = new URL(window.location.href);
      // Same page (only the #hash differs) is not a navigation.
      if (next.pathname === current.pathname && next.search === current.search) return;
      start();
    }

    function onSubmit(event: SubmitEvent) {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      // React Server Action forms carry a javascript: action; their button shows a spinner instead.
      const action = form.getAttribute("action") ?? "";
      if (action.startsWith("javascript:")) return;
      if ((form.getAttribute("method") ?? "get").toLowerCase() === "get") {
        // A GET form that resolves to the current URL (filters unchanged) is not a navigation.
        const target = new URL(form.action || window.location.href, window.location.href);
        const fields = new URLSearchParams();
        for (const [key, value] of new FormData(form, event.submitter)) {
          if (typeof value === "string") fields.append(key, value);
        }
        target.search = fields.toString();
        if (target.pathname === window.location.pathname && target.search === window.location.search) return;
      }
      // Plain GET filters and POST routes such as /auth/signout navigate the page.
      start();
    }

    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, []);

  const active = startedAt !== null && startedAt === url;

  // Safety net: a cancelled or failed navigation must not leave the bar running forever.
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setStartedAt(null), SAFETY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [active]);

  return (
    <div
      aria-hidden={!active}
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5 overflow-hidden"
    >
      {active ? (
        <>
          <div className="nav-progress h-full bg-focus" />
          <span role="status" className="sr-only">
            Loading…
          </span>
        </>
      ) : null}
    </div>
  );
}
