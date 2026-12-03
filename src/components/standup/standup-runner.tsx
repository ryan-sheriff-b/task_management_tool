"use client";

import Link from "next/link";
import { MentionText, type MentionTarget } from "@/components/mention-text";
import { extractMentionKeys } from "@/lib/domain/mentions";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Avatar } from "@/components/dash/avatar";
import { EmptyState } from "@/components/dash/empty-state";
import { Panel } from "@/components/dash/panel";
import { Chip, Dot, Pill, Tag, type Tone } from "@/components/dash/pill";
import { StageBadge, StatusBadge } from "@/components/dash/stage-badge";
import { ItemStatusButtons } from "@/components/item-status-buttons";
import type { ItemStatus } from "@/lib/domain/stages";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  ATTENDANCE_LABEL,
  ATTENDANCE_STATES,
  formatDuration,
  standupSummary,
  type AttendanceState,
  type SummaryMember,
} from "@/lib/domain/summary";
import { STAGES } from "@/components/dash/stage-badge";
import { buttonVariants } from "@/components/ui/button";
import { endStandup, saveStandupProgress, type StandupProgress } from "@/app/(app)/standup/actions";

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
  /** Free-text Today note (may mention tasks). */
  todayText: string;
  blockersText: string;
  /** Tasks mentioned as @KEY in this person's update that the viewer can see, by key. */
  mentions: Record<string, MentionTarget>;
  todayItems: { id: string; key: string; title: string; stage: number; status: ItemStatus }[];
  /** Picked items on projects the viewer cannot see (counted, not named). */
  hiddenTodayCount: number;
  /** On leave today: skipped in the running order and the per-person budget. */
  onLeave: boolean;
  openItems: {
    id: string;
    key: string;
    title: string;
    stage: number;
    status: ItemStatus;
    /** The viewer may change this task's status (mirrors RLS; RLS enforces it). */
    canEdit: boolean;
    hoursLeft: number;
    dueDate: string | null;
    /** Working days in the current phase. */
    daysInStage: number;
    overdue: boolean;
  }[];
  /** Week numbers for the headline and the "who has free hours" hint. */
  week: {
    load: number;
    capacity: number;
    free: number;
    pctLabel: string;
    /** Above the planned limit (default 80%). */
    overCapacity: boolean;
    /** Planned-limit hours for the week (capacity × limit). */
    limitH: number;
    bandLabel: string;
    band: "free" | "optimal" | "stretched" | "over";
  } | null;
  blockers: { id: string; itemId: string; itemKey: string; description: string; ageDays: number }[];
  /** Server-rendered week availability (dash AvailabilityDetail). */
  availability: ReactNode;
  /** The person's project keys under the name (e.g. "PAY · RTL"). */
  teamLabel?: string;
};

export type StandupRunnerProps = {
  sessionId: string;
  teamName: string;
  /** Where "Back to …" links go after the standup (the Team Board). */
  backHref: string;
  backLabel: string;
  date: string;
  leadName: string | null;
  timeboxMin: number;
  startedAt: string;
  endedAt: string | null;
  savedSummary: string | null;
  attendance: Record<string, AttendanceState>;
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

/** How often a running standup re-reads updates, blockers and items from the server. */
const REFRESH_EVERY_MS = 20_000;

export function StandupRunner(props: StandupRunnerProps) {
  const router = useRouter();
  const running = !props.endedAt;

  // Daily updates posted (or changed) after the standup was opened appear without a reload.
  // router.refresh() re-renders the server data only; timers, attendance and notes keep their state.
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => router.refresh(), REFRESH_EVERY_MS);
    return () => window.clearInterval(id);
  }, [running, router]);

  if (props.endedAt || !props.canControl) {
    return <ReadOnlyStandup {...props} />;
  }
  return <LiveStandup {...props} />;
}

