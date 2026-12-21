import "server-only";
import { db } from "@/app/lib/db";

/**
 * Recent-activity feed (super_admin / company-wide).
 * ------------------------------------------------------------------
 * One time-sorted stream merged from four sources:
 *   - booking   new invoice created            (invoices.createdAt)
 *   - status    a pipeline status change       (statushistory, != Delivered)
 *   - delivery  a shipment marked Delivered     (statushistory, status = Delivered)
 *   - payment   a customer payment              (payments.createdAt)
 *
 * Deliveries are sourced from the SAME statushistory query as status
 * changes (the row whose status is "Delivered"), so a delivery is never
 * double-counted as both a status change and a delivery.
 *
 * This is deliberately NOT zone-scoped — it is the super_admin lens on the
 * whole operation. The route that exposes it gates to super_admin.
 */

export type ActivityType = "booking" | "status" | "payment" | "delivery";

export interface ActivityEvent {
  id: string;
  type: ActivityType;
  invoiceNumber: string;
  title: string;
  detail: string | null;
  amount: number | null; // payments only; null otherwise
  at: string; // ISO timestamp
}

function toNumber(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Live counts for the super_admin Home Screen widget / in-app KPI strip.
 * The four "today" counts mirror the feed's four event types; `inTransitNow`
 * is a current snapshot of shipments sealed into a container and on the water.
 * Aggregate-only — no invoice numbers, customers, or per-shipment detail —
 * so it is safe to expose to the (revocable, read-only) widget token.
 *
 * "Today" uses the server clock's calendar day, matching the rest of the
 * dashboard metrics (app/lib/dashboard/metrics.ts).
 */
export interface ActivityCounts {
  bookingsToday: number;
  statusChangesToday: number;
  deliveredToday: number;
  paymentsToday: number;
  paymentsTodayAmount: number;
  inTransitNow: number;
  at: string; // ISO timestamp of computation
}

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export async function getActivityCounts(): Promise<ActivityCounts> {
  const since = startOfToday();

  const [bookingsToday, statusChangesToday, deliveredToday, paysAgg, inTransitNow] =
    await Promise.all([
      db.invoice.count({ where: { createdAt: { gte: since } } }),
      db.statusHistory.count({
        where: { createdAt: { gte: since }, status: { not: "Delivered" } },
      }),
      db.statusHistory.count({
        where: { createdAt: { gte: since }, status: "Delivered" },
      }),
      db.payments.aggregate({
        where: { createdAt: { gte: since } },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      db.invoice.count({ where: { status: "In-Transit" } }),
    ]);

  return {
    bookingsToday,
    statusChangesToday,
    deliveredToday,
    paymentsToday: paysAgg._count._all,
    paymentsTodayAmount: toNumber(paysAgg._sum.amount),
    inTransitNow,
    at: new Date().toISOString(),
  };
}

export async function getRecentActivity(limit = 40): Promise<ActivityEvent[]> {
  // Each source is capped at `limit` before the merge, so the final
  // `limit` slice is correct no matter how the newest events are spread
  // across the four sources.
  const [bookings, history, pays] = await Promise.all([
    db.invoice.findMany({
      take: limit,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        invoiceNumber: true,
        destinationCity: true,
        createdAt: true,
      },
    }),
    db.statusHistory.findMany({
      take: limit,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        createdAt: true,
        invoice: { select: { invoiceNumber: true } },
      },
    }),
    db.payments.findMany({
      take: limit,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        invoiceNumber: true,
        amount: true,
        paymentType: true,
        createdAt: true,
      },
    }),
  ]);

  const events: ActivityEvent[] = [];

  for (const b of bookings) {
    events.push({
      id: `booking-${b.id}`,
      type: "booking",
      invoiceNumber: b.invoiceNumber,
      title: "New booking",
      detail: b.destinationCity ? `To ${b.destinationCity}` : null,
      amount: null,
      at: b.createdAt.toISOString(),
    });
  }

  for (const h of history) {
    const delivered = h.status === "Delivered";
    events.push({
      id: `status-${h.id}`,
      type: delivered ? "delivery" : "status",
      invoiceNumber: h.invoice.invoiceNumber,
      title: delivered ? "Delivered" : h.status,
      detail: null,
      amount: null,
      at: h.createdAt.toISOString(),
    });
  }

  for (const p of pays) {
    events.push({
      id: `payment-${p.id}`,
      type: "payment",
      invoiceNumber: p.invoiceNumber,
      title: "Payment received",
      detail: p.paymentType ? String(p.paymentType) : null,
      amount: toNumber(p.amount),
      at: p.createdAt.toISOString(),
    });
  }

  // Newest first. ISO strings sort lexicographically in time order.
  events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return events.slice(0, limit);
}
