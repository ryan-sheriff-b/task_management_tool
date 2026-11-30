"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Avatar } from "@/components/dash/avatar";
import { EmptyState } from "@/components/dash/empty-state";
import { Panel } from "@/components/dash/panel";
import { Chip, Dot, Pill, Tag, type Tone } from "@/components/dash/pill";
import { StageBadge, type StageNumber } from "@/components/dash/stage-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { formatDuration, standupSummary, type SummaryMember } from "@/lib/domain/summary";
import { endStandup, saveStandupProgress, type StandupProgress } from "@/app/(app)/teams/[teamId]/standup/actions";

// S3 Standup Mode (FR-STD-01..05, 07): one member card at a time, total and per-person timers,
// attendance, parking lot, End → plain-text summary + Copy. Progress is saved while running
// (block 6 session persistence) and restored on reload.
//
// Presentation for screen sharing: large type, a sticky timer strip, one big member card.
// Status colour tints the dot and pill only; the status text is always shown.

export type StandupCard = {
  userId: string;
  name: string;
  status: SummaryMember["status"];
  yesterday: string;
  blockersText: string;
  todayItems: { id: string; key: string; title: string; stage: StageNumber }[];
  /** Picked items on projects the viewer cannot see (counted, not named). */
  hiddenTodayCount: number;
  openItems: { id: string; key: string; title: string; stage: StageNumber }[];
  blockers: { id: string; itemId: string; itemKey: string; description: string; ageDays: number }[];
  /** Server-rendered week availability (dash AvailabilityDetail). */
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

/** Status tones (spec): On track good, At risk warning, Blocked critical, On leave muted; no update muted. */
const STATUS_TONE: Record<SummaryMember["status"], Tone> = {
  on_track: "good",
  at_risk: "warning",
  blocked: "critical",
  on_leave: "muted",
  no_update: "muted",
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
    <div className="present flex flex-col gap-6">
      <div className="sticky top-[70px] z-10 frosted flex flex-wrap items-center justify-between gap-4 rounded-[14px] border border-border p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <Timer label="Total" secs={totalSecs} limitSecs={timeboxMin * 60} over={totalOver} />
          {current ? (
            <Timer label={`${current.name}`} secs={personSecs} limitSecs={budgetSecs} over={personOver} />
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="lg" onClick={() => setRunning((r) => !r)}>
            {running ? "Pause timer" : "Resume timer"}
          </Button>
          <Button variant="destructive" size="lg" disabled={ending} onClick={() => void end()}>
            {ending ? "Ending…" : "End standup"}
          </Button>
        </div>
      </div>
      {saveError ? (
        <p role="alert" className="text-sm text-ink">
          {saveError}
        </p>
      ) : null}

      {cards.length === 0 ? (
        <Panel>
          <EmptyState headingLevel={2} title="No members in this standup." />
        </Panel>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <nav aria-label="Members" className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                size="lg"
                disabled={index === 0}
                onClick={() => setIndex((i) => Math.max(0, i - 1))}
              >
                ← Previous
              </Button>
              <span className="num min-w-20 text-center text-base font-medium text-ink">
                {index + 1} of {cards.length}
              </span>
              <Button
                size="lg"
                disabled={index === cards.length - 1}
                onClick={() => setIndex((i) => Math.min(cards.length - 1, i + 1))}
              >
                Next →
              </Button>
            </nav>

            <ol className="flex flex-wrap items-center gap-1.5" aria-label="Running order">
              {cards.map((c, i) => {
                const absent = attendance[c.userId] === false;
                return (
                  <li key={c.userId}>
                    <button
                      type="button"
                      onClick={() => setIndex(i)}
                      aria-current={i === index ? "step" : undefined}
                      className={cn(
                        "inline-flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-ink-2 transition-colors hover:bg-control-hover hover:text-ink",
                        i === index && "border-border-hover bg-control-hover text-ink",
                        absent && "line-through opacity-60",
                      )}
                    >
                      <Dot tone={STATUS_TONE[c.status]} />
                      {c.name} · <span className="num">{formatDuration(secs[c.userId] ?? 0)}</span>
                      {absent ? " (absent)" : ""}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>

          <MemberCard
            card={current}
            present={attendance[current.userId] !== false}
            onTogglePresent={() => setAttendance((a) => ({ ...a, [current.userId]: a[current.userId] === false }))}
          />
        </>
      )}

      <Panel title="Parking lot" subtitle="Topics to discuss after the standup.">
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
            className="h-10 min-w-64 flex-1 text-base"
          />
          <Button type="submit" variant="outline" size="lg">
            Add note
          </Button>
        </form>
        {parkingLot.length > 0 ? (
          <ul className="mt-4 flex flex-col divide-y divide-border overflow-hidden rounded-[10px] border border-border">
            {parkingLot.map((p, i) => (
              <li key={`${i}-${p}`} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm text-ink">
                <span className="min-w-0 break-words">{p}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-ink-2"
                  onClick={() => setParkingLot((list) => list.filter((_, j) => j !== i))}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>
    </div>
  );
}

function Timer({ label, secs, limitSecs, over }: { label: string; secs: number; limitSecs: number; over: boolean }) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1.5 rounded-[10px] border border-border bg-control px-4 py-2.5",
        over && "tone-critical tint",
      )}
    >
      <span className="label-caps truncate">{label}</span>
      <span className="num text-[28px] leading-none font-semibold tracking-[-0.01em] text-ink" aria-live="off">
        {formatDuration(secs)}{" "}
        <span className="text-base font-medium tracking-normal text-ink-3">/ {formatDuration(limitSecs)}</span>
      </span>
      {over ? (
        <span>
          <Tag tone="critical">Over time</Tag>
        </span>
      ) : null}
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
    <article aria-label={`Update from ${card.name}`} className="surface flex flex-col gap-7 p-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar name={card.name} size="lg" className="size-14 text-base" />
          <div className="flex min-w-0 flex-col items-start gap-2.5">
            <h2 className="max-w-full truncate text-[30px] leading-tight font-semibold tracking-[-0.02em] text-ink sm:text-[32px]">
              {card.name}
            </h2>
            <Pill tone={STATUS_TONE[card.status]}>{STATUS_LABEL[card.status]}</Pill>
          </div>
        </div>
        {onTogglePresent ? (
          <label className="flex cursor-pointer items-center gap-3 rounded-[10px] border border-border bg-control px-4 py-2.5 text-base font-medium text-ink transition-colors hover:border-border-hover">
            <input type="checkbox" checked={present} onChange={onTogglePresent} className="size-5 accent-(--focus)" />
            Present
          </label>
        ) : (
          <Tag tone={present ? "good" : "muted"}>{present ? "Present" : "Absent"}</Tag>
        )}
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="flex min-w-0 flex-col gap-2.5 rounded-[10px] border border-border p-5">
          <h3 className="label-caps">Yesterday</h3>
          <p className="text-xl leading-relaxed whitespace-pre-wrap text-ink">{card.yesterday || "–"}</p>
        </section>

        <section className="flex min-w-0 flex-col gap-2.5 rounded-[10px] border border-border p-5">
          <h3 className="label-caps">Today</h3>
          {card.todayItems.length === 0 && card.hiddenTodayCount === 0 ? (
            <p className="text-xl text-ink">–</p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {card.todayItems.map((i) => (
                <li key={i.id} className="flex min-w-0 flex-col items-start gap-1.5">
                  <StageBadge stage={i.stage} />
                  <Link
                    href={`?item=${i.id}`}
                    scroll={false}
                    className="flex min-w-0 items-start gap-2 text-lg leading-snug text-ink underline-offset-4 hover:underline"
                  >
                    <Chip className="mt-0.5 shrink-0 font-mono text-[11px]">{i.key}</Chip>
                    <span className="min-w-0">{i.title}</span>
                  </Link>
                </li>
              ))}
              {card.hiddenTodayCount > 0 ? (
                <li className="text-sm text-ink-3">{card.hiddenTodayCount} item(s) on projects you are not in</li>
              ) : null}
            </ul>
          )}
        </section>

        <section className="flex min-w-0 flex-col gap-2.5 rounded-[10px] border border-border p-5">
          <h3 className="label-caps">Blockers</h3>
          {card.blockersText ? <p className="text-xl leading-relaxed whitespace-pre-wrap text-ink">{card.blockersText}</p> : null}
          {card.blockers.length === 0 && !card.blockersText ? <p className="text-xl text-ink">None</p> : null}
          <ul className="flex flex-col gap-2.5">
            {card.blockers.map((b) => (
              <li key={b.id} className="flex flex-col items-start gap-1.5">
                <Tag tone={b.ageDays >= 1 ? "critical" : "muted"}>
                  {b.ageDays >= 1 ? "Overdue blocker · " : ""}
                  {b.ageDays} working day{b.ageDays === 1 ? "" : "s"}
                </Tag>
                <Link href={`?item=${b.itemId}`} scroll={false} className="text-base leading-snug text-ink underline-offset-4 hover:underline">
                  <span className="font-mono text-sm text-ink-3">{b.itemKey}</span> {b.description}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="border-t border-border pt-6">{card.availability}</section>

      {card.openItems.length > 0 ? (
        <details className="group rounded-[10px] border border-border">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-ink-2 transition-colors hover:bg-row-hover hover:text-ink">
            <span>Open items ({card.openItems.length}) – open one to raise a blocker or update it</span>
            <span aria-hidden="true" className="text-xs text-ink-3">
              Show
            </span>
          </summary>
          <ul className="flex flex-col divide-y divide-border border-t border-border">
            {card.openItems.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2.5 px-4 py-2.5">
                <StageBadge stage={i.stage} />
                <Link href={`?item=${i.id}`} scroll={false} className="flex min-w-0 items-center gap-2 text-sm text-ink underline-offset-4 hover:underline">
                  <Chip className="shrink-0 font-mono text-[11px]">{i.key}</Chip>
                  <span className="min-w-0">{i.title}</span>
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
      <Panel>
        <EmptyState headingLevel={2} title="This standup has ended." body="No summary was saved." />
      </Panel>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-ink-2">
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
    <Panel
      title="Summary"
      subtitle="Plain text, ready to paste into your team channel."
      actions={
        <Link
          href={`/teams/${teamId}/board`}
          className="text-xs font-medium text-ink-2 underline-offset-4 hover:text-ink hover:underline"
        >
          Back to the Team Board
        </Link>
      }
    >
      <Textarea
        readOnly
        value={summary}
        aria-label="Standup summary"
        rows={Math.min(24, summary.split("\n").length + 1)}
        className="min-h-48 font-mono text-[13px] leading-relaxed"
      />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button size="lg" onClick={() => void copy()}>
          Copy summary
        </Button>
        <span role="status" className="flex items-center gap-2 text-xs text-ink-2">
          {copied === "done" ? <Dot tone="good" /> : copied === "failed" ? <Dot tone="critical" /> : null}
          {copied === "done" ? "Copied." : copied === "failed" ? "Copy failed – select the text and copy it." : ""}
        </span>
      </div>
    </Panel>
  );
}
