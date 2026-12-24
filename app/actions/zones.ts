"use server";

import { z } from "zod";
import { db } from "../lib/db";
import { getSession } from "../lib/session";

export interface ZoneAdminDTO {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface ZoneDTO {
  id: string;
  name: string;
  states: string[];
  isActive: boolean;
  // Consolidation-jurisdiction fields.
  number: number | null;
  facilityName: string | null;
  facilityAddress: string | null;
  facilityLat: number | null;
  facilityLng: number | null;
  // origin_admins assigned to this zone (read-only here; set on the Staff page).
  admins: ZoneAdminDTO[];
  freeMiles: number;
  perMile: number;
  createdAt: string;
  updatedAt: string;
}

// 50 states + DC. Pickups are US-origin only, so this is the valid set a zone
// may contain. Kept in sync with the wizard's client list (pickup-wizard.js).
const US_STATES = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID",
  "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO",
  "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA",
  "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
]);

const ZoneInputSchema = z.object({
  id: z.string().trim().max(64).optional(),
  name: z.string().trim().min(1).max(100),
  states: z.array(z.string()).max(60),
  isActive: z.boolean(),
  // Zone number — the invoice-number prefix (e.g. 1 → "1A35463"). Unique.
  number: z.number().int().min(1).max(9999),
  // Consolidation facility (the zone's hub). Address + optional exact coords;
  // when coords are set they become the pickup distance-surcharge origin.
  facilityName: z.string().trim().max(160).optional().or(z.literal("")),
  facilityAddress: z.string().trim().max(512).optional().or(z.literal("")),
  facilityLat: z.number().min(-90).max(90).nullable().optional(),
  facilityLng: z.number().min(-180).max(180).nullable().optional(),
  // Distance surcharge: free-mile threshold from the hub, then USD per mile.
  freeMiles: z.number().min(0).max(100000),
  perMile: z.number().min(0).max(100000),
});

type MutationResult = { success: boolean; error?: string };

// AuthN + AuthZ in the action itself — zone management is super-admin only,
// never relying on middleware or the nav hiding the page.
async function requireSuperAdmin(): Promise<
  { ok: true; userId: string } | { ok: false; error: string }
> {
  const session = await getSession();
  if (!session?.userId) return { ok: false, error: "Not authenticated." };
  if (session.role !== "super_admin") {
    return { ok: false, error: "Only a super admin can manage service zones." };
  }
  return { ok: true, userId: session.userId };
}

// Prisma returns Json as a deserialized value already; tolerate a string too.
function toStateArray(raw: unknown): string[] {
  const arr = typeof raw === "string" ? safeJson(raw) : raw;
  if (!Array.isArray(arr)) return [];
  return arr.map((s) => String(s).toUpperCase().trim()).filter(Boolean);
}
function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

export interface GeocodeResult {
  lat: number;
  lng: number;
  label?: string;
}

// DECIMAL(10,7) in the DB — keep the stored precision consistent.
function round7(n: number): number {
  return Math.round(n * 1e7) / 1e7;
}

async function fetchJsonWithTimeout(url: string, ms = 5000): Promise<unknown | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "AnkrahFL-Pricing/1.0" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null; // network/abort/parse — fail soft, caller falls back
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Geocode a US facility address to [lat, lng] with free, keyless services —
 * the same ones pickup_pricing.php uses, so admin-entered coords line up with
 * the surcharge engine. Tries the US Census one-line geocoder first
 * (address-level, most precise for a street address), then Zippopotam by ZIP
 * (centroid) as a fallback. Returns null on any failure so the caller can fall
 * back to a manual entry or the global hub.
 */