// ---------------------------------------------------------------------------
// Live (session creator only)
// ---------------------------------------------------------------------------
function LiveStandup(props: StandupRunnerProps) {
  const { timeboxMin } = props;
  // Running order: everyone except people on leave today (they are listed as skipped).
  const cards = useMemo(() => props.cards.filter((c) => !c.onLeave), [props.cards]);
  const skipped = useMemo(() => props.cards.filter((c) => c.onLeave), [props.cards]);
  const [index, setIndex] = useState(0);
  const router = useRouter();
  // Follow the person, not the position: a refresh can change the running order (someone is now
  // on leave), so re-find the current person after new data arrives.
  const currentId = useRef<string | null>(null);
  useEffect(() => {
    const at = currentId.current ? cards.findIndex((c) => c.userId === currentId.current) : -1;
    if (at >= 0 && at !== index) setIndex(at);
    else if (at < 0 && index > cards.length - 1) setIndex(Math.max(0, cards.length - 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the running order changes.
  }, [cards]);
  useEffect(() => {
    currentId.current = cards[index]?.userId ?? null;
    // Moving to the next person is a good moment to pick up their latest update.
    router.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run when the current person changes.
  }, [index]);
  const [attendance, setAttendance] = useState<Record<string, AttendanceState>>(() =>
    Object.fromEntries(cards.map((c) => [c.userId, props.attendance[c.userId] ?? "present"])),
  );
  const [secs, setSecs] = useState<Record<string, number>>(() =>
    Object.fromEntries(cards.map((c) => [c.userId, props.perPersonSecs[c.userId] ?? 0])),
  );
  const [parkingLot, setParkingLot] = useState<string[]>(props.parkingLot);
  const [note, setNote] = useState("");
  const [running, setRunning] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [saveError, setSaveError] = useState<string | null>(null);
  // Auto-save feedback: "Saving…" while a save is in flight, then "Saved" (FR-STD session persistence).
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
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
      if (running && current && attendance[current.userId] !== "absent") {
        setSecs((s) => ({ ...s, [current.userId]: (s[current.userId] ?? 0) + 1 }));
        dirty.current = true;
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, current, attendance, summary]);

  const save = useCallback(async () => {
    dirty.current = false;
    setSaving("saving");
    const result = await saveStandupProgress(progress());
    setSaveError(result && !result.ok ? result.error : null);
    setSaving(result && !result.ok ? "idle" : "saved");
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
      members: props.cards.map((c) => ({
        name: c.name,
        attendance: c.onLeave ? ("on_leave" as const) : (attendance[c.userId] ?? "present"),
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
    return <SummaryView summary={summary} backHref={props.backHref} backLabel={props.backLabel} />;
  }

  const totalOver = totalSecs > timeboxMin * 60;
  const personSecs = current ? (secs[current.userId] ?? 0) : 0;
  const personOver = personSecs > budgetSecs;

  return (
    <div className="present flex flex-col gap-6">
      <div className="z-10 frosted flex flex-wrap items-center justify-between gap-4 rounded-[14px] border border-border p-3.5 lg:sticky lg:top-[70px]">
        <div className="flex flex-wrap items-center gap-3">
          <Timer
            label="Standup"
            secs={totalSecs}
            limitSecs={timeboxMin * 60}
            over={totalOver}
            note={`${formatDuration(budgetSecs)} per person`}
          />
          {current ? (
            <Timer label={current.name} secs={personSecs} limitSecs={budgetSecs} over={personOver} />
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="lg" onClick={() => setRunning((r) => !r)}>
            {running ? "Pause timer" : "Resume timer"}
          </Button>
          <span role="status" aria-live="polite" className="min-w-16 text-xs text-ink-3">
            {saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : ""}
          </span>
          <Button
            variant="destructive"
            size="lg"
            disabled={ending}
            aria-busy={ending || undefined}
            onClick={() => void end()}
          >
            {ending ? <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : null}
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
          <EmptyState
            headingLevel={2}
            title={skipped.length ? "Everyone in this standup is on leave today." : "No members in this standup."}
          />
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
                const state = attendance[c.userId] ?? "present";
                const done = i < index;
                const isCurrent = i === index;
                return (
                  <li key={c.userId}>
                    <button
                      type="button"
                      onClick={() => setIndex(i)}
                      aria-current={isCurrent ? "step" : undefined}
                      className={cn(
                        "inline-flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-ink-2 transition-colors hover:bg-control-hover hover:text-ink",
                        isCurrent && "border-focus bg-focus text-white hover:bg-focus hover:text-white",
                        state === "absent" && !isCurrent && "line-through opacity-60",
                      )}
                    >
                      {done ? <span aria-label="covered">✓</span> : <Dot tone={STATUS_TONE[c.status]} />}
                      {c.name}
                      {isCurrent ? ` · ${i + 1} of ${cards.length}` : ""}
                      {c.status === "no_update" ? " · no update" : ""}
                      {state === "late" ? " · late" : ""}
                      {state === "absent" ? " · absent" : ""}
                    </button>
                  </li>
                );
              })}
              {skipped.map((c) => (
                <li key={c.userId}>
                  <span className="inline-flex items-center gap-2 rounded-full border border-dashed border-border px-3 py-1.5 text-xs font-medium text-ink-3">
                    {c.name} · on leave (skipped)
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <MemberCard
            key={current.userId}
            card={current}
            attendance={attendance[current.userId] ?? "present"}
            onAttendance={(state) => setAttendance((a) => ({ ...a, [current.userId]: state }))}
            freeHint={freeHint(current, cards)}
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

/** Countdown: time LEFT of the limit; past it, red with "Over time · +m:ss". */
function Timer({
  label,
  secs,
  limitSecs,
  over,
  note,
}: {
  label: string;
  secs: number;
  limitSecs: number;
  over: boolean;
  note?: string;
}) {
  const left = limitSecs - secs;
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1.5 rounded-[10px] border border-border bg-control px-4 py-2.5",
        over && "tone-critical tint",
      )}
    >
      <span className="label-caps truncate">{label}</span>
      <span className="num text-[28px] leading-none font-semibold tracking-[-0.01em] text-ink" aria-live="off">
        {over ? `+${formatDuration(-left)}` : formatDuration(left)}{" "}
        <span className="text-base font-medium tracking-normal text-ink-3">
          {over ? "over" : "left"} of {formatDuration(limitSecs)}
          {note ? ` · ${note}` : ""}
        </span>
      </span>
      {over ? (
        <span>
          <Tag tone="critical">Over time · +{formatDuration(-left)}</Tag>
        </span>
      ) : null}
    </div>
  );
}

/** "<Name> has N h to plan this week" – the teammate with the most room under the planned limit, when this member is above it. */
function freeHint(card: StandupCard, cards: StandupCard[]): string | null {
  if (!card.week?.overCapacity) return null;
  const room = (c: StandupCard) => (c.week ? Math.round((c.week.limitH - c.week.load) * 10) / 10 : 0);
  const best = cards
    .filter((c) => c.userId !== card.userId && c.week && room(c) > 0)
    .sort((a, b) => room(b) - room(a))[0];
  const over = Math.round((card.week.load - card.week.limitH) * 10) / 10;
  return best
    ? `${over} h above the planned limit · ${best.name} has ${room(best)} h to plan this week`
    : `${over} h above the planned limit · nobody in this standup has room this week`;
}

const WEEK_TONE: Record<NonNullable<StandupCard["week"]>["band"], Tone> = {
  free: "info",
  optimal: "good",
  stretched: "warning",
  over: "critical",
};

function MemberCard({
  card,
  attendance,
  onAttendance,
  freeHint: hint,
}: {
  card: StandupCard;
  attendance: AttendanceState;
  onAttendance?: (state: AttendanceState) => void;
  freeHint?: string | null;
}) {
  const [quickItem, setQuickItem] = useState(card.openItems[0]?.id ?? "");
  // Phases 2–7 first, Backlog last (as in the bucket).
  const phaseOrder = [...STAGES.filter((s) => s.n !== 1), ...STAGES.filter((s) => s.n === 1)];
  const groups = phaseOrder.map((stage) => ({ stage, items: card.openItems.filter((i) => i.stage === stage.n) })).filter(
    (g) => g.items.length > 0,
  );
  return (
    <article aria-label={`Update from ${card.name}`} className="surface flex flex-col gap-7 p-5 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar name={card.name} size="lg" className="size-14 text-base" />
          <div className="flex min-w-0 flex-col items-start gap-2.5">
            <h2 className="max-w-full truncate text-[30px] leading-tight font-semibold tracking-[-0.02em] text-ink sm:text-[32px]">
              {card.name}
            </h2>
            {card.teamLabel ? <p className="text-sm text-ink-3">{card.teamLabel}</p> : null}
            <Pill tone={STATUS_TONE[card.status]}>{STATUS_LABEL[card.status]}</Pill>
          </div>
        </div>
        {onAttendance ? (
          <div role="group" aria-label={`Attendance for ${card.name}`} className="flex flex-col gap-1.5">
            <span className="label-caps">Attendance</span>
            <div className="flex flex-wrap gap-2">
              {ATTENDANCE_STATES.map((state) => (
                <button
                  key={state}
                  type="button"
                  aria-pressed={attendance === state}
                  onClick={() => onAttendance(state)}
                  className={cn(
                    "rounded-[10px] border border-border bg-control px-5 py-2.5 text-base font-medium text-ink-2 transition-colors hover:border-border-hover hover:text-ink",
                    attendance === state && "border-focus text-ink shadow-[inset_0_0_0_1px_var(--focus)]",
                  )}
                >
                  {ATTENDANCE_LABEL[state]}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <Tag tone={attendance === "absent" ? "muted" : attendance === "late" ? "warning" : "good"}>
            {ATTENDANCE_LABEL[attendance]}
          </Tag>
        )}
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="flex min-w-0 flex-col gap-2.5 rounded-[10px] border border-border p-5">
          <h3 className="label-caps">Yesterday</h3>
          {card.yesterday ? (
            <MentionText text={card.yesterday} targets={card.mentions} itemHref={(id) => `?item=${id}`} className="text-xl leading-relaxed text-ink" />
          ) : (
            <p className="text-xl text-ink">–</p>
          )}
          <MentionedTasks text={card.yesterday} mentions={card.mentions} />
        </section>

        <section className="flex min-w-0 flex-col gap-2.5 rounded-[10px] border border-border p-5">
          <h3 className="label-caps">Today</h3>
          {card.todayText ? (
            <MentionText text={card.todayText} targets={card.mentions} itemHref={(id) => `?item=${id}`} className="text-lg leading-relaxed text-ink" />
          ) : null}
          {card.todayItems.length === 0 && card.hiddenTodayCount === 0 ? (
            card.todayText ? null : (
              <p className="text-xl text-ink">–</p>
            )
          ) : (
            <ul className="flex flex-col gap-2.5">
              {card.todayItems.map((i) => (
                <li key={i.id} className="flex min-w-0 flex-col items-start gap-1.5">
                  <span className="flex flex-wrap gap-1.5">
                    <StageBadge stage={i.stage} />
                    <StatusBadge status={i.status} />
                  </span>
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
                <li className="text-sm text-ink-3">
                  {card.hiddenTodayCount} other item(s): completed, or on projects you are not in
                </li>
              ) : null}
            </ul>
          )}
        </section>

        <section className="flex min-w-0 flex-col gap-2.5 rounded-[10px] border border-border p-5">
          <h3 className="label-caps">Blockers</h3>
          {card.blockersText ? (
            <>
              <MentionText text={card.blockersText} targets={card.mentions} itemHref={(id) => `?item=${id}`} className="text-xl leading-relaxed text-ink" />
              <MentionedTasks text={card.blockersText} mentions={card.mentions} />
            </>
          ) : null}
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

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section aria-label="Open tasks by phase" className="flex min-w-0 flex-col gap-4 rounded-[10px] border border-border p-5">
          <h3 className="text-lg font-semibold text-ink">Open tasks by phase</h3>
          {groups.length === 0 ? <p className="text-base text-ink-3">No open items you can see.</p> : null}
          {groups.map(({ stage, items }) => (
            <div key={stage.n} className="flex flex-col gap-2">
              <h4 className="label-caps">
                {stage.n} · {stage.name} · {items.length}
              </h4>
              <ul className="flex flex-col gap-2">
                {items.map((i) => (
                  <li
                    key={i.id}
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[10px] border border-border px-4 py-3 transition-colors hover:border-border-hover",
                      i.overdue && "tone-critical tint",
                    )}
                  >
                    <Link
                      href={`?item=${i.id}`}
                      scroll={false}
                      className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md focus-visible:ring-3 focus-visible:ring-focus/40 focus-visible:outline-none"
                    >
                      <span className="flex min-w-0 flex-wrap items-center gap-2.5">
                        <span className="font-mono text-base font-semibold text-ink">{i.key}</span>
                        <span className="min-w-0 text-base text-ink">{i.title}</span>
                        <StatusBadge status={i.status} />
                        {i.overdue && i.dueDate ? (
                          <Tag tone="critical">Overdue · due {formatShortDate(i.dueDate)}</Tag>
                        ) : null}
                      </span>
                      <span className="num text-sm text-ink-3">
                        {i.daysInStage} d in phase · {i.hoursLeft} h
                        {i.dueDate && !i.overdue ? ` · due ${formatShortDate(i.dueDate)}` : ""}
                      </span>
                    </Link>
                    {i.canEdit ? <ItemStatusButtons itemId={i.id} itemKey={i.key} status={i.status} /> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <div className="flex min-w-0 flex-col gap-6">
          <section aria-label="Availability this week" className="flex flex-col gap-3 rounded-[10px] border border-border p-5">
            <h3 className="text-lg font-semibold text-ink">Availability this week</h3>
            {card.week ? (
              <p className="num text-[28px] leading-none font-semibold text-ink">
                {card.week.load} / {card.week.capacity} h{" "}
                <Tag tone={WEEK_TONE[card.week.band]}>
                  {card.week.pctLabel} {card.week.bandLabel}
                </Tag>
              </p>
            ) : null}
            {card.availability}
            {hint ? <p className="text-sm text-ink-2">{hint}</p> : null}
          </section>

          {onAttendance && card.openItems.length > 0 ? (
            <section aria-label="Quick actions" className="flex flex-col gap-3 rounded-[10px] border border-border p-5">
              <h3 className="text-lg font-semibold text-ink">Quick actions</h3>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-ink-2">
                Item
                <select
                  value={quickItem}
                  onChange={(e) => setQuickItem(e.target.value)}
                  className="h-10 rounded-[10px] border border-border bg-control px-3 text-sm text-ink"
                >
                  {card.openItems.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.key} {i.title}
                    </option>
                  ))}
                </select>
              </label>
              {/* The item panel holds the full reassign (lead/PM) and raise-blocker forms. */}
              <Link href={`?item=${quickItem}`} scroll={false} className={buttonVariants({ variant: "outline", size: "lg" })}>
                Reassign an item…
              </Link>
              <Link href={`?item=${quickItem}`} scroll={false} className={buttonVariants({ variant: "outline", size: "lg" })}>
                Add blocker…
              </Link>
            </section>
          ) : null}
        </div>
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Read-only: ended sessions, or viewers who did not start the session
// ---------------------------------------------------------------------------
function ReadOnlyStandup(props: StandupRunnerProps) {
  if (props.endedAt) {
    return props.savedSummary ? (
      <SummaryView summary={props.savedSummary} backHref={props.backHref} backLabel={props.backLabel} />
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
        <MemberCard
          key={c.userId}
          card={c}
          attendance={props.attendance[c.userId] ?? "present"}
          freeHint={freeHint(c, props.cards.filter((x) => !x.onLeave))}
        />
      ))}
    </div>
  );
}

function SummaryView({ summary, backHref, backLabel }: { summary: string; backHref: string; backLabel: string }) {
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
          href={backHref}
          className="text-xs font-medium text-ink-2 underline-offset-4 hover:text-ink hover:underline"
        >
          {backLabel}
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

function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** The tasks mentioned in one text block, as a compact list (key, title, status) under it. */
function MentionedTasks({ text, mentions }: { text: string; mentions: Record<string, MentionTarget> }) {
  const tasks = extractMentionKeys(text)
    .map((key) => ({ key, t: mentions[key] }))
    .filter((x): x is { key: string; t: MentionTarget } => Boolean(x.t));
  if (tasks.length === 0) return null;
  return (
    <ul className="mt-1 flex flex-col gap-1.5 border-t border-border pt-2.5">
      {tasks.map(({ key, t }) => (
        <li key={key}>
          <Link
            href={`?item=${t.id}`}
            scroll={false}
            className="group/m flex min-w-0 items-center gap-2 text-sm text-ink"
          >
            <span className="shrink-0 font-mono text-xs font-semibold text-focus">{key}</span>
            <span className="min-w-0 truncate group-hover/m:underline">{t.title}</span>
            <StatusBadge status={t.status} className="shrink-0" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
