import type React from "react";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { StandupScreen } from "@/components/standup/standup-screen";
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

  // Load inside try (DataError → friendly message); build JSX outside it.
  let content: React.ReactNode;
  let failure: string | null = null;
  try {
    const session = await getStandupSession(id.data);
    if (!session) forbidden();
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
