"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db } from "../lib/db";
import { getSession } from "../lib/session";
import { FEED_TYPES, type FeedType } from "./feed-constants";

// Super-admin-authored posts for the registered-customer portal's post-login
// "Updates" feed. Stored in `feed_posts`; read by the PHP portal via
// api/get_feed.php. This module is the admin CRUD (dashboard/admins/news).
//
// Images are kept inline as base64 data URLs (compressed client-side before
// they reach here) so there is no cross-stack file store to maintain.
// NOTE: this is a "use server" file — it may only export async functions.
// Constants (FEED_TYPES) and shared types live in ./feed-constants.

export interface FeedPostView {
  id: string;
  type: FeedType;
  title: string;
  body: string;
  image: string; // "" = none
  linkUrl: string;
  linkLabel: string;
  pinned: boolean;
  published: boolean;
  createdAt: string;
}

type MutationResult = { success: boolean; error?: string };

async function requireSuperAdmin(): Promise<
  { ok: true; userId: string } | { ok: false; error: string }
> {
  const session = await getSession();
  if (!session?.userId) return { ok: false, error: "Not authenticated." };
  if (session.role !== "super_admin") {
    return { ok: false, error: "Only a super admin can manage the updates feed." };
  }
  return { ok: true, userId: session.userId };
}

function normType(t: string): FeedType {
  return (FEED_TYPES as readonly string[]).includes(t) ? (t as FeedType) : "news";
}

export async function listFeedPosts(): Promise<FeedPostView[]> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return [];

  // Forgiving deploy order: if the migration hasn't run yet (table missing) or
  // the DB is briefly unavailable, degrade to an empty list instead of 500-ing
  // the whole page. Mutations still surface errors.
  try {
    const rows = await db.feedPost.findMany({
      orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
      take: 300,
    });

    return rows.map((r) => ({
      id: r.id,
      type: normType(r.type),
      title: r.title,
      body: r.body ?? "",
      image: r.image ?? "",
      linkUrl: r.linkUrl ?? "",
      linkLabel: r.linkLabel ?? "",
      pinned: r.pinned,
      published: r.published,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error("listFeedPosts failed (returning empty list):", error);
    return [];
  }
}

// ~1.4MB base64 ceiling — comfortably under MEDIUMTEXT (16MB) and keeps rows
// (and the customer-facing payload) sane. The admin UI compresses before this.
const MAX_IMAGE_CHARS = 1_400_000;

const PostInput = z
  .object({
    type: z.enum(FEED_TYPES),
    title: z.string().trim().min(2, "Give the post a title.").max(200),
    body: z.string().trim().max(5000),
    image: z
      .string()
      .trim()
      .max(MAX_IMAGE_CHARS, "That image is too large — use one under ~1 MB.")
      .refine((v) => v === "" || v.startsWith("data:image/"), {
        message: "Image must be an uploaded picture.",
      }),
    linkUrl: z
      .string()
      .trim()
      .max(500)
      .refine((v) => v === "" || /^https?:\/\//i.test(v), {
        message: "Link must start with http:// or https://",
      }),
    linkLabel: z.string().trim().max(60),
    pinned: z.boolean(),
    published: z.boolean(),
  })
  .refine((v) => v.linkUrl !== "" || v.linkLabel === "", {
    message: "Add a link URL to go with the button label.",
  });

export type FeedPostInput = z.infer<typeof PostInput>;

function dataFrom(d: FeedPostInput) {
  return {
    type: normType(d.type),
    title: d.title,
    body: d.body === "" ? null : d.body,
    image: d.image === "" ? null : d.image,
    linkUrl: d.linkUrl === "" ? null : d.linkUrl,
    linkLabel: d.linkLabel === "" ? null : d.linkLabel,
    pinned: d.pinned,
    published: d.published,
  };
}

function revalidate() {
  // Refresh the admin list after a write.
  revalidatePath("/dashboard/admins/news");
}

export async function createFeedPost(input: FeedPostInput): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  const parsed = PostInput.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid post." };

  try {
    await db.feedPost.create({
      data: { ...dataFrom(parsed.data), createdById: auth.userId },
    });
    revalidate();
    return { success: true };
  } catch (error) {
    console.error("createFeedPost failed:", error);
    return { success: false, error: "Could not create the post." };
  }
}

export async function updateFeedPost(id: string, input: FeedPostInput): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing post id." };
  const parsed = PostInput.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid post." };

  try {
    await db.feedPost.update({ where: { id }, data: dataFrom(parsed.data) });
    revalidate();
    return { success: true };
  } catch (error) {
    console.error("updateFeedPost failed:", error);
    return { success: false, error: "Could not update the post." };
  }
}

export async function toggleFeedPost(id: string, published: boolean): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing post id." };
  try {
    await db.feedPost.update({ where: { id }, data: { published } });
    revalidate();
    return { success: true };
  } catch (error) {
    console.error("toggleFeedPost failed:", error);
    return { success: false, error: "Could not update the post." };
  }
}

export async function deleteFeedPost(id: string): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing post id." };
  try {
    await db.feedPost.delete({ where: { id } });
    revalidate();
    return { success: true };
  } catch (error) {
    console.error("deleteFeedPost failed:", error);
    return { success: false, error: "Could not delete the post." };
  }
}
