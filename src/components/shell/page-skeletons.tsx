import { cn } from "@/lib/utils";

// Skeletons shaped like each main page, shown while a tab switch is pending.
// Decorative only (aria-hidden); the wrapper announces "Loading…" to screen readers.

export type SkeletonVariant = "my-day" | "board" | "timesheet" | "blockers" | "projects" | "admin";

function Bone({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-md bg-control motion-reduce:animate-none",
        className,
      )}
    />
  );
}

function Surface({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("surface flex flex-col gap-4 p-6", className)}>
      {children}
    </div>
  );
}

function Header() {
  return (
    <div className="flex flex-col gap-2">
      <Bone className="h-3 w-24" />
      <Bone className="h-7 w-56" />
      <Bone className="h-3.5 w-80 max-w-full" />
    </div>
  );
}

function TableRows({ rows = 6, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <Surface className="gap-0 p-0">
      <div className="flex gap-6 border-b border-border px-6 py-4">
        {Array.from({ length: cols }, (_, i) => (
          <Bone key={i} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div
          key={r}
          className="flex items-center gap-6 border-b border-border px-6 py-4 last:border-b-0"
        >
          {Array.from({ length: cols }, (_, c) => (
            <Bone key={c} className={cn("h-4 flex-1", c === 0 && "flex-[2]")} />
          ))}
        </div>
      ))}
    </Surface>
  );
}

function Bar() {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-between">
        <Bone className="h-3.5 w-24" />
        <Bone className="h-3.5 w-40" />
      </div>
      <Bone className="h-2.5 w-full rounded-full" />
    </div>
  );
}

function MyDaySkeleton() {
  return (
    <>
      <Header />
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Surface>
          <Bone className="h-5 w-40" />
          <Bone className="h-20 w-full" />
          <div className="flex flex-col gap-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Bone key={i} className="h-5 w-3/4" />
            ))}
          </div>
          <Bone className="h-9 w-32" />
        </Surface>
        <Surface>
          <Bone className="h-5 w-32" />
          <Bar />
          <Bar />
        </Surface>
      </div>
      <Surface>
        <Bone className="h-5 w-28" />
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex items-center justify-between gap-4">
            <div className="flex flex-1 flex-col gap-2">
              <Bone className="h-4 w-2/3" />
              <Bone className="h-3 w-1/2" />
            </div>
            <Bone className="h-8 w-24" />
          </div>
        ))}
      </Surface>
    </>
  );
}

function StatTiles({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <Surface key={i} className="gap-2 px-4 py-3.5">
          <Bone className="h-3 w-20" />
          <Bone className="h-6 w-12" />
          <Bone className="h-3 w-28" />
        </Surface>
      ))}
    </div>
  );
}

export function PageSkeleton({ variant }: { variant: SkeletonVariant }) {
  return (
    <div aria-hidden="true" className="flex flex-col gap-6">
      {variant === "my-day" ? (
        <MyDaySkeleton />
      ) : variant === "timesheet" ? (
        <>
          <Header />
          <TableRows rows={8} cols={6} />
        </>
      ) : variant === "admin" || variant === "blockers" || variant === "board" ? (
        <>
          <Header />
          <StatTiles />
          <TableRows rows={8} cols={4} />
        </>
      ) : (
        <>
          <Header />
          <TableRows
            rows={6}
            cols={3}
          />
        </>
      )}
    </div>
  );
}
