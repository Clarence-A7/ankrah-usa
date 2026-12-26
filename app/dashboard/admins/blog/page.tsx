import { redirect } from "next/navigation";
import { getSession } from "@/app/lib/session";
import { listBlogPosts } from "@/app/actions/blog-posts";
import BlogManager from "./BlogManager";

// The public blog is company-wide and super-admin-authored. Read fresh each
// visit so a just-published post shows up in the list immediately.
export const dynamic = "force-dynamic";

export default async function BlogPage() {
  const session = await getSession();
  if (!session?.userId) redirect("/");
  if (session.role !== "super_admin") redirect("/dashboard");

  const posts = await listBlogPosts();

  return <BlogManager initialPosts={posts} />;
}
