import "server-only";
import { cookies } from "next/headers";
import { db } from "./db";
import { getSession } from "./session";

// Per-zone data scoping for origin admins.
//
// A zone-scoped `origin_admin` sees and acts on only their consolidation zone's
// shipments; `super_admin` sees and acts on everything. Other roles aren't
// origin-side admins, so this module leaves them unfiltered (their own role
// checks gate them elsewhere).

export interface ZoneScopeInput {
  role: string;
  zoneId?: string | null;
}

// Roles whose data is limited to a single zone.
const ZONE_SCOPED_ROLES = new Set(["origin_admin"]);

// A zoneId that can never match a real zone (uuids), so an unassigned origin
// admin's zone-filtered query returns nothing rather than everything.
const IMPOSSIBLE_ZONE = "__no_zone__";

// True when this session is a zone-scoped origin admin (vs. a super admin who
// sees everything). Handy for UIs that show/hide zone chrome.
export function isZoneScoped(session: ZoneScopeInput | null | undefined): boolean {
  return Boolean(session && ZONE_SCOPED_ROLES.has(session.role));
}

// A Prisma `where` fragment limiting an **invoice** query to the caller's zone.
// Spread it into an existing `where`:  where: { ...other, ...zoneInvoiceWhere(session) }
// - super_admin / non-scoped roles → {} (no filter).
// - origin_admin with a zone       → { zoneId }.
// - origin_admin with no zone / no session → impossible match (empty result).
export function zoneInvoiceWhere(
  session: ZoneScopeInput | null | undefined,
): { zoneId?: string } {
  if (!session) return { zoneId: IMPOSSIBLE_ZONE };
  if (!ZONE_SCOPED_ROLES.has(session.role)) return {};
  if (session.zoneId) return { zoneId: session.zoneId };
  return { zoneId: IMPOSSIBLE_ZONE };
}

// Same fragment for a query over a model that reaches an invoice through a
// relation named `invoice` (e.g. payments, screening). Spread into that `where`.
export function zoneViaInvoiceWhere(
  session: ZoneScopeInput | null | undefined,
): { invoice?: { zoneId: string } } {
  const w = zoneInvoiceWhere(session);
  return w.zoneId ? { invoice: { zoneId: w.zoneId } } : {};
}

// The set of US state codes a session is limited to, for models that store a
// free-form pickup state (e.g. vehicle quote requests) rather than a zoneId.
// - super_admin / non-scoped roles → null  (meaning "no filter — all states").
// - origin_admin with a zone       → that zone's uppercased 2-letter states.
// - origin_admin with no zone      → [] (nothing matches).
export async function getSessionZoneStates(
  session: ZoneScopeInput | null | undefined,
): Promise<string[] | null> {
  if (!session || !ZONE_SCOPED_ROLES.has(session.role)) return null;
  if (!session.zoneId) return [];
  const zone = await db.zones.findUnique({
    where: { id: session.zoneId },
    select: { states: true },
  });
  if (!zone) return [];
  return Array.isArray(zone.states)
    ? (zone.states as unknown[]).map((s) => String(s).toUpperCase().trim()).filter(Boolean)
    : [];
}

// True when a free-form pickup state falls inside the given allowed-states set
// (null = allow all). Compares on the uppercased 2-letter prefix.
export function stateInZoneScope(
  pickupState: string | null | undefined,
  allowed: string[] | null,
): boolean {
  if (allowed === null) return true; // super_admin / unscoped
  const code = String(pickupState ?? "").trim().slice(0, 2).toUpperCase();
  return allowed.includes(code);
}

