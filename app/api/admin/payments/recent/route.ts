import { NextResponse } from "next/server";
import { getSession } from "@/app/lib/session";
import { db } from "@/app/lib/db";
import { getZoneInvoiceIds, getZoneViewScope } from "@/app/lib/zone-scope";

export async function GET() {
  const session = await getSession();
  if (!session?.userId) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  // Finance is super-admin only — this live feed backs the super-admin Payments
  // page. Zone admins have no payments surface.
  if (session.role !== "super_admin") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  // Honor the super-admin "Viewing" zone switcher so the feed never shows more
  // than the table beside it.
  const where: Record<string, unknown> = {};
  const zoneInvoiceIds = await getZoneInvoiceIds(await getZoneViewScope());
  if (zoneInvoiceIds !== null) {
    where.invoiceId = { in: zoneInvoiceIds };
  }

  const recent = await db.payments.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  const data = recent.map((p) => ({
    id: p.id,
    invoiceNumber: p.invoiceNumber,
    consignerName: p.consignerName,
    amount: Number(p.amount),
    paymentType: p.paymentType,
    createdAt: p.createdAt.toISOString(),
    hasPdf: Boolean(p.pdfFilename),
  }));

  return NextResponse.json({ status: "success", data });
}