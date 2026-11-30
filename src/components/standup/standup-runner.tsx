"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatDuration, standupSummary, type SummaryMember } from "@/lib/domain/summary";
import { endStandup, saveStandupProgress, type StandupProgress } from "@/app/(app)/teams/[teamId]/standup/actions";

// S3 Standup Mode (FR-STD-01..05, 07): one member card at a time, total and per-person timers,
// attendance, parking lot, End → plain-text summary + Copy. Progress is saved while running
// (block 6 session persistence) and restored on reload.

export type StandupCard = {
  userId: string;
  name: string;
  status: SummaryMember["status"];
  yesterday: string;
  blockersText: string;
  todayItems: { id: string; key: string; title: string }[];
  /** Picked items on projects the viewer cannot see (counted, not named). */
  hiddenTodayCount: number;
  openItems: { id: string; key: string; title: string }[];
  blockers: { id: string; itemId: string; itemKey: string; description: string; ageDays: number }[];
  /** Server-rendered week availability bar. */
  availability: ReactNode;
};

export type StandupRunnerProps = {
  sessionId: string;
  teamId: string;
  teamName: string;
  date: string;
  leadName: string | null;
  timeboxMin: number;
  startedAt: string;
  endedAt: string | null;
  savedSummary: string | null;
  attendance: Record<string, boolean>;
  perPersonSecs: Record<string, number>;
  parkingLot: string[];
  canControl: boolean;
  cards: StandupCard[];
};

const STATUS_LABEL: Record<SummaryMember["status"], string> = {
  on_track: "On track",
  at_risk: "At risk",
  blocked: "Blocked",
  on_leave: "On leave",
  no_update: "No update yet",
};

const SAVE_EVERY_MS = 10_000;

export function StandupRunner(props: StandupRunnerProps) {
  if (props.endedAt || !props.canControl) {
    return <ReadOnlyStandup {...props} />;
  }
  return <LiveStandup {...props} />;
}

