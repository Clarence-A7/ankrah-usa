"use server";

import { db } from "../lib/db";

export interface DriverOption {
  staffId: string;
  name: string;
  phone: string | null;
}

export async function getAvailableDrivers(): Promise<DriverOption[]> {
  const drivers = await db.user.findMany({
    where: { role: "d_driver" },
    select: {
      staffId: true,
      name: true,
      phone: true,
    },
    orderBy: { name: "asc" },
  });

  // A driver with no staffId can't be a dispatch target (staffId is the key we
  // dispatch against), so drop them rather than surfacing a null-id option.
  return drivers.flatMap((d) =>
    d.staffId ? [{ staffId: d.staffId, name: d.name, phone: d.phone ?? null }] : [],
  );
}

export async function dispatchInvoices(
  invoiceNumbers: string[],
  staffId: string,
): Promise<{ success: boolean; error?: string }> {
  if (!invoiceNumbers.length || !staffId) {
    return { success: false, error: "Missing invoice numbers or driver ID." };
  }

  try {
    // ── COMPLIANCE GATE — OFAC/CSL denied-party screening ────────────────────
    // Only shipments whose screening is clear/cleared may be dispatched for
    // delivery. Anything else (pending, review, blocked, or never screened) is
    // held until a compliance user clears it in the sanctions review page.
    const CLEARED_SCREENING = ["clear", "cleared"];
    const rows = await db.invoice.findMany({
      where: { invoiceNumber: { in: invoiceNumbers } },
      select: { invoiceNumber: true, screeningStatus: true },
    });
    const dispatchable = rows
      .filter((r) => CLEARED_SCREENING.includes(r.screeningStatus ?? ""))
      .map((r) => r.invoiceNumber);
    const held = rows.length - dispatchable.length;

    if (dispatchable.length === 0) {
      return {
        success: false,
        error:
          held > 0
            ? `${held} shipment(s) are held for compliance review and cannot be dispatched until cleared.`
            : "No matching shipments found.",
      };
    }

    await db.invoice.updateMany({
      where: { invoiceNumber: { in: dispatchable } },
      data: {
        deliveryDriver: staffId,
        status: "Out_For_Delivery",
      },
    });

    return { success: true };
  } catch (error) {
    console.error("Dispatch failed:", error);
    return { success: false, error: "Failed to assign driver to invoices." };
  }
}