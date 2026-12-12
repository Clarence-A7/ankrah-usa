// app/dashboard/drivers/origin/my-pickups/page.tsx
import React from "react";
import { db } from "../../../../lib/db";
import { getCurrentUserSession } from "@/app/actions/auth";
import styles from "../../../styles/my-pickups.module.css";
import Image from "next/image";
import MyPickupsClient from "./MyPickupsClient";
import { compareRunFarthestFirst, maskConsignerName } from "../../../../lib/pickup-run";

// Contact, location, payment and manifest for a completed pickup (Received At
// Origin and beyond — the DELIVERED tab) are stripped server-side so they never
// reach the driver's browser. The consigner/consignee NAME is retained so the
// driver can still search completed pickups by name; the card still hides it.
const ORIGIN_PIPELINE = [
  "BOOKED", "READY_FOR_PICKUP", "PENDING_PICKUP", "COLLECTED", "RECEIVED_AT_ORIGIN",
  "READY_FOR_SHIPMENT", "IN_TRANSIT", "ARRIVED", "CLEARED", "READY_FOR_DELIVERY",
  "RETURNED_TO_HUB", "OUT_FOR_DELIVERY", "DELIVERED",
];
function normalizePickupStatus(s: string): string {
  return s.trim().toUpperCase().replace(/[\s-]+/g, "_");
}
function isReceivedAtHubOrBeyond(status: string): boolean {
  const idx = ORIGIN_PIPELINE.indexOf(normalizePickupStatus(status));
  const hubIdx = ORIGIN_PIPELINE.indexOf("RECEIVED_AT_ORIGIN");
  return idx !== -1 && idx >= hubIdx;
}

async function getDriverAssignedPickups(staffIdString: string) {
  try {
    if (!staffIdString) return [];
    const cleanStaffId = staffIdString.trim();

    const shipments = await db.invoice.findMany({
      where: {
        pickupDriver: cleanStaffId,
      },
      include: {
        // All items: cargo is shown on the card (filtered below); the charge
        // lines carry the stored pickup distance used to order the run.
        items: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    // Order the active to-collect run (anything before Received At Origin)
    // farthest-from-hub first, so the driver works inward and ends nearest the
    // facility — the same ordering the contracted-carrier run uses
    // (app/lib/pickup-run.ts). Hub-and-beyond history stays newest-first.
    const active = shipments.filter((s) => !isReceivedAtHubOrBeyond(s.status || "Booked"));
    const history = shipments.filter((s) => isReceivedAtHubOrBeyond(s.status || "Booked"));
    active.sort(compareRunFarthestFirst);
    const orderedShipments = [...active, ...history];

    return orderedShipments.map((shipment) => {
      const status = shipment.status || "Booked";
      const redact = isReceivedAtHubOrBeyond(status);
      return {
        id: shipment.id,
        invoiceNumber: shipment.invoiceNumber,
        status,
        shipmentMode: redact ? "" : shipment.shipmentMode || "OCEAN",
        containerId: shipment.containerId || null,
        pickupStreet: redact ? "" : shipment.pickupStreet || "",
        pickupCity: redact ? "" : shipment.pickupCity || "",
        pickupState: redact ? "" : shipment.pickupState || "",
        pickupZip: redact ? "" : shipment.pickupZip || "",
        destinationCity: redact ? "" : shipment.destinationCity || "Ghana",
        // Surname masked driver-side ("Michael Page" → "Michael P"); the full
        // last name never reaches the driver's browser (so search is by the
        // masked name too). See app/lib/pickup-run.ts.
        consignerName: maskConsignerName(shipment.consignerName),
        consignerPhone: redact ? "" : shipment.consignerPhone || "",
        consignerEmail: redact ? "" : shipment.consignerEmail || "",
        consigneeName: shipment.consigneeName || "", // kept for name search; hidden on the card
        consigneePhone: redact ? "" : shipment.consigneePhone || "",
        // Compliance: whether an in-person photo-ID check is required (>= $5,000)
        // and whether it's been recorded. Drives the driver's ID prompt below.
        idCheckStatus: shipment.idCheckStatus || "not_required",
        amountPaid: redact ? 0 : shipment.amountPaid ? Number(shipment.amountPaid) : 0,
        amountDue: redact ? 0 : shipment.amountDue ? Number(shipment.amountDue) : 0,
        createdAt: shipment.createdAt.toISOString(),
        updatedAt: shipment.updatedAt.toISOString(),
        items: redact
          ? []
          : (shipment.items || [])
              .filter((item) => !item.isCharge)
              .map((item) => ({
                id: item.id,
                itemType: item.itemType,
                quantity: item.quantity,
              })),
      };
    });
  } catch (error) {
    console.error(
      "Database operational fault inside driver pickups lookup query:",
      error,
    );
    return [];
  }
}

export default async function MyPickupsPage() {
  const session = await getCurrentUserSession();

  if (!session || !session.id) {
    return (
      <div className={styles.appViewContainer}>
        <div className={styles.emptyManifestNotice}>
          <p>Access Denied: Please log in to view assigned driver manifests.</p>
        </div>
      </div>
    );
  }

  if (
    session.role !== "o_driver" &&
    session.role !== "d_driver" &&
    session.role !== "DRIVER" &&
    session.role !== "origin_admin" &&
    session.role !== "super_admin" &&
    session.role !== "ADMIN"
  ) {
    return (
      <div className={styles.appViewContainer}>
        <div className={styles.emptyManifestNotice}>
          <p>
            Access Unauthorized: Profile role does not possess driver routing
            access.
          </p>
        </div>
      </div>
    );
  }

  const userProfile = await db.user.findUnique({
    where: { id: session.id },
    select: { staffId: true },
  });

  if (!userProfile || !userProfile.staffId) {
    return (
      <div className={styles.appViewContainer}>
        <div className={styles.emptyManifestNotice}>
          <p>
            Error: Driver profile is missing a registered Staff ID tracking
            code.
          </p>
        </div>
      </div>
    );
  }

  const shipmentsData = await getDriverAssignedPickups(userProfile.staffId);

  return (
    <div className={styles.appViewContainer}>
      <div className={styles.dashboardActionHeadingRow}>
        {/*<div className={styles.brandWrapper}>
          <Image
            src="/ankrahWhite.svg"
            alt="Ankrah Logo"
            width={50} // Adjust width to fit your sidebar design
            height={50} // Adjust height to scale proportionally
            priority // Ensures the logo loads immediately without flashing
            className={styles.brandLogo}
          />
        </div>*/}
        <h2 className={styles.viewSectionTitle}>My Assigned Cargo Pickups</h2>
      </div>

      {shipmentsData.length === 0 ? (
        <div className={styles.emptyManifestNotice}>
          <p>
            No cargo shipments currently assigned to your Staff ID (
            {userProfile.staffId}).
          </p>
        </div>
      ) : (
        <div className={styles.pageData}>
          <MyPickupsClient shipmentsData={shipmentsData} />
        </div>
      )}
    </div>
  );
}