// ---------------------------------------------------------------------------
// Live (session creator only)
// ---------------------------------------------------------------------------
function LiveStandup(props: StandupRunnerProps) {
  const { cards, timeboxMin } = props;
  const [index, setIndex] = useState(0);
  const [attendance, setAttendance] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(cards.map((c) => [c.userId, props.attendance[c.userId] ?? true])),
  );
  const [secs, setSecs] = useState<Record<string, number>>(() =>
    Object.fromEntries(cards.map((c) => [c.userId, props.perPersonSecs[c.userId] ?? 0])),
  );
  const [parkingLot, setParkingLot] = useState<string[]>(props.parkingLot);
  const [note, setNote] = useState("");
  const [running, setRunning] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const dirty = useRef(false);

  const current = cards[index];
  const budgetSecs = cards.length > 0 ? Math.floor((timeboxMin * 60) / cards.length) : timeboxMin * 60;
  const startedMs = useMemo(() => new Date(props.startedAt).getTime(), [props.startedAt]);
  const totalSecs = Math.max(0, Math.floor((now - startedMs) / 1000));

  const progress = useCallback(
    (): StandupProgress => ({ sessionId: props.sessionId, attendance, perPersonSecs: secs, parkingLot }),
    [props.sessionId, attendance, secs, parkingLot],
  );

  // Tick: wall clock for the total, and the current speaker's timer while running.
  useEffect(() => {
    if (summary) return;
    const id = window.setInterval(() => {
      setNow(Date.now());
      if (running && current && attendance[current.userId] !== false) {
        setSecs((s) => ({ ...s, [current.userId]: (s[current.userId] ?? 0) + 1 }));
        dirty.current = true;
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, current, attendance, summary]);

  const save = useCallback(async () => {
    dirty.current = false;
    const result = await saveStandupProgress(progress());
    setSaveError(result && !result.ok ? result.error : null);
  }, [progress]);

  // Periodic save of timers.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);
  useEffect(() => {
    if (summary) return;
    const id = window.setInterval(() => {
      if (dirty.current) void saveRef.current();
    }, SAVE_EVERY_MS);
    return () => window.clearInterval(id);
  }, [summary]);

  // Debounced save after attendance or parking-lot changes.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const id = window.setTimeout(() => void saveRef.current(), 800);
    return () => window.clearTimeout(id);
  }, [attendance, parkingLot]);

  function addNote() {
    const text = note.trim();
    if (!text) return;
    setParkingLot((p) => [...p, text.slice(0, 500)]);
    setNote("");
  }

  async function end() {
    setEnding(true);
    const text = standupSummary({
      teamName: props.teamName,
      date: props.date,
      leadName: props.leadName,
      timeboxMin,
      perPersonBudgetSecs: budgetSecs,
      totalSecs,
      members: cards.map((c) => ({
        name: c.name,
        present: attendance[c.userId] !== false,
        status: c.status,
        todayItems: [
          ...c.todayItems.map((i) => `${i.key} ${i.title}`),
          ...(c.hiddenTodayCount > 0 ? [`${c.hiddenTodayCount} item(s) on other projects`] : []),
        ],
        blockers: c.blockers.map((b) => ({ description: `${b.itemKey}: ${b.description}`, ageDays: b.ageDays })),
        spokeSecs: secs[c.userId] ?? 0,
      })),
      parkingLot,
    });
    const result = await endStandup(progress(), text);
    setEnding(false);
    if (result && !result.ok) {
      setSaveError(result.error);
      return;
    }
    setRunning(false);
    setSummary(text);
  }

  if (summary) {
    return <SummaryView summary={summary} teamId={props.teamId} />;
  }

  const totalOver = totalSecs > timeboxMin * 60;
  const personSecs = current ? (secs[current.userId] ?? 0) : 0;
  const personOver = personSecs > budgetSecs;

  return (
    <div className="present flex flex-col gap-8 text-xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Timer label="Total" secs={totalSecs} limitSecs={timeboxMin * 60} over={totalOver} />
        {current ? <Timer label={`${current.name}`} secs={personSecs} limitSecs={budgetSecs} over={personOver} /> : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-12 px-5 text-lg" onClick={() => setRunning((r) => !r)}>
            {running ? "Pause timer" : "Resume timer"}
          </Button>
          <Button variant="destructive" className="h-12 px-5 text-lg" disabled={ending} onClick={() => void end()}>
            {ending ? "Ending…" : "End standup"}
          </Button>
        </div>
      </div>
      {saveError ? (
        <p role="alert" className="text-lg text-destructive">
          {saveError}
        </p>
      ) : null}

      {cards.length === 0 ? (
        <p className="text-2xl text-muted-foreground">No members in this standup.</p>
      ) : (
        <>
          <nav aria-label="Members" className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              className="h-12 px-5 text-lg"
              disabled={index === 0}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
            >
              ← Previous
            </Button>
            <span className="text-xl">
              {index + 1} of {cards.length}
            </span>
            <Button
              className="h-12 px-5 text-lg"
              disabled={index === cards.length - 1}
              onClick={() => setIndex((i) => Math.min(cards.length - 1, i + 1))}
            >
              Next →
            </Button>
          </nav>

          <MemberCard
            card={current}
            present={attendance[current.userId] !== false}
            onTogglePresent={() => setAttendance((a) => ({ ...a, [current.userId]: a[current.userId] === false }))}
          />

          <ol className="flex flex-wrap gap-2 text-base" aria-label="Running order">
            {cards.map((c, i) => (
              <li key={c.userId}>
                <button
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-current={i === index ? "step" : undefined}
                  className={cn(
                    "rounded-full border px-3 py-1",
                    i === index && "bg-primary text-primary-foreground",
                    attendance[c.userId] === false && "line-through opacity-60",
                  )}
                >
                  {c.name} · {formatDuration(secs[c.userId] ?? 0)}
                  {attendance[c.userId] === false ? " (absent)" : ""}
                </button>
              </li>
            ))}
          </ol>
        </>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold">Parking lot</h2>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addNote();
          }}
        >
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            aria-label="Parking-lot note"
            placeholder="Topic to discuss after the standup"
            className="h-12 min-w-64 flex-1 text-lg"
          />
          <Button type="submit" variant="outline" className="h-12 px-5 text-lg">
            Add note
          </Button>
        </form>
        {parkingLot.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {parkingLot.map((p, i) => (
              <li key={`${i}-${p}`} className="flex items-center justify-between gap-2 rounded-lg border p-3">
                <span>{p}</span>
                <Button
                  variant="ghost"
                  className="h-10 text-base"
                  onClick={() => setParkingLot((list) => list.filter((_, j) => j !== i))}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}

function Timer({ label, secs, limitSecs, over }: { label: string; secs: number; limitSecs: number; over: boolean }) {
  return (
    <div className={cn("flex flex-col rounded-lg border px-4 py-2", over && "border-destructive bg-destructive/5")}>
      <span className="text-base text-muted-foreground">{label}</span>
      <span className={cn("font-mono text-4xl font-semibold tabular-nums", over && "text-destructive")} aria-live="off">
        {formatDuration(secs)} <span className="text-xl text-muted-foreground">/ {formatDuration(limitSecs)}</span>
      </span>
      {over ? <span className="text-lg font-semibold text-destructive">Over time</span> : null}
    </div>
  );
}

function MemberCard({
  card,
  present,
  onTogglePresent,
}: {
  card: StandupCard;
  present: boolean;
  onTogglePresent?: () => void;
}) {
  return (
    <article aria-label={`Update from ${card.name}`} className="flex flex-col gap-5 rounded-xl border p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-4xl font-semibold tracking-tight">{card.name}</h2>
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant={card.status === "blocked" || card.status === "at_risk" ? "destructive" : "secondary"} className="h-auto py-1 text-lg">
            {STATUS_LABEL[card.status]}
          </Badge>
          {onTogglePresent ? (
            <label className="flex items-center gap-2 text-xl">
              <input type="checkbox" checked={present} onChange={onTogglePresent} className="size-6" />
              Present
            </label>
          ) : (
            <span className="text-xl">{present ? "Present" : "Absent"}</span>
          )}
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="flex flex-col gap-2">
          <h3 className="text-xl font-semibold text-muted-foreground">Yesterday</h3>
          <p className="whitespace-pre-wrap text-2xl">{card.yesterday || "–"}</p>
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="text-xl font-semibold text-muted-foreground">Today</h3>
          {card.todayItems.length === 0 && card.hiddenTodayCount === 0 ? (
            <p className="text-2xl">–</p>
          ) : (
            <ul className="flex flex-col gap-1 text-2xl">
              {card.todayItems.map((i) => (
                <li key={i.id}>
                  <Link href={`?item=${i.id}`} scroll={false} className="underline-offset-4 hover:underline">
                    <span className="font-mono">{i.key}</span> {i.title}
                  </Link>
                </li>
              ))}
              {card.hiddenTodayCount > 0 ? (
                <li className="text-muted-foreground">{card.hiddenTodayCount} item(s) on projects you are not in</li>
              ) : null}
            </ul>
          )}
        </section>
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="text-xl font-semibold text-muted-foreground">Blockers</h3>
        {card.blockersText ? <p className="whitespace-pre-wrap text-2xl">{card.blockersText}</p> : null}
        {card.blockers.length === 0 && !card.blockersText ? <p className="text-2xl">None</p> : null}
        <ul className="flex flex-col gap-1 text-2xl">
          {card.blockers.map((b) => (
            <li key={b.id}>
              <Link href={`?item=${b.itemId}`} scroll={false} className="underline-offset-4 hover:underline">
                <span className="font-mono">{b.itemKey}</span>
              </Link>{" "}
              {b.description}{" "}
              <span className={b.ageDays >= 1 ? "font-semibold text-destructive" : "text-muted-foreground"}>
                ({b.ageDays >= 1 ? "Overdue blocker · " : ""}
                {b.ageDays} working day{b.ageDays === 1 ? "" : "s"})
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-2">{card.availability}</section>

      {card.openItems.length > 0 ? (
        <details className="text-lg">
          <summary className="cursor-pointer">Open items ({card.openItems.length}) – open one to raise a blocker or update it</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {card.openItems.map((i) => (
              <li key={i.id}>
                <Link href={`?item=${i.id}`} scroll={false} className="underline-offset-4 hover:underline">
                  <span className="font-mono">{i.key}</span> {i.title}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </article>
  );
}

// ---------------------------------------------------------------------------
// Read-only: ended sessions, or viewers who did not start the session
// ---------------------------------------------------------------------------
function ReadOnlyStandup(props: StandupRunnerProps) {
  if (props.endedAt) {
    return props.savedSummary ? (
      <SummaryView summary={props.savedSummary} teamId={props.teamId} />
    ) : (
      <p className="text-xl text-muted-foreground">This standup has ended. No summary was saved.</p>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <p className="text-xl text-muted-foreground">
        This standup is in progress. Only the person who started it can run it; you are seeing a read-only view.
      </p>
      {props.cards.map((c) => (
        <MemberCard key={c.userId} card={c} present={props.attendance[c.userId] !== false} />
      ))}
    </div>
  );
}

function SummaryView({ summary, teamId }: { summary: string; teamId: string }) {
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  }
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-3xl font-semibold tracking-tight">Summary</h2>
      <pre className="whitespace-pre-wrap rounded-lg border bg-muted/40 p-4 font-mono text-base">{summary}</pre>
      <div className="flex flex-wrap items-center gap-3">
        <Button className="h-12 px-5 text-lg" onClick={() => void copy()}>
          Copy summary
        </Button>
        <span role="status" className="text-lg text-muted-foreground">
          {copied === "done" ? "Copied." : copied === "failed" ? "Copy failed – select the text and copy it." : ""}
        </span>
        <Link href={`/teams/${teamId}/board`} className="text-lg underline-offset-4 hover:underline">
          Back to the Team Board
        </Link>
      </div>
    </section>
  );
}
