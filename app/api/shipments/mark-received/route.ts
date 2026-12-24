import { NextRequest, NextResponse } from "next/server";
import { db } from "../../../lib/db";
import { getCurrentUserSession } from "@/app/actions/auth";
import { assertInvoiceZoneAccess } from "../../../lib/zone-scope";

// Only origin admins may advance a shipment past collection — drivers hand
// off physical custody, but confirming arrival at the warehouse is an
// admin-verified checkpoint, not something the mobile driver flow triggers.
const ADMIN_ROLES = new Set(["origin_admin", "super_admin", "ADMIN"]);

const SOURCE_STATUS = ["Collected", "Booked"]; // status before marking received
const TARGET_STATUS = "Received At Origin";
// A contracted-carrier pickup that hasn't reached the warehouse yet. Used to tell
// when every pickup on a run has been received so the run can be completed.
const NOT_RECEIVED = ["Pending Pickup", "Collected", "Booked"];
const MAX_BATCH_SIZE = 100;

export async function PATCH(request: NextRequest) {
  const session = await getCurrentUserSession();
  if (!session || !session.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!ADMIN_ROLES.has(session.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Two accepted shapes:
  //   { invoices: [{ id, receivedItemIds: string[] }] } — per-item receipt; items
  //     NOT in receivedItemIds are recorded as short (receivedQuantity 0).
  //   { ids: string[] }                                 — legacy: all items received.
  type Target = { id: string; receivedItemIds: string[] | "all" };
  let targets: Target[] = [];
  const b = (body ?? {}) as { invoices?: unknown; ids?: unknown };
  if (Array.isArray(b.invoices)) {
    for (const row of b.invoices) {
      if (!row || typeof row !== "object") continue;
      const r = row as { id?: unknown; receivedItemIds?: unknown };
      if (typeof r.id !== "string" || !r.id.trim()) continue;
      const itemIds = Array.isArray(r.receivedItemIds)
        ? r.receivedItemIds.filter((x): x is string => typeof x === "string")
        : [];
      targets.push({ id: r.id, receivedItemIds: itemIds });
    }
  } else if (Array.isArray(b.ids)) {
    for (const id of b.ids) {
      if (typeof id === "string" && id.trim()) {
        targets.push({ id, receivedItemIds: "all" });
      }
    }
  }

  // De-dupe by invoice id (keep the first occurrence).
  const seenIds = new Set<string>();
  targets = targets.filter((t) =>
    seenIds.has(t.id) ? false : (seenIds.add(t.id), true),
  );

  if (targets.length === 0) {
    return NextResponse.json(
      { error: "Provide at least one invoice to mark received" },
      { status: 400 },
    );
  }
  if (targets.length > MAX_BATCH_SIZE) {
    return NextResponse.json(
      { error: `Cannot update more than ${MAX_BATCH_SIZE} invoices at once` },
      { status: 400 },
    );
  }

  const ids = targets.map((t) => t.id);

  // Zone scope: a zone-scoped origin_admin may only mark their own zone's
  // shipments received (super_admin may mark any).
  const zoneCheck = await assertInvoiceZoneAccess(ids, "id");
  if (!zoneCheck.ok) {
    return NextResponse.json({ error: zoneCheck.error }, { status: 403 });
  }

  try {
    const updatedCount = await db.$transaction(async (tx) => {
      const existing = await tx.invoice.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          status: true,
          carrierDispatchId: true,
          items: { select: { id: true, quantity: true, isCharge: true } },
        },
      });

      if (existing.length !== ids.length) {
        const foundIds = new Set(existing.map((inv) => inv.id));
        const missing = ids.filter((id) => !foundIds.has(id));
        throw new Error(`Shipment(s) not found: ${missing.join(", ")}`);
      }

      const notCollected = existing.filter(
        (inv) => !SOURCE_STATUS.includes(inv.status),
      );
      if (notCollected.length > 0) {
        throw new Error(
          `${notCollected.length} shipment(s) are not in "${SOURCE_STATUS.join(', ')}" status and cannot be marked received`,
        );
      }

      // Record per-item receipt (cargo only). A received item banks its full
      // quantity; an item left unchecked (physically missing) is recorded as 0 —
      // a short count tied to this invoice (and its carrier, if any).
      const byId = new Map(targets.map((t) => [t.id, t]));
      for (const inv of existing) {
        const t = byId.get(inv.id)!;
        const receiveAll = t.receivedItemIds === "all";
        const receivedSet = receiveAll
          ? null
          : new Set(t.receivedItemIds as string[]);
        for (const item of inv.items) {
          if (item.isCharge) continue;
          const received = receiveAll || receivedSet!.has(item.id);
          await tx.manifestItem.update({
            where: { id: item.id },
            data: { receivedQuantity: received ? item.quantity : 0 },
          });
        }
      }

      const result = await tx.invoice.updateMany({
        where: { id: { in: ids }, status: { in: SOURCE_STATUS } },
        data: { status: TARGET_STATUS },
      });

      if (result.count !== ids.length) {
        // Someone else changed status between the read above and this write.
        throw new Error(
          "Shipment status changed concurrently — please refresh and try again",
        );
      }

      // Complete any contracted-carrier run whose pickups are now ALL received.
      // This — not the driver's drop-off tap — is what truly completes a run and
      // clears the carrier for payment.
      const dispatchIds = Array.from(
        new Set(
          existing
            .map((i) => i.carrierDispatchId)
            .filter((x): x is string => !!x),
        ),
      );
      for (const did of dispatchIds) {
        const outstanding = await tx.invoice.count({
          where: { carrierDispatchId: did, status: { in: NOT_RECEIVED } },
        });
        if (outstanding === 0) {
          await tx.carrierDispatch.updateMany({
            where: { id: did, status: { in: ["delivered", "accepted"] } },
            data: { status: "completed" },
          });
        }
      }

      return result.count;
    });

    return NextResponse.json({ updated: updatedCount, status: TARGET_STATUS });
  } catch (error) {
    console.error("Failed to mark shipments as received:", error);
    const message =
      error instanceof Error
        ? error.message
        : "Failed to update shipment status";
    return NextResponse.json({ error: message }, { status: 409 });
  }
}