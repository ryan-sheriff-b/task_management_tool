import { Users } from "lucide-react";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";

export default function TeamsPage() {
  return (
    <>
      <PageHeader title="Teams" subtitle="Team boards, submission tracking and standup mode." />
      <Panel>
        <EmptyState
          headingLevel={2}
          icon={<Users />}
          title="Team board arrives in block 5"
          body="Members sorted by free hours, the submission tracker, blockers and standup mode will live here."
        />
      </Panel>
    </>
  );
}
