import type React from "react";
import { forbidden, notFound, redirect } from "next/navigation";
import { z } from "zod";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { StandupScreen } from "@/components/standup/standup-screen";
import { DataError } from "@/lib/data/projects";
import { getStandupSession } from "@/lib/data/standups";

// Cross-team ("all teams") Standup Mode (FR-STD-01..05, 07). RLS: readable by members and leads
// of any covered team (migration 0010). A single-team session opened here goes to its team route.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function GlobalStandupPage({
  params,
  searchParams,
}: {
  params: Promise<{ sessionId: string }>;
  searchParams: SearchParams;
}) {
  const { sessionId } = await params;
  const id = z.uuid().safeParse(sessionId);
  if (!id.success) notFound();

  let content: React.ReactNode;
  let failure: string | null = null;
  let teamRoute: string | null = null;
  try {
    const session = await getStandupSession(id.data);
    if (!session) forbidden();
    if (session.teamId) {
      teamRoute = `/teams/${session.teamId}/standup/${session.id}`;
    } else {
      content = await StandupScreen({ session });
    }
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    failure = error.message;
  }
  if (teamRoute) redirect(teamRoute);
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
