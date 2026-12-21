import { NextRequest, NextResponse } from "next/server";
import { requireDashboardAccess } from "@/app/lib/dashboard/guard";
import { getActivityCounts } from "@/app/lib/dashboard/activity";
import { resolveActivityToken } from "@/app/lib/dashboard/activity-token";

// Near-real-time operational numbers — never served from a shared/edge cache.
export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
};

/**
 * GET /api/activity/counts — aggregate live counts for the super_admin.
 *
 * Two authenticated callers, resolved in this order:
 *   1. A `Authorization: Bearer <token>` header → an activity-count widget
 *      token (iOS Scriptable Home Screen widget). Read-only, revocable, and
 *      re-checked against the owner's current super_admin role on every call.
 *   2. No bearer header → the dashboard session cookie (the in-app KPI strip),
 *      gated to super_admin exactly like the detailed feed.
 *
 * The body is aggregate-only (no invoice numbers, customers, or amounts beyond
 * a daily total), which is what makes the token path safe to expose.
 */
export async function GET(req: NextRequest) {
  const authz = req.headers.get("authorization");

  if (authz && authz.toLowerCase().startsWith("bearer ")) {
    // ── Token path (off-session clients only) ───────────────────────────────
    const token = await resolveActivityToken(authz.slice(7));
    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: NO_STORE }
      );
    }
  } else {
    // ── Session path (the logged-in dashboard) ──────────────────────────────
    const auth = await requireDashboardAccess();
    if (!auth.ok) return auth.response;
    if (auth.session.role !== "super_admin") {
      return NextResponse.json(
        { error: "Forbidden" },
        { status: 403, headers: NO_STORE }
      );
    }
  }

  try {
    const data = await getActivityCounts();
    return NextResponse.json({ data }, { status: 200, headers: NO_STORE });
  } catch (err) {
    console.error("[dashboard/activity/counts] failed to load counts", err);
    return NextResponse.json(
      { error: "Failed to load counts" },
      { status: 500, headers: NO_STORE }
    );
  }
}

export async function POST() {
  return NextResponse.json({ error: "Method not allowed" }, { status: 405 });
}
