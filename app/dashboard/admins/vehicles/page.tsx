import React from "react";
import { db } from "./../../../lib/db";
import { getCurrentUserSession } from "@/app/actions/auth";
import {
  getZoneViewScope,
  zoneInvoiceWhere,
  type ZoneScopeInput,
} from "@/app/lib/zone-scope";
import styles from "../../styles/dashboard.module.css";
import VehicleQuotesTableClient from "./VehicleQuotesTableClient";

const prisma = db;

function toTitleCase(str: string): string {
  return str
    .toLowerCase()
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

async function getVehicleQuoteRequests(scope: ZoneScopeInput) {
  try {
    const allRequests = await prisma.vehicleQuoteRequest.findMany({
      orderBy: { createdAt: "desc" },
    });

    // Zone scope: a request belongs to the hub the customer chose to drop the
    // vehicle at (dropOffZoneId). Legacy requests with no chosen hub fall back
    // to the zone that owns their pickup state. A super_admin sees all (or the
    // one zone picked in the "Viewing" switcher); a zone admin sees only their
    // zone; an unassigned admin sees nothing.
    const targetZoneId = zoneInvoiceWhere(scope).zoneId; // undefined = all zones
    let requests = allRequests;
    if (targetZoneId !== undefined) {
      // Map each active zone's states → zoneId once (for the legacy fallback).
      const activeZones = await prisma.zones.findMany({
        where: { isActive: true },
        select: { id: true, states: true },
      });
      const stateToZone = new Map<string, string>();
      for (const z of activeZones) {
        const states = Array.isArray(z.states)
          ? (z.states as unknown[]).map((s) => String(s).toUpperCase().trim())
          : [];
        for (const s of states) if (s) stateToZone.set(s, z.id);
      }
      const effectiveZone = (r: (typeof allRequests)[number]): string | null => {
        if (r.dropOffZoneId) return r.dropOffZoneId;
        const code = String(r.pickupState ?? "").trim().slice(0, 2).toUpperCase();
        return stateToZone.get(code) ?? null;
      };
      requests = allRequests.filter((r) => effectiveZone(r) === targetZoneId);
    }

    // Safely extract all linked invoice numbers
    const bookedInvoiceNumbers = requests
      .map((r) => r.bookedInvoiceNumber)
      .filter((n): n is string => Boolean(n));

    // Batch query linked invoices to map states. items included -- this is
    // the piece PrintInvoiceQRModal needs (id, itemType, quantity per
    // invoice) to actually render the QR label instead of showing "No
    // manifest items to print."
    const linkedInvoices = bookedInvoiceNumbers.length
      ? await prisma.invoice.findMany({
          where: { invoiceNumber: { in: bookedInvoiceNumbers } },
          select: {
            id: true,
            invoiceNumber: true,
            status: true,
            // Cargo only — never print a QR label for a money line (surcharge/tax/discount).
            items: { where: { isCharge: false }, select: { id: true, itemType: true, quantity: true } },
          },
        })
      : [];

    const invoiceByNumber = new Map(
      linkedInvoices.map((inv) => [inv.invoiceNumber, inv]),
    );

    return requests.map((request) => {
      const linkedInvoice = request.bookedInvoiceNumber
        ? invoiceByNumber.get(request.bookedInvoiceNumber)
        : undefined;

      const rawInvoiceStatus = linkedInvoice?.status ?? null;
      const normalizedInvoiceStatus = rawInvoiceStatus
        ? toTitleCase(rawInvoiceStatus)
        : null;

      return {
        ...request,
        status: request.status ? request.status.toLowerCase() : "new",
        quotedAmount:
          request.quotedAmount !== null ? Number(request.quotedAmount) : null,
        createdAt: request.createdAt.toISOString(),
        updatedAt: request.updatedAt.toISOString(),
        quotedAt: request.quotedAt ? request.quotedAt.toISOString() : null,
        linkedInvoiceId: linkedInvoice?.id ?? null,
        linkedInvoiceStatus: normalizedInvoiceStatus,
        linkedInvoiceItems: linkedInvoice?.items ?? [],
      };
    });
  } catch (error) {
    console.error("Failed to fetch vehicle quote requests:", error);
    return [];
  }
}

export default async function VehicleQuotesDashboardPage() {
  const session = await getCurrentUserSession();

  if (!session || !session.id) {
    return (
      <div className={styles.container}>
        <p>Access Denied: Please log in.</p>
      </div>
    );
  }

  if (session.role !== "origin_admin" && session.role !== "super_admin") {
    return (
      <div className={styles.container}>
        <p>
          Access Unauthorized: This dashboard is restricted to origin admins.
        </p>
      </div>
    );
  }

  // Zone scope: origin_admin → their zone's states; super_admin → all, or the
  // one zone they picked in the "Viewing" switcher.
  const vehicleQuoteRequests = await getVehicleQuoteRequests(
    await getZoneViewScope(),
  );

  return (
    <div className={styles.container}>
      <VehicleQuotesTableClient vehicleQuoteRequests={vehicleQuoteRequests} />
    </div>
  );
}
