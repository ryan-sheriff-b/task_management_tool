import type React from "react";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { loadStandupScreen, StandupScreenView, type StandupScreenData } from "@/components/standup/standup-screen";
import { DataError } from "@/lib/data/projects";
import { getStandupSession } from "@/lib/data/standups";

// Standup Mode (FR-STD-01..05, 07) for one project or for everyone. RLS (migration 0011): project
// members read a project's standup; system admins read all; a missing row means no access.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function StandupPage({
  params,
  searchParams,
}: {
  params: Promise<{ sessionId: string }>;
  searchParams: SearchParams;
}) {
  const { sessionId } = await params;
  const id = z.uuid().safeParse(sessionId);
  if (!id.success) notFound();

  // Load data inside try (DataError → friendly message); build the screen after it (project rule).
  let data: StandupScreenData | null = null;
  let failure: string | null = null;
  try {
    const session = await getStandupSession(id.data);
    if (!session) forbidden();
    data = await loadStandupScreen(session);
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    failure = error.message;
  }
  if (failure !== null || data === null) {
    return <p className="text-sm text-ink">{failure ?? "Could not load the standup."} Please refresh.</p>;
  }
  return (
    <>
      <StandupScreenView data={data} />
      <ItemPanelFromParams searchParams={searchParams} />
    </>
  );
}
