import { format } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { Ban, CircleDot, Clock, Gauge, Layers, ListChecks } from "lucide-react";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { StatTile } from "@/components/dash/stat-tile";
import { getProfile } from "@/lib/auth/guards";

const PLACEHOLDER_META = "Available in block 5";

export default async function MyDayPage() {
  const profile = await getProfile();
  const firstName = profile.name.split(" ")[0] || profile.name;
  // Greeting and date use the user's own time zone from their profile.
  const now = nowIn(profile.timezone);
  const greeting = greetingFor(now.getHours());

  return (
    <>
      <PageHeader
        eyebrow={format(now, "EEEE, d MMMM")}
        title={`${greeting}, ${firstName}`}
        subtitle="Your bucket, today's update and your availability."
      />

      <section aria-label="Key figures" className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Open items" icon={<ListChecks />} value="—" meta={PLACEHOLDER_META} />
        <StatTile label="Hours free this week" icon={<Clock />} value="—" meta={PLACEHOLDER_META} />
        <StatTile label="Blockers" icon={<Ban />} value="—" meta={PLACEHOLDER_META} />
        <StatTile label="Update status" icon={<CircleDot />} value="—" meta={PLACEHOLDER_META} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="My bucket" subtitle="Open items, grouped by SDLC stage">
          <EmptyState
            icon={<Layers />}
            title="Nothing in your bucket yet"
            body="Your work items will appear here, grouped by SDLC stage."
          />
        </Panel>
        <Panel title="Availability this week" subtitle="Capacity against planned load">
          <EmptyState
            icon={<Gauge />}
            title="Availability arrives later"
            body="Your capacity and load for today and this week will show here."
          />
        </Panel>
      </div>
    </>
  );
}

function greetingFor(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function nowIn(timeZone: string): Date {
  try {
    return new TZDate(Date.now(), timeZone);
  } catch {
    return new Date();
  }
}
