"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { Loader2 } from "lucide-react";
import {
  PageSkeleton,
  type SkeletonVariant,
} from "@/components/shell/page-skeletons";

// Client-side loading state for the main tabs. We deliberately do NOT use loading.tsx: it would
// wrap pages in Suspense and start streaming with HTTP 200 before forbidden()/notFound() run,
// so a forbidden page would no longer return 403 (see app/(app)/layout.tsx). Instead the clicked
// tab reports its pending state (useLinkStatus) and the main area shows a matching skeleton
// until the new page arrives. Server responses and status codes are unchanged.

type PendingState = {
  pending: SkeletonVariant | null;
  setPending: (variant: SkeletonVariant | null) => void;
};

const PendingContext = createContext<PendingState>({
  pending: null,
  setPending: () => {},
});

export function NavigationPendingProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [started, setStarted] = useState<{
    variant: SkeletonVariant;
    fromPath: string;
  } | null>(null);
  const pathname = usePathname();

  // Pending only while we are still on the page the navigation started from: any new pathname
  // (completed, redirected or forbidden) ends it without an extra state update.
  const pending =
    started && started.fromPath === pathname ? started.variant : null;
  const value = useMemo<PendingState>(
    () => ({
      pending,
      setPending: (variant) =>
        setStarted(variant ? { variant, fromPath: pathname } : null),
    }),
    [pending, pathname],
  );

  return (
    <PendingContext.Provider value={value}>{children}</PendingContext.Provider>
  );
}

/** Place inside a <Link>. Reports that link's pending navigation and shows a small spinner. */
export function LinkPendingReporter({ variant }: { variant: SkeletonVariant }) {
  const { pending } = useLinkStatus();
  const { setPending } = useContext(PendingContext);

  // Report both edges: a cancelled navigation (pending → false on the same page) clears the skeleton.
  useEffect(() => {
    setPending(pending ? variant : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setPending changes with pathname; only the link's own state matters here.
  }, [pending, variant]);

  return pending ? (
    <Loader2
      aria-hidden="true"
      className="size-3 shrink-0 animate-spin text-ink-3 motion-reduce:animate-none"
    />
  ) : null;
}

/** Main content: the current page, or the destination's skeleton while a tab switch is pending. */
export function PendingMain({ children }: { children: ReactNode }) {
  const { pending } = useContext(PendingContext);
  if (!pending) return <>{children}</>;
  return (
    <div aria-busy="true" className="flex flex-col gap-6">
      <span role="status" className="sr-only">
        Loading…
      </span>
      <PageSkeleton variant={pending} />
    </div>
  );
}
