import "server-only";
import crypto from "node:crypto";
import { db } from "@/app/lib/db";

/**
 * Activity-count bearer tokens.
 * ------------------------------------------------------------------
 * A revocable, read-only token that lets an off-session client (an iOS
 * Scriptable Home Screen widget) read the super-admin activity COUNTS
 * endpoint. The raw value is 256 bits of entropy, shown to the owner ONCE at
 * creation; only its SHA-256 is stored, so a DB leak never yields a live
 * token. The counts endpoint re-checks the owner's role on every call, so a
 * token is worthless the moment the owner stops being a super_admin, and a
 * leaked token is killed by revoking the row.
 *
 * Scope is deliberately tiny: these tokens authenticate ONLY /api/activity/counts
 * (aggregate numbers, no PII). They can never read the detailed feed or mutate.
 */

const TOKEN_PREFIX = "ankw_"; // "Ankrah widget" — helps a reader spot a leaked secret
const RAW_BYTES = 32; // 256-bit

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

/** A fresh raw token (prefix + 64 hex chars). Only its SHA-256 is persisted. */
export function newActivityToken(): string {
  return TOKEN_PREFIX + crypto.randomBytes(RAW_BYTES).toString("hex");
}

export interface ActivityTokenView {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
  tokenPreview: string; // e.g. "ankw_…a1b2" — never the full value
}

/**
 * Resolve a raw bearer token to its owning super_admin user id, or null.
 * Fails closed on every doubt: bad shape, unknown hash, revoked, or an owner
 * who is no longer a super_admin. Stamps lastUsedAt on success (best effort).
 */
export async function resolveActivityToken(
  raw: string | null | undefined
): Promise<{ userId: string } | null> {
  if (!raw || typeof raw !== "string") return null;
  const value = raw.trim();
  // Cheap shape guard before any DB work (prefix + 64 hex).
  if (!/^ankw_[0-9a-f]{64}$/.test(value)) return null;

  let row: { id: string; userId: string; revokedAt: Date | null } | null = null;
  try {
    row = await db.activityCountToken.findUnique({
      where: { tokenHash: sha256Hex(value) },
      select: { id: true, userId: true, revokedAt: true },
    });
  } catch (err) {
    console.error("[activity-token] lookup failed", err);
    return null;
  }
  if (!row || row.revokedAt) return null;

  // Re-check the owner's current role — a demoted/removed owner's token dies.
  let user: { role: string } | null = null;
  try {
    user = await db.user.findUnique({
      where: { id: row.userId },
      select: { role: true },
    });
  } catch (err) {
    console.error("[activity-token] owner lookup failed", err);
    return null;
  }
  if (!user || user.role !== "super_admin") return null;

  // Best-effort last-used stamp; never block the read on it.
  db.activityCountToken
    .update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {});

  return { userId: row.userId };
}

export async function listActivityTokensFor(userId: string): Promise<ActivityTokenView[]> {
  const rows = await db.activityCountToken.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, label: true, createdAt: true, lastUsedAt: true, revokedAt: true, tokenHash: true },
  });
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    createdAt: r.createdAt.toISOString(),
    lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
    revoked: r.revokedAt != null,
    // The hash is not the token, but its tail is a stable fingerprint the owner
    // can match against a note — it reveals nothing usable.
    tokenPreview: `ankw_…${r.tokenHash.slice(-4)}`,
  }));
}
