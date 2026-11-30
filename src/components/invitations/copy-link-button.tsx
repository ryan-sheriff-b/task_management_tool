"use client";

import { useEffect, useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

type CopyState = "idle" | "copied" | "failed";

/** Copies an invitation link. Shows "Copied" for two seconds, or a hint when the browser refuses. */
export function CopyLinkButton({ url, size = "default" }: { url: string; size?: "default" | "sm" }) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <span className="inline-flex items-center gap-2">
      <Button type="button" variant="outline" size={size} onClick={copy}>
        {state === "copied" ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
        {state === "copied" ? "Copied" : "Copy link"}
      </Button>
      <span role="status" aria-live="polite" className="text-xs text-ink-3">
        {state === "failed" ? "Copy failed. Select the link and copy it." : null}
      </span>
    </span>
  );
}
