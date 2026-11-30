import { getProfile } from "@/lib/auth/guards";

export default async function MyDayPage() {
  const profile = await getProfile();
  const firstName = profile.name.split(" ")[0] || profile.name;

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-5xl font-semibold tracking-tight">My Day</h1>
      <p className="text-2xl">Good to see you, {firstName}.</p>
      <p className="text-lg text-muted-foreground">
        Bucket, update form and availability arrive in block 5.
      </p>
    </section>
  );
}
