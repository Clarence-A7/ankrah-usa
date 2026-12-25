import { redirect } from "next/navigation";
import { getSession } from "@/app/lib/session";
import RecentActivityFeed from "@/app/components/RecentActivityFeed";

// Server-side gate for the page shell, in addition to the guard inside
// /api/activity that protects the data. The company-wide feed is
// super_admin-only; everyone else is redirected before receiving the tree.
export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  const session = await getSession();

  if (!session?.userId) {
    redirect("/");
  }

  if (session.role !== "super_admin") {
    redirect("/unauthorized");
  }

  return <RecentActivityFeed />;
}
