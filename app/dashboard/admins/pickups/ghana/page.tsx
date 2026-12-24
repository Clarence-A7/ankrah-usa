import React from "react";
import { db } from "../../../../lib/db";
import { getCurrentUserSession } from "@/app/actions/auth";
import { zoneInvoiceWhere, getZoneViewScope, type ZoneScopeInput } from "@/app/lib/zone-scope";
import styles from "../../../styles/dashboard.module.css";
import PickupsTableClient from "./PickupsTableClient";

const prisma = db;

async function getInvoicesManifest(session: ZoneScopeInput) {
  try {
    const invoices = await prisma.invoice.findMany({
      // Zone scope: an origin_admin sees only their zone; super_admin sees all.
      where: { ...zoneInvoiceWhere(session) },
      // Cargo only — surcharge/tax/discount are money, not manifest items.
      include: {
        items: { where: { isCharge: false } },
        // Contracted-carrier assignment (null for employed-driver pickups).
        carrierDispatch: {
          select: {
            id: true,
            driverName: true,
            carrierCompany: true,
            status: true,
            plate: true,
            agreementStatus: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    // Resolve both pickup- and delivery-driver refs to names (ref may be a
    // staffId or a user id), for the invoice modal's driver lines.
    const driverRefs = Array.from(
      new Set(
        invoices
          .flatMap((invoice) => [invoice.pickupDriver, invoice.deliveryDriver])
          .filter((id): id is string => Boolean(id)),
      ),
    );

    const drivers = driverRefs.length
      ? await prisma.user.findMany({
          where: {
            OR: [{ staffId: { in: driverRefs } }, { id: { in: driverRefs } }],
          },
          select: { id: true, staffId: true, name: true },
        })
      : [];

    const driverNameByRef = new Map<string, string>();
    for (const d of drivers) {
      if (d.staffId) driverNameByRef.set(d.staffId, d.name);
      driverNameByRef.set(d.id, d.name);
    }

    return invoices.map((invoice) => ({
      ...invoice,
      amountPaid: invoice.amountPaid ? Number(invoice.amountPaid) : 0,
      amountDue: invoice.amountDue ? Number(invoice.amountDue) : 0,
      // Invoice.declaredValue is a Prisma Decimal; the `...invoice` spread would
      // otherwise pass it to the client component unconverted, tripping the
      // "Only plain objects can be passed to Client Components" warning.
      declaredValue: invoice.declaredValue ? Number(invoice.declaredValue) : null,
      items: invoice.items.map((item) => ({
        ...item,
        unitPrice: item.unitPrice ? Number(item.unitPrice) : 0,
        price: item.unitPrice ? Number(item.unitPrice) : 0,
      })),
      createdAt: invoice.createdAt.toISOString(),
      updatedAt: invoice.updatedAt.toISOString(),
      scheduledPickupAt: invoice.scheduledPickupAt
        ? invoice.scheduledPickupAt.toISOString()
        : null,
      driverName: invoice.pickupDriver
        ? (driverNameByRef.get(invoice.pickupDriver) ?? invoice.pickupDriver)
        : invoice.carrierDispatch
          ? `${invoice.carrierDispatch.driverName} (carrier)`
          : null,
      // Explicit pickup/delivery driver names for the invoice modal. Pickup is
      // carrier-aware (employed name, or "<name> (carrier)"); delivery resolves
      // the deliveryDriver ref. Kept separate from the table's driverName.
      pickupDriverName: invoice.pickupDriver
        ? (driverNameByRef.get(invoice.pickupDriver) ?? invoice.pickupDriver)
        : invoice.carrierDispatch
          ? `${invoice.carrierDispatch.driverName} (carrier${
              invoice.carrierDispatch.carrierCompany
                ? `, ${invoice.carrierDispatch.carrierCompany}`
                : ""
            })`
          : null,
      deliveryDriverName: invoice.deliveryDriver
        ? (driverNameByRef.get(invoice.deliveryDriver) ?? invoice.deliveryDriver)
        : null,
      // Contracted-carrier fields (null for employed pickups) — drive the
      // "contracted" badge and the Change-carrier action in the table.
      carrierDispatchId: invoice.carrierDispatchId,
      carrierDriverName: invoice.carrierDispatch?.driverName ?? null,
      carrierCompany: invoice.carrierDispatch?.carrierCompany ?? null,
      carrierStatus: invoice.carrierDispatch?.status ?? null,
      carrierAgreementStatus: invoice.carrierDispatch?.agreementStatus ?? null,
      carrierPlate: invoice.carrierDispatch?.plate ?? null,
    }));
  } catch (error) {
    console.error("Failed to fetch invoices:", error);
    return [];
  }
}

export default async function PickupsDashboardPage() {
  const session = await getCurrentUserSession();

  if (!session || !session.id) {
    return (
      <div className={styles.container}>
        <p>Access Denied: Please log in.</p>
      </div>
    );
  }

  if (
    session.role !== "origin_admin" &&
    session.role !== "super_admin" &&
    session.role !== "ADMIN"
  ) {
    return (
      <div className={styles.container}>
        <p>
          Access Unauthorized: This dashboard is restricted to origin admins.
        </p>
      </div>
    );
  }

  // Zone scope: origin_admin → their own zone; super_admin → all, or the one
  // zone they picked in the "Viewing" switcher.
  const invoicesData = await getInvoicesManifest(await getZoneViewScope());

  return (
    <div className={styles.container}>
      <PickupsTableClient invoicesData={invoicesData} />
    </div>
  );
}