async function geocodeUsAddress(address: string): Promise<GeocodeResult | null> {
  const addr = address.trim();
  if (addr === "") return null;

  // 1) US Census one-line geocoder — address-level precision.
  const censusUrl =
    "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?" +
    new URLSearchParams({
      address: addr,
      benchmark: "Public_AR_Current",
      format: "json",
    }).toString();
  const census = (await fetchJsonWithTimeout(censusUrl)) as
    | { result?: { addressMatches?: Array<{ coordinates?: { x?: unknown; y?: unknown }; matchedAddress?: string }> } }
    | null;
  const match = census?.result?.addressMatches?.[0];
  if (match?.coordinates) {
    const lat = Number(match.coordinates.y); // y = latitude
    const lng = Number(match.coordinates.x); // x = longitude
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { lat: round7(lat), lng: round7(lng), label: match.matchedAddress };
    }
  }

  // 2) Zippopotam — ZIP centroid fallback (works even with just a ZIP).
  const zip = addr.match(/\b(\d{5})(?:-\d{4})?\b/)?.[1];
  if (zip) {
    const zp = (await fetchJsonWithTimeout(`https://api.zippopotam.us/us/${zip}`)) as
      | { places?: Array<{ latitude?: unknown; longitude?: unknown; "place name"?: string; "state abbreviation"?: string }> }
      | null;
    const place = zp?.places?.[0];
    if (place) {
      const lat = Number(place.latitude);
      const lng = Number(place.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const label = place["place name"] && place["state abbreviation"]
          ? `${place["place name"]}, ${place["state abbreviation"]} ${zip}`
          : undefined;
        return { lat: round7(lat), lng: round7(lng), label };
      }
    }
  }

  return null;
}

/**
 * Super-admin-only: geocode a facility address so the Settings form can
 * auto-fill the coordinate fields as the admin types the address. Returns null
 * when the address can't be resolved (the form keeps the fields blank and the
 * surcharge engine falls back to the facility address or the global hub).
 */
export async function geocodeAddress(address: string): Promise<GeocodeResult | null> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return null;
  if (typeof address !== "string") return null;
  return geocodeUsAddress(address);
}

export async function getZones(): Promise<ZoneDTO[]> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return [];

  const rows = await db.zones.findMany({ orderBy: [{ number: "asc" }, { name: "asc" }] });

  // Assigned origin staff (admins + drivers) per zone (read-only here; managed
  // on the Staff page).
  const staff = await db.user.findMany({
    where: { role: { in: ["origin_admin", "o_driver"] }, NOT: { zoneId: null } },
    select: { id: true, name: true, email: true, role: true, zoneId: true },
  });
  const adminsByZone = new Map<string, ZoneAdminDTO[]>();
  for (const a of staff) {
    if (!a.zoneId) continue;
    const list = adminsByZone.get(a.zoneId) ?? [];
    list.push({ id: a.id, name: a.name, email: a.email, role: a.role });
    adminsByZone.set(a.zoneId, list);
  }

  return rows.map((z) => ({
    id: z.id,
    name: z.name,
    states: toStateArray(z.states),
    isActive: z.isActive,
    number: z.number ?? null,
    facilityName: z.facilityName ?? null,
    facilityAddress: z.facilityAddress ?? null,
    facilityLat: z.facilityLat != null ? Number(z.facilityLat) : null,
    facilityLng: z.facilityLng != null ? Number(z.facilityLng) : null,
    admins: adminsByZone.get(z.id) ?? [],
    freeMiles: Number(z.freeMiles),
    perMile: Number(z.perMile),
    createdAt: z.createdAt.toISOString(),
    updatedAt: z.updatedAt.toISOString(),
  }));
}

export interface AssignableZone {
  id: string;
  number: number | null;
  name: string;
}

// Minimal active-zone list for the Staff zone-assignment dropdown. Readable by
// origin_admin + super_admin so the form can render; the actual assignment is
// still honored only for a super_admin (see users/actions.ts).
export async function listAssignableZones(): Promise<AssignableZone[]> {
  const session = await getSession();
  if (!session?.userId) return [];
  if (session.role !== "super_admin" && session.role !== "origin_admin") return [];
  const rows = await db.zones.findMany({
    where: { isActive: true },
    orderBy: [{ number: "asc" }, { name: "asc" }],
    select: { id: true, number: true, name: true },
  });
  return rows.map((z) => ({ id: z.id, number: z.number ?? null, name: z.name }));
}

