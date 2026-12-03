"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, GripVertical, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/dash/avatar";
import { Meter } from "@/components/dash/meter";
import { Chip, Tag, toneClass } from "@/components/dash/pill";
import { STAGES as STAGE_TONES, StageBadge, StatusBadge } from "@/components/dash/stage-badge";
import { Button } from "@/components/ui/button";
import { roundHours } from "@/lib/domain/availability";
import { FLAG_LABEL, type ItemFlag } from "@/lib/domain/flags";
import { STAGES, type ItemStatus } from "@/lib/domain/stages";
import { cn } from "@/lib/utils";
import { setItemStatus, updateItemField } from "@/app/(app)/items/actions";
import { AddItemSheet } from "./add-item-drawer";

export type BoardCard = {
  id: string;
  key: string;
  title: string;
  assigneeName: string | null;
  stage: number;
  status: ItemStatus;
  /** Hours this card counts for (estimate, or the project default when empty). */
  hours: number;
  estimateMissing: boolean;
  dueLabel: string | null;
  /** Completed tasks: the day it was completed (viewer's time zone). */
  closedLabel: string | null;
  flags: ItemFlag[];
  daysInPhase: number;
  /** The viewer may move it (assignee, project lead or system admin). UX only; RLS decides. */
  editable: boolean;
  /** Opens the item panel and keeps the page's filters. */
  href: string;
};

const COLUMN_WIDTH = 288;
const FLAG_TONE: Record<ItemFlag, "critical" | "warning" | "muted"> = {
  blocked: "critical",
  overdue: "critical",
  stale: "warning",
  no_estimate: "muted",
};

type Move = { id: string; stage?: number; status?: ItemStatus };

/**
 * Phase board (FR-SDLC-05, FR-ITEM-02): one column per phase with its tasks as cards – open tasks
 * first, completed ones after them (hidden with the Open filter). Move an open task by dragging the
 * card to another column (mouse, touch or keyboard: focus a card, Space to pick up, arrows to move,
 * Space to drop) or with its ‹ › buttons (previous / next phase). Completed cards cannot be dragged;
 * Reopen puts them back In progress in the same phase. Every change is shown at once and saved
 * through updateItemField / setItemStatus (same checks as the item panel, incl. the planned limit);
 * if it is refused the card goes back and the reason is shown. Click a card to open it.
 */
export function PhaseBoard({
  cards,
  projectId,
  members,
  today,
  canCreate,
}: {
  cards: BoardCard[];
  projectId: string;
  members: { userId: string; name: string }[];
  today: string;
  canCreate: boolean;
}) {
  const router = useRouter();
  const [optimistic, applyMove] = useOptimistic(cards, (state, move: Move) =>
    state.map((c) =>
      c.id !== move.id
        ? c
        : {
            ...c,
            ...(move.stage !== undefined ? { stage: move.stage, daysInPhase: 0 } : {}),
            ...(move.status !== undefined ? { status: move.status, closedLabel: null } : {}),
          },
    ),
  );
  const [showDone, setShowDone] = useState(true);
  const [, startTransition] = useTransition();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [addStage, setAddStage] = useState<number | null>(null);
  const suppressClick = useRef(false);

  const sensors = useSensors(
    // A small move starts a drag, so a plain click still opens the card.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    // Keyboard: Space picks up and drops (Enter opens the card); arrows jump a whole column.
    useSensor(KeyboardSensor, {
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] },
      coordinateGetter: (event, { currentCoordinates }) => {
        const step = COLUMN_WIDTH + 12;
        switch (event.code) {
          case "ArrowRight":
            return { ...currentCoordinates, x: currentCoordinates.x + step };
          case "ArrowLeft":
            return { ...currentCoordinates, x: currentCoordinates.x - step };
          case "ArrowDown":
            return { ...currentCoordinates, y: currentCoordinates.y + 80 };
          case "ArrowUp":
            return { ...currentCoordinates, y: currentCoordinates.y - 80 };
          default:
            return undefined;
        }
      },
    }),
  );

  // Load per phase from the (optimistic) open cards: phases 2–7 count; "piling up" = ≥ 30% of the hours.
  const doneTotal = optimistic.filter((c) => c.status === "done").length;
  const columns = STAGES.map((stage) => {
    const inPhase = optimistic.filter((c) => c.stage === stage.id);
    const open = inPhase.filter((c) => c.status !== "done");
    const done = inPhase.filter((c) => c.status === "done");
    return {
      stage,
      cards: showDone ? [...open, ...done] : open,
      todo: open.filter((c) => c.status === "todo").length,
      inProgress: open.filter((c) => c.status === "in_progress").length,
      done: done.length,
      hours: open.reduce((sum, c) => sum + c.hours, 0),
    };
  });
  const loadHours = columns.filter((c) => c.stage.countsInLoad).reduce((sum, c) => sum + c.hours, 0);
  const top = columns
    .filter((c) => c.stage.countsInLoad)
    .reduce<(typeof columns)[number] | null>((best, c) => (best === null || c.hours > best.hours ? c : best), null);
  const pilingStage = top && loadHours > 0 && top.hours / loadHours >= 0.3 ? top.stage.id : null;
  const active = activeId ? optimistic.find((c) => c.id === activeId) ?? null : null;

  function onDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
    suppressClick.current = true;
  }

  /** Moves an open task to another phase (drag and drop or the ‹ › buttons). */
  function moveTo(card: BoardCard, target: number) {
    if (card.status === "done" || target === card.stage || target < 1 || target > STAGES.length) return;
    const phase = STAGES.find((s) => s.id === target)?.name ?? `phase ${target}`;
    startTransition(async () => {
      applyMove({ id: card.id, stage: target });
      const result = await updateItemField({ itemId: card.id, field: "stage", value: String(target) });
      if (result?.ok) toast.success(`${card.key} moved to ${phase}.`);
      else toast.error(result?.error ?? `Could not move ${card.key}.`);
    });
  }

  /** Reopens a completed task in its phase (Done → In progress). */
  function reopen(card: BoardCard) {
    startTransition(async () => {
      applyMove({ id: card.id, status: "in_progress" });
      const form = new FormData();
      form.set("itemId", card.id);
      form.set("status", "in_progress");
      const result = await setItemStatus(null, form);
      if (result?.ok) toast.success(`${card.key} reopened.`);
      else toast.error(result?.error ?? `Could not reopen ${card.key}.`);
    });
  }

  function onDragEnd(event: DragEndEvent) {
    setActiveId(null);
    window.setTimeout(() => (suppressClick.current = false), 0);
    const card = optimistic.find((c) => c.id === event.active.id);
    const target = event.over ? Number(event.over.id) : null;
    if (!card || target === null) return;
    moveTo(card, target);
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 px-6 pb-3">
        <div role="group" aria-label="Which tasks to show" className="inline-flex rounded-[8px] border border-border bg-control p-0.5 text-xs">
          {[
            { value: false, label: "Open tasks" },
            { value: true, label: `All tasks · ${doneTotal} done` },
          ].map((opt) => (
            <button
              key={String(opt.value)}
              type="button"
              aria-pressed={showDone === opt.value}
              onClick={() => setShowDone(opt.value)}
              className={cn(
                "rounded-[6px] px-2.5 py-1 font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-focus/40",
                showDone === opt.value ? "bg-card text-ink shadow-sm" : "text-ink-3 hover:text-ink-2",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      <DndContext
        id="phase-board"
        sensors={sensors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setActiveId(null);
          suppressClick.current = false;
        }}
        accessibility={{
          screenReaderInstructions: {
            draggable:
              "To move a task to another phase, press Space to pick it up, use the arrow keys to move it over a phase, then press Space again to drop it, or Escape to cancel.",
          },
        }}
      >
        <ScrollRail>
          {columns.map((col) => (
            <PhaseColumn
              key={col.stage.id}
              stageId={col.stage.id}
              countsInLoad={col.stage.countsInLoad}
              todo={col.todo}
              inProgress={col.inProgress}
              done={col.done}
              hours={col.hours}
              share={loadHours > 0 ? (col.hours / loadHours) * 100 : 0}
              piling={col.stage.id === pilingStage}
              onAdd={canCreate ? () => setAddStage(col.stage.id) : undefined}
            >
              {col.cards.map((card) => (
                <DraggableCard
                  key={card.id}
                  card={card}
                  onOpen={() => {
                    if (!suppressClick.current) router.push(card.href, { scroll: false });
                  }}
                  onMove={(target) => moveTo(card, target)}
                  onReopen={() => reopen(card)}
                />
              ))}
            </PhaseColumn>
          ))}
        </ScrollRail>
        <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" }}>
          {active ? <CardBody card={active} overlay /> : null}
        </DragOverlay>
      </DndContext>
      {canCreate ? (
        <AddItemSheet
          open={addStage !== null}
          onOpenChange={(open) => (open ? undefined : setAddStage(null))}
          projectId={projectId}
          members={members}
          today={today}
          defaultStage={addStage ?? 1}
        />
      ) : null}
    </>
  );
}

/**
 * Horizontal rail: native smooth scrolling with snap to columns, edge fades that show when more
 * columns are off-screen, and ‹ › buttons that scroll one column. dnd-kit auto-scrolls it while
 * a card is dragged near an edge.
 */
function ScrollRail({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () =>
      setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, []);

  const scrollBy = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * (COLUMN_WIDTH + 12), behavior: "smooth" });

  return (
    <div className="relative">
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 flex items-center pl-2">
        <div
          className={cn(
            "absolute inset-y-0 left-0 w-12 bg-gradient-to-r from-card to-transparent transition-opacity",
            edges.left ? "opacity-100" : "opacity-0",
          )}
        />
        {edges.left ? (
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={() => scrollBy(-1)}
            aria-label="Scroll to earlier phases"
            className="pointer-events-auto relative rounded-full bg-card shadow-sm"
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 flex items-center justify-end pr-2">
        <div
          className={cn(
            "absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-card to-transparent transition-opacity",
            edges.right ? "opacity-100" : "opacity-0",
          )}
        />
        {edges.right ? (
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={() => scrollBy(1)}
            aria-label="Scroll to later phases"
            className="pointer-events-auto relative rounded-full bg-card shadow-sm"
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <div
        ref={ref}
        role="list"
        aria-label="Phases"
        className="flex snap-x snap-proximity scroll-px-6 gap-3 overflow-x-auto overscroll-x-contain scroll-smooth px-6 pt-1 pb-5 [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin] motion-reduce:scroll-auto"
      >
        {children}
      </div>
    </div>
  );
}

function PhaseColumn({
  stageId,
  countsInLoad,
  todo,
  inProgress,
  done,
  hours,
  share,
  piling,
  onAdd,
  children,
}: {
  stageId: number;
  countsInLoad: boolean;
  todo: number;
  inProgress: number;
  done: number;
  hours: number;
  share: number;
  piling: boolean;
  onAdd?: () => void;
  children: React.ReactNode[];
}) {
  const { setNodeRef, isOver } = useDroppable({ id: String(stageId) });
  const tone = STAGE_TONES.find((s) => s.n === stageId)?.tone ?? "neutral";
  const name = STAGES.find((s) => s.id === stageId)?.name ?? "";
  const open = todo + inProgress;

  return (
    <section
      role="listitem"
      aria-label={`${name}: ${open} open`}
      className={cn(
        "flex max-h-[620px] w-[288px] shrink-0 snap-start flex-col rounded-[12px] border bg-control/40 transition-[border-color,background-color,box-shadow] duration-150",
        toneClass(tone),
        isOver
          ? "border-(--tone) bg-[color-mix(in_srgb,var(--tone)_8%,transparent)] shadow-[0_0_0_3px_color-mix(in_srgb,var(--tone)_18%,transparent)]"
          : piling
            ? "border-[color-mix(in_srgb,var(--warning)_55%,transparent)]"
            : "border-border",
      )}
    >
      <header className="flex flex-col gap-2 border-b border-border px-3 pt-3 pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2">
            <StageBadge stage={stageId} />
            <span className="num text-xs font-semibold text-ink-2">{open}</span>
          </span>
          {onAdd ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onAdd}
              aria-label={`Add a task to ${name}`}
              title={`Add a task to ${name}`}
              className="text-ink-3 hover:text-ink"
            >
              <Plus aria-hidden="true" />
            </Button>
          ) : null}
        </div>
        <span className="num text-[11px] text-ink-3">
          To do {todo} · In progress {inProgress} · Done {done}
        </span>
        {countsInLoad ? (
          <div className="flex items-center gap-2">
            <Meter value={share} tone={tone} label={`${name}: ${roundHours(hours)} open hours`} className="flex-1" />
            <span className="num shrink-0 text-[11px] text-ink-3">
              {roundHours(hours)} h{piling ? <span className="font-semibold text-warning"> · piling up</span> : null}
            </span>
          </div>
        ) : (
          <span className="num text-[11px] text-ink-3">{roundHours(hours)} h · not in load</span>
        )}
      </header>
      <div
        ref={setNodeRef}
        role="list"
        aria-label={`${name} tasks`}
        className="flex min-h-[120px] flex-1 flex-col gap-2 overflow-y-auto overscroll-y-contain p-2 [scrollbar-width:thin]"
      >
        {children.length === 0 ? (
          <p
            className={cn(
              "grid flex-1 place-items-center rounded-[10px] border border-dashed px-3 py-6 text-center text-xs text-ink-3",
              isOver ? "border-(--tone) text-ink-2" : "border-border",
            )}
          >
            {isOver ? `Drop to move to ${name}` : "No tasks"}
          </p>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

function DraggableCard({
  card,
  onOpen,
  onMove,
  onReopen,
}: {
  card: BoardCard;
  onOpen: () => void;
  onMove: (target: number) => void;
  onReopen: () => void;
}) {
  const done = card.status === "done";
  const movable = card.editable && !done;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: card.id, disabled: !movable });
  return (
    <div role="listitem">
      <div
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        aria-roledescription={movable ? "draggable task" : "task"}
        aria-label={`${card.key} ${card.title}${done ? " (done)" : ""}`}
        onClick={onOpen}
        onKeyDown={(e) => {
          listeners?.onKeyDown?.(e);
          if (e.key === "Enter" && !e.defaultPrevented) onOpen();
        }}
        tabIndex={0}
        className={cn(
          "rounded-[10px] outline-none focus-visible:ring-3 focus-visible:ring-focus/40",
          movable ? "cursor-grab touch-manipulation active:cursor-grabbing" : "cursor-pointer",
          isDragging && "opacity-35",
        )}
      >
        <CardBody
          card={card}
          actions={card.editable ? <CardActions card={card} onMove={onMove} onReopen={onReopen} /> : null}
        />
      </div>
    </div>
  );
}

/**
 * Per-card controls: ‹ › move an open task one phase back or forward; Reopen for a completed task.
 * Pointer and key events stop here so they neither start a drag nor open the card.
 */
function CardActions({
  card,
  onMove,
  onReopen,
}: {
  card: BoardCard;
  onMove: (target: number) => void;
  onReopen: () => void;
}) {
  const stop = {
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation(),
  };
  if (card.status === "done") {
    return (
      <Button
        type="button"
        variant="outline"
        size="xs"
        {...stop}
        onClick={(e) => {
          e.stopPropagation();
          onReopen();
        }}
        aria-label={`Reopen ${card.key}`}
      >
        <RotateCcw aria-hidden="true" />
        Reopen
      </Button>
    );
  }
  const prev = STAGES.find((s) => s.id === card.stage - 1);
  const next = STAGES.find((s) => s.id === card.stage + 1);
  return (
    <span className="flex items-center gap-1">
      <Button
        type="button"
        variant="outline"
        size="icon-xs"
        disabled={!prev}
        {...stop}
        onClick={(e) => {
          e.stopPropagation();
          if (prev) onMove(prev.id);
        }}
        aria-label={prev ? `Move ${card.key} back to ${prev.name}` : `${card.key} is in the first phase`}
        title={prev ? `Back to ${prev.name}` : undefined}
      >
        <ChevronLeft aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="icon-xs"
        disabled={!next}
        {...stop}
        onClick={(e) => {
          e.stopPropagation();
          if (next) onMove(next.id);
        }}
        aria-label={next ? `Move ${card.key} forward to ${next.name}` : `${card.key} is in the last phase`}
        title={next ? `Forward to ${next.name}` : undefined}
      >
        <ChevronRight aria-hidden="true" />
      </Button>
    </span>
  );
}

function CardBody({
  card,
  overlay = false,
  actions = null,
}: {
  card: BoardCard;
  overlay?: boolean;
  /** Move / reopen controls (not on the drag overlay). */
  actions?: React.ReactNode;
}) {
  const done = card.status === "done";
  return (
    <article
      className={cn(
        "group flex flex-col gap-2.5 rounded-[10px] border border-border bg-card p-3 text-left shadow-[0_1px_0_rgba(11,11,11,0.04)] transition-[border-color,box-shadow,transform] duration-150",
        done && "bg-control/60 opacity-80",
        "hover:border-border-hover hover:shadow-[0_6px_18px_-12px_rgba(11,11,11,0.35)]",
        overlay && "rotate-[1.5deg] cursor-grabbing border-border-hover shadow-[0_18px_40px_-16px_rgba(11,11,11,0.45)]",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <Chip className="font-mono text-[11px]">{card.key}</Chip>
        <span className="flex items-center gap-1">
          <StatusBadge status={card.status} />
          {card.editable && !done ? (
            <GripVertical aria-hidden="true" className="size-3.5 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
          ) : null}
        </span>
      </div>
      <p className={cn("line-clamp-3 text-[13px] leading-snug font-medium", done ? "text-ink-2 line-through decoration-ink-3/50" : "text-ink")}>
        {card.title}
      </p>
      {card.flags.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {card.flags.map((f) => (
            <Tag key={f} tone={FLAG_TONE[f]}>
              {FLAG_LABEL[f]}
            </Tag>
          ))}
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-2 text-[11px] text-ink-3">
        <span className="flex min-w-0 items-center gap-1.5">
          {card.assigneeName ? (
            <>
              <Avatar name={card.assigneeName} size="sm" />
              <span className="truncate text-ink-2">{card.assigneeName}</span>
            </>
          ) : (
            <span>Unassigned</span>
          )}
        </span>
        <span className="num flex shrink-0 items-center gap-2">
          {card.dueLabel ? (
            <span className="flex items-center gap-1">
              <CalendarDays aria-hidden="true" className="size-3" />
              {card.dueLabel}
            </span>
          ) : null}
          <span title={card.estimateMissing ? "No estimate: the project default is used" : undefined}>
            {roundHours(card.hours)} h{card.estimateMissing ? "*" : ""}
          </span>
        </span>
      </div>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <span className="num flex items-center gap-1 text-[10.5px] text-ink-3">
          {done ? (
            <>
              <CheckCircle2 aria-hidden="true" className="size-3 text-good" />
              {card.closedLabel ? `Done ${card.closedLabel}` : "Done"}
            </>
          ) : card.daysInPhase === 0 ? (
            "Entered today"
          ) : (
            `${card.daysInPhase} working day${card.daysInPhase === 1 ? "" : "s"} in phase`
          )}
        </span>
        {actions}
      </div>
    </article>
  );
}
