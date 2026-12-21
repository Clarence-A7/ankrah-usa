"use server";

import { z } from "zod";
import { db } from "../lib/db";
import { getSession } from "../lib/session";
import {
  newActivityToken,
  sha256Hex,
  listActivityTokensFor,
  type ActivityTokenView,
} from "../lib/dashboard/activity-token";

// Super-admin management of activity-count widget tokens (see
// app/lib/dashboard/activity-token.ts). Each token is scoped to the super_admin
// who created it and only ever reads /api/activity/counts.

type CreateResult =
  | { success: true; token: string; view: ActivityTokenView }
  | { success: false; error: string };
type MutationResult = { success: boolean; error?: string };

async function requireSuperAdmin(): Promise<
  { ok: true; userId: string } | { ok: false; error: string }
> {
  const session = await getSession();
  if (!session?.userId) return { ok: false, error: "Not authenticated." };
  if (session.role !== "super_admin") {
    return { ok: false, error: "Only a super admin can manage widget tokens." };
  }
  return { ok: true, userId: session.userId };
}

export async function listActivityTokens(): Promise<ActivityTokenView[]> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return [];
  try {
    return await listActivityTokensFor(auth.userId);
  } catch (error) {
    // Forgiving deploy order: if the table isn't there yet, render an empty
    // list instead of 500-ing the whole Settings page.
    console.error("listActivityTokens failed (returning empty list):", error);
    return [];
  }
}

const LabelInput = z.object({
  label: z.string().trim().min(1, "Give the token a label.").max(80),
});

export async function createActivityToken(input: {
  label: string;
}): Promise<CreateResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  const parsed = LabelInput.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid label." };
  }

  // Keep a small ceiling on live tokens per admin — revoke before adding more.
  try {
    const live = await db.activityCountToken.count({
      where: { userId: auth.userId, revokedAt: null },
    });
    if (live >= 10) {
      return {
        success: false,
        error: "You already have 10 active tokens. Revoke one before creating another.",
      };
    }
  } catch {
    /* if the count fails we still try the create below, which will surface it */
  }

  const raw = newActivityToken();
  try {
    const row = await db.activityCountToken.create({
      data: {
        userId: auth.userId,
        tokenHash: sha256Hex(raw),
        label: parsed.data.label,
      },
      select: { id: true, label: true, createdAt: true, lastUsedAt: true, revokedAt: true },
    });
    return {
      success: true,
      token: raw, // shown ONCE — never retrievable again
      view: {
        id: row.id,
        label: row.label,
        createdAt: row.createdAt.toISOString(),
        lastUsedAt: null,
        revoked: false,
        tokenPreview: `ankw_…${sha256Hex(raw).slice(-4)}`,
      },
    };
  } catch (error) {
    console.error("createActivityToken failed:", error);
    return { success: false, error: "Could not create the token." };
  }
}

export async function revokeActivityToken(id: string): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing token id." };
  try {
    // Scope the update to this owner so an admin can only revoke their own.
    const res = await db.activityCountToken.updateMany({
      where: { id, userId: auth.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (res.count === 0) {
      return { success: false, error: "Token not found or already revoked." };
    }
    return { success: true };
  } catch (error) {
    console.error("revokeActivityToken failed:", error);
    return { success: false, error: "Could not revoke the token." };
  }
}