export async function saveZone(input: {
  id?: string;
  name: string;
  states: string[];
  isActive: boolean;
  number: number;
  facilityName?: string;
  facilityAddress?: string;
  facilityLat?: number | null;
  facilityLng?: number | null;
  freeMiles: number;
  perMile: number;
}): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };

  const parsed = ZoneInputSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Please provide a name, a zone number, and valid states." };
  }

  // Normalize, de-dupe, and validate every state against the US set.
  const states = [
    ...new Set(parsed.data.states.map((s) => s.toUpperCase().trim()).filter(Boolean)),
  ];
  const invalid = states.filter((s) => !US_STATES.has(s));
  if (invalid.length) {
    return { success: false, error: `Not valid US state code(s): ${invalid.join(", ")}` };
  }
  // An active zone with no states would silently service nowhere.
  if (parsed.data.isActive && states.length === 0) {
    return { success: false, error: "An active zone must include at least one state." };
  }
  // An active zone IS the surcharge origin for its states — it must have a
  // facility (an address, or exact coordinates) so no booking ever falls back
  // to the global company hub. The address alone is enough (it's geocoded on
  // save); coordinates alone also qualify.
  const hasFacilityAddress = (parsed.data.facilityAddress?.trim() ?? "") !== "";
  const hasFacilityCoords =
    parsed.data.facilityLat != null && parsed.data.facilityLng != null;
  if (parsed.data.isActive && !hasFacilityAddress && !hasFacilityCoords) {
    return {
      success: false,
      error: "An active zone needs a consolidation facility — add its address (coordinates fill in automatically). It's the pickup surcharge origin.",
    };
  }

  try {
    // A state belongs to at most one zone — that's what makes a booking map to a
    // single consolidation zone (and a single invoice prefix). Reject a state
    // already owned by ANOTHER zone.
    const others = await db.zones.findMany({
      where: parsed.data.id ? { NOT: { id: parsed.data.id } } : {},
      select: { name: true, states: true, number: true },
    });
    const claimed = new Map<string, string>(); // state -> zone name
    for (const o of others) {
      for (const s of toStateArray(o.states)) claimed.set(s, o.name);
    }
    const conflicts = states.filter((s) => claimed.has(s));
    if (conflicts.length) {
      const detail = conflicts.map((s) => `${s} (in "${claimed.get(s)}")`).join(", ");
      return { success: false, error: `These states already belong to another zone: ${detail}` };
    }
    // Zone number is the invoice prefix — it must be unique.
    if (others.some((o) => o.number === parsed.data.number)) {
      return { success: false, error: `Zone number ${parsed.data.number} is already used by another zone.` };
    }

    const facilityAddress = parsed.data.facilityAddress?.trim() || null;
    let facilityLat = parsed.data.facilityLat ?? null;
    let facilityLng = parsed.data.facilityLng ?? null;

    // Auto-fill coordinates from the facility address when the admin didn't
    // enter them (the UI geocodes on address blur; this is the server-side
    // safety net so a saved facility always has a precise surcharge origin).
    if (facilityAddress && (facilityLat === null || facilityLng === null)) {
      const geo = await geocodeUsAddress(facilityAddress);
      if (geo) {
        facilityLat = geo.lat;
        facilityLng = geo.lng;
      }
    }

    const data = {
      name: parsed.data.name,
      states,
      isActive: parsed.data.isActive,
      number: parsed.data.number,
      facilityName: parsed.data.facilityName?.trim() || null,
      facilityAddress,
      facilityLat,
      facilityLng,
      freeMiles: parsed.data.freeMiles,
      perMile: parsed.data.perMile,
    };

    if (parsed.data.id) {
      await db.zones.update({ where: { id: parsed.data.id }, data });
    } else {
      await db.zones.create({ data: { id: crypto.randomUUID(), ...data } });
    }
    return { success: true };
  } catch (error) {
    console.error("saveZone failed:", error); // detail server-side only
    return { success: false, error: "Could not save the zone." };
  }
}

export async function deleteZone(id: string): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id || typeof id !== "string") {
    return { success: false, error: "No zone selected." };
  }

  try {
    await db.zones.delete({ where: { id } });
    return { success: true };
  } catch (error) {
    console.error("deleteZone failed:", error);
    return { success: false, error: "Could not delete the zone." };
  }
}
