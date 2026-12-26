"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db } from "../lib/db";
import { getSession } from "../lib/session";
import { slugify } from "./blog-constants";

// Super-admin-authored articles for the PUBLIC website blog. Stored in
// `blog_posts`; rendered by the PHP site (post.php for a single article,
// api/get_blogs.php for the index grid). This module is the admin CRUD
// (dashboard/admins/blog).
//
// The cover image and any inline body images are kept as base64 data URLs
// (compressed client-side before they reach here) so there is no cross-stack
// file store to maintain — same approach as the Updates feed.
// NOTE: this is a "use server" file — it may only export async functions.
// Sync helpers (slugify) live in ./blog-constants.

export interface BlogPostView {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  excerpt: string;
  cover: string; // "" = none
  body: string;
  metaDescription: string;
  keywords: string;
  author: string;
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

type MutationResult = { success: boolean; error?: string; slug?: string };

async function requireSuperAdmin(): Promise<
  { ok: true; userId: string } | { ok: false; error: string }
> {
  const session = await getSession();
  if (!session?.userId) return { ok: false, error: "Not authenticated." };
  if (session.role !== "super_admin") {
    return { ok: false, error: "Only a super admin can manage the blog." };
  }
  return { ok: true, userId: session.userId };
}

export async function listBlogPosts(): Promise<BlogPostView[]> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return [];

  // Forgiving deploy order: if the migration hasn't run yet (table missing) or
  // the DB is briefly unavailable, degrade to an empty list instead of 500-ing
  // the whole page. Mutations still surface errors.
  try {
    const rows = await db.blogPost.findMany({
      orderBy: [{ createdAt: "desc" }],
      take: 300,
    });
    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      subtitle: r.subtitle ?? "",
      excerpt: r.excerpt ?? "",
      cover: r.cover ?? "",
      body: r.body ?? "",
      metaDescription: r.metaDescription ?? "",
      keywords: r.keywords ?? "",
      author: r.author ?? "",
      published: r.published,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  } catch (error) {
    console.error("listBlogPosts failed (returning empty list):", error);
    return [];
  }
}

// ~1.4MB base64 ceiling for the cover (comfortably under MEDIUMTEXT's 16MB).
const MAX_COVER_CHARS = 1_400_000;
// Body is LONGTEXT and may carry a few inline base64 images; keep it sane.
const MAX_BODY_CHARS = 6_000_000;

const PostInput = z.object({
  title: z.string().trim().min(2, "Give the post a title.").max(200),
  slug: z
    .string()
    .trim()
    .max(220)
    .refine((v) => v === "" || /^[a-z0-9-]+$/.test(v), {
      message: "Slug can only use lowercase letters, numbers and hyphens.",
    }),
  subtitle: z.string().trim().max(300),
  excerpt: z.string().trim().max(600),
  cover: z
    .string()
    .trim()
    .max(MAX_COVER_CHARS, "That cover image is too large — use one under ~1 MB.")
    .refine((v) => v === "" || v.startsWith("data:image/"), {
      message: "Cover must be an uploaded picture.",
    }),
  body: z.string().trim().min(1, "Write the post body.").max(MAX_BODY_CHARS, "That post is too large — reduce the number/size of inline images."),
  metaDescription: z.string().trim().max(300),
  keywords: z.string().trim().max(500),
  author: z.string().trim().max(120),
  published: z.boolean(),
});

export type BlogPostInput = z.infer<typeof PostInput>;

// Build a slug that doesn't collide with an existing post (except `exceptId`).
async function uniqueSlug(base: string, exceptId?: string): Promise<string> {
  const root = slugify(base);
  let candidate = root;
  let n = 1;
  // Loop until we find a free slug. Bounded in practice; cap to avoid runaway.
  while (n < 500) {
    const existing = await db.blogPost.findUnique({ where: { slug: candidate } });
    if (!existing || existing.id === exceptId) return candidate;
    n += 1;
    candidate = `${root}-${n}`;
  }
  return `${root}-${Date.now()}`;
}

function dataFrom(d: BlogPostInput, slug: string) {
  return {
    slug,
    title: d.title,
    subtitle: d.subtitle === "" ? null : d.subtitle,
    excerpt: d.excerpt === "" ? null : d.excerpt,
    cover: d.cover === "" ? null : d.cover,
    body: d.body,
    metaDescription: d.metaDescription === "" ? null : d.metaDescription,
    keywords: d.keywords === "" ? null : d.keywords,
    author: d.author === "" ? null : d.author,
    published: d.published,
  };
}

function revalidate() {
  revalidatePath("/dashboard/admins/blog");
}

export async function createBlogPost(input: BlogPostInput): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  const parsed = PostInput.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid post." };

  try {
    const slug = await uniqueSlug(parsed.data.slug || parsed.data.title);
    await db.blogPost.create({
      data: { ...dataFrom(parsed.data, slug), createdById: auth.userId },
    });
    revalidate();
    return { success: true, slug };
  } catch (error) {
    console.error("createBlogPost failed:", error);
    return { success: false, error: "Could not create the post." };
  }
}

export async function updateBlogPost(id: string, input: BlogPostInput): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing post id." };
  const parsed = PostInput.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid post." };

  try {
    const slug = await uniqueSlug(parsed.data.slug || parsed.data.title, id);
    await db.blogPost.update({ where: { id }, data: dataFrom(parsed.data, slug) });
    revalidate();
    return { success: true, slug };
  } catch (error) {
    console.error("updateBlogPost failed:", error);
    return { success: false, error: "Could not update the post." };
  }
}

export async function toggleBlogPost(id: string, published: boolean): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing post id." };
  try {
    await db.blogPost.update({ where: { id }, data: { published } });
    revalidate();
    return { success: true };
  } catch (error) {
    console.error("toggleBlogPost failed:", error);
    return { success: false, error: "Could not update the post." };
  }
}

export async function deleteBlogPost(id: string): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing post id." };
  try {
    await db.blogPost.delete({ where: { id } });
    revalidate();
    return { success: true };
  } catch (error) {
    console.error("deleteBlogPost failed:", error);
    return { success: false, error: "Could not delete the post." };
  }
}
