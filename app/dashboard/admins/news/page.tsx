import { redirect } from "next/navigation";
import { getSession } from "@/app/lib/session";
import { listFeedPosts } from "@/app/actions/feed-posts";
import NewsManager from "./NewsManager";

// The updates feed is company-wide and super-admin-authored. Read fresh each
// visit so a just-published post shows up immediately.
export const dynamic = "force-dynamic";

export default async function NewsPage() {
  const session = await getSession();
  if (!session?.userId) redirect("/");
  if (session.role !== "super_admin") redirect("/dashboard");

  const posts = await listFeedPosts();

  return <NewsManager initialPosts={posts} />;
}
