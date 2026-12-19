import "server-only";
import { db } from "./db";

export interface ResolvedZone {
  id: string;
  number: number | null;
  name: string;
}

// Resolve the consolidation zone that owns a US state (the first two letters of
// the pickup state, uppercased). Mirrors the PHP `zone_for_state()` helper used
// by the booking endpoints — a state belongs to at most one active zone (the
// zone editor enforces disjoint `states`). Returns null when no active zone
// claims the state.
export async function zoneForState(state: string | null | undefined): Promise<ResolvedZone | null> {
  const code = String(state ?? "").trim().slice(0, 2).toUpperCase();
  if (code.length < 2) return null;

  const zones = await db.zones.findMany({
    where: { isActive: true },
    select: { id: true, number: true, name: true, states: true },
  });

  for (const z of zones) {
    const states = Array.isArray(z.states)
      ? (z.states as unknown[]).map((s) => String(s).toUpperCase().trim())
      : [];
    if (states.includes(code)) {
      return { id: z.id, number: z.number ?? null, name: z.name };
    }
  }
  return null;
}

// Resolve a zone directly by its id (the customer-chosen drop-off hub on a
// vehicle request). Returns null for an empty id or one that no longer names an
// active zone, so callers can fall back to the pickup-state zone.
export async function zoneById(id: string | null | undefined): Promise<ResolvedZone | null> {
  const zoneId = String(id ?? "").trim();
  if (zoneId === "") return null;

  const z = await db.zones.findFirst({
    where: { id: zoneId, isActive: true },
    select: { id: true, number: true, name: true },
  });
  return z ? { id: z.id, number: z.number ?? null, name: z.name } : null;
}

// Build a zone-based invoice number: `{zoneNumber}A{5 random digits}`, e.g.
// "1A35463". Falls back to the state prefix (legacy "PA#####") when the state
// maps to no zone, or to a zone without a number — so booking never fails on a
// mis-configured zone. Uniqueness is the caller's responsibility (retry loop).
export function buildZoneInvoiceNumber(
  zone: ResolvedZone | null,
  fallbackState: string,
): string {
  const rand = Math.floor(10000 + Math.random() * 90000); // 5 digits
  if (zone && zone.number != null) {
    return `${zone.number}A${rand}`;
  }
  const prefix = String(fallbackState ?? "US").trim().slice(0, 2).toUpperCase() || "US";
  return `${prefix}${rand}`;
}