// The invoice primary keys in the caller's zone, for models that reference an
// invoice by id/number but have no Prisma relation to it (payments, screening,
// containers via their invoices, carrier dispatches via their invoices).
// Returns null when unscoped (super_admin / other roles) → caller adds no
// filter. Returns a (possibly empty) id array for a zone-scoped origin_admin.
export async function getZoneInvoiceIds(
  session: ZoneScopeInput | null | undefined,
): Promise<string[] | null> {
  if (!isZoneScoped(session)) return null;
  const rows = await db.invoice.findMany({
    where: { ...zoneInvoiceWhere(session) },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

// ---------------------------------------------------------------------------
// Super-admin "view by zone" lens.
//
// A super_admin sees everything by default, but may narrow the origin dashboards
// to a single zone via a global selector (ZoneViewSwitcher). The selection is
// kept in a cookie so it applies consistently across every scoped page, the
// metrics API and the sidebar badges — without threading a query param through
// each one. Origin admins ignore the cookie entirely; they are always locked to
// their own zone.
// ---------------------------------------------------------------------------

export const ZONE_VIEW_COOKIE = "zone_view";

// Turn a session + the super-admin's chosen zone into the effective scope the
// read helpers (zoneInvoiceWhere, getSessionZoneStates, getZoneInvoiceIds, the
// metrics queries) consume. For a super_admin who picked a zone we reuse the
// origin-admin scope shape so every existing helper filters to that one zone;
// with no pick, the super_admin stays unscoped. Everyone else keeps their own.
export function resolveZoneView(
  role: string,
  zoneId: string | null | undefined,
  selectedZoneId: string | null | undefined,
): ZoneScopeInput {
  if (role === "super_admin") {
    return selectedZoneId
      ? { role: "origin_admin", zoneId: selectedZoneId } // lens onto one zone
      : { role: "super_admin" }; // all zones
  }
  return { role, zoneId: zoneId ?? null };
}

// The effective zone scope for the CURRENT request: the caller's session plus,
// for a super_admin, their chosen zone from the cookie. Use this in origin read
// surfaces instead of building { role, zoneId } by hand, so the super-admin lens
// is honoured everywhere. Falls back to an impossible scope when unauthenticated
// (callers already gate auth, but this must never default to "see everything").
export async function getZoneViewScope(): Promise<ZoneScopeInput> {
  const session = await getSession();
  if (!session?.userId) return { role: "origin_admin", zoneId: null };
  let selected = "";
  if (session.role === "super_admin") {
    const jar = await cookies();
    const raw = (jar.get(ZONE_VIEW_COOKIE)?.value ?? "").trim();
    selected = raw && raw !== "all" ? raw : "";
  }
  return resolveZoneView(session.role, session.zoneId ?? null, selected || null);
}

// Mutation guard: may the current session act on these invoices?
// super_admin → always; a zone-scoped origin_admin → only if every target
// invoice is in their own zone. The admin's zone is read fresh from the DB so a
// revoked/reassigned zone takes effect immediately (not from the possibly-stale
// JWT). `by` selects whether the ids are invoice primary keys or invoiceNumbers.
export async function assertInvoiceZoneAccess(
  ids: string[],
  by: "id" | "invoiceNumber" = "id",
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session?.userId) return { ok: false, error: "Not authenticated." };
  if (session.role === "super_admin") return { ok: true };
  // Only origin admins are zone-scoped; everyone else is gated by their own
  // role check at the call site, so don't add a zone constraint here.
  if (!ZONE_SCOPED_ROLES.has(session.role)) return { ok: true };

  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { zoneId: true },
  });
  const myZone = me?.zoneId ?? null;
  if (!myZone) {
    return { ok: false, error: "Your account isn't assigned to a zone yet." };
  }

  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return { ok: true };

  // Count targets NOT in my zone (a null zoneId counts as outside → blocked).
  const outside = await db.invoice.count({
    where: {
      ...(by === "id" ? { id: { in: unique } } : { invoiceNumber: { in: unique } }),
      NOT: { zoneId: myZone },
    },
  });
  if (outside > 0) {
    return { ok: false, error: "One or more shipments are outside your zone." };
  }
  return { ok: true };
}
