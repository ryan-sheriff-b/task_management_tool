import type React from "react";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { StandupScreen } from "@/components/standup/standup-screen";
import { DataError } from "@/lib/data/projects";
import { getStandupSession } from "@/lib/data/standups";

// S3 Standup Mode for one team (FR-STD-01..05, 07). Cross-team sessions live at /standup/<id>.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function StandupPage({
  params,
  searchParams,
}: {
  params: Promise<{ teamId: string; sessionId: string }>;
  searchParams: SearchParams;
}) {
  const { teamId, sessionId } = await params;
  const ids = z.object({ teamId: z.uuid(), sessionId: z.uuid() }).safeParse({ teamId, sessionId });
  if (!ids.success) notFound();

  // Load inside try (DataError → friendly message); build JSX outside it.
  let content: React.ReactNode;
  let failure: string | null = null;
  try {
    const session = await getStandupSession(ids.data.sessionId);
    // RLS hides sessions the viewer may not see; a session of another team does not belong here.
    if (!session || session.teamId !== ids.data.teamId) forbidden();
    content = await StandupScreen({ session });
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    failure = error.message;
  }
  if (failure !== null) {
    return <p className="text-sm text-ink">{failure} Please refresh.</p>;
  }
  return (
    <>
      {content}
      <ItemPanelFromParams searchParams={searchParams} />
    </>
  );
}
