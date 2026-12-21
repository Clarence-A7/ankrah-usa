import { NextResponse } from "next/server";
import { requireDashboardAccess } from "@/app/lib/dashboard/guard";
import { getRecentActivity } from "@/app/lib/dashboard/activity";

// Always compute fresh — session-scoped, near-real-time operational data
// that must never be served from a shared/edge cache.
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const auth = await requireDashboardAccess();
  if (!auth.ok) return auth.response;

  // The company-wide feed is a super_admin lens. Other dashboard roles are
  // authenticated but not entitled to cross-zone activity — fail closed with
  // a 403 (not 404; the resource exists, the caller just isn't entitled),
  // and leak no hint about their actual role.
  if (auth.session.role !== "super_admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const data = await getRecentActivity(40);

    return NextResponse.json(
      { data },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store, max-age=0, must-revalidate",
        },
      }
    );
  } catch (err) {
    // Full detail server-side only; the client never sees query shapes or
    // Prisma internals.
    console.error("[dashboard/activity] failed to load activity", err);
    return NextResponse.json(
      { error: "Failed to load recent activity" },
      { status: 500 }
    );
  }
}

// Reject other verbs explicitly instead of a generic framework 405.
export async function POST() {
  return NextResponse.json({ error: "Method not allowed" }, { status: 405 });
}
