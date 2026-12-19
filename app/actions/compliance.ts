// app/actions/compliance.ts
"use server";

import { z } from "zod";
import { db } from "../lib/db";
import { getSession } from "../lib/session";
import { zoneInvoiceWhere, getZoneViewScope, assertInvoiceZoneAccess } from "../lib/zone-scope";

const COMPLIANCE_ROLES = ["origin_admin", "super_admin"];
// ID checks are recorded at pickup/intake, so pickup drivers may attest too.
const ID_CHECK_ROLES = ["origin_admin", "super_admin", "o_driver"];

const InvoiceNumberSchema = z.string().trim().min(3).max(40).regex(/^[A-Za-z0-9-]+$/);

export interface FlaggedResult {
  subjectType: string;
  nameScreened: string;
  country: string | null;
  matchStatus: string;
  topScore: number | null;
  matchName: string | null;
  matchList: string | null;
  payload: string | null;
  screenedAt: string;
}

export interface FlaggedShipment {
  invoiceNumber: string;
  consignerName: string;
  consigneeName: string;
  destinationCity: string;
  amountDue: number;
  screeningStatus: string;
  screeningCheckedAt: string | null;
  results: FlaggedResult[];
}

/**
 * Shipments awaiting compliance review: screeningStatus pending (unscreened /
 * API error) or review (potential denied-party match). Includes the logged
 * screening results so the reviewer sees exactly what hit and on which list.
 */
export async function listFlaggedShipments(): Promise<FlaggedShipment[]> {
  const session = await getSession();
  if (!session?.userId || !COMPLIANCE_ROLES.includes(session.role)) return [];

  const rows = await db.invoice.findMany({
    where: {
      screeningStatus: { in: ["pending", "review"] },
      ...zoneInvoiceWhere(await getZoneViewScope()),
    },
    select: {
      invoiceNumber: true,
      consignerName: true,
      consigneeName: true,
      destinationCity: true,
      amountDue: true,
      screeningStatus: true,
      screeningCheckedAt: true,
      screeningResults: {
        select: {
          subjectType: true,
          nameScreened: true,
          country: true,
          matchStatus: true,
          topScore: true,
          matchName: true,
          matchList: true,
          payload: true,
          screenedAt: true,
        },
        orderBy: { screenedAt: "desc" },
      },
    },
    orderBy: { screeningCheckedAt: "desc" },
    take: 500,
  });

  return rows.map((r) => ({
    invoiceNumber: r.invoiceNumber,
    consignerName: r.consignerName,
    consigneeName: r.consigneeName,
    destinationCity: r.destinationCity,
    amountDue: Number(r.amountDue),
    screeningStatus: r.screeningStatus ?? "pending",
    screeningCheckedAt: r.screeningCheckedAt ? r.screeningCheckedAt.toISOString() : null,
    results: r.screeningResults.map((s) => ({
      subjectType: s.subjectType,
      nameScreened: s.nameScreened,
      country: s.country,
      matchStatus: s.matchStatus,
      topScore: s.topScore != null ? Number(s.topScore) : null,
      matchName: s.matchName,
      matchList: s.matchList,
      payload: s.payload,
      screenedAt: s.screenedAt.toISOString(),
    })),
  }));
}

/**
 * Resolve a flagged shipment: "clear" (false positive / acceptable) or "block"
 * (confirmed match — do not move). Stamps the reviewer + time and appends a
 * StatusHistory audit entry. Only a cleared shipment can subsequently dispatch.
 */
export async function reviewScreening(
  invoiceNumber: string,
  decision: "clear" | "block",
): Promise<{ success: boolean; error?: string }> {
  const session = await getSession();
  if (!session?.userId) return { success: false, error: "Not authenticated." };
  if (!COMPLIANCE_ROLES.includes(session.role)) {
    return { success: false, error: "Not authorized for compliance review." };
  }
  const parsed = InvoiceNumberSchema.safeParse(invoiceNumber);
  if (!parsed.success || (decision !== "clear" && decision !== "block")) {
    return { success: false, error: "Invalid review request." };
  }

  const newStatus = decision === "clear" ? "cleared" : "blocked";
  const auditLabel = decision === "clear" ? "Screening cleared" : "Screening blocked";

  try {
    const invoice = await db.invoice.findUnique({
      where: { invoiceNumber: parsed.data },
      select: { id: true, screeningStatus: true },
    });
    if (!invoice) return { success: false, error: "Shipment not found." };

    // Zone scope: a zone-scoped origin_admin may only review their own zone.
    const zoneCheck = await assertInvoiceZoneAccess([invoice.id]);
    if (!zoneCheck.ok) return { success: false, error: zoneCheck.error };

    const now = new Date();
    await db.$transaction(async (tx) => {
      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          screeningStatus: newStatus,
          screeningReviewedById: session.userId,
          screeningReviewedAt: now,
        },
      });
      await tx.statusHistory.create({
        data: {
          id: crypto.randomUUID(),
          invoiceId: invoice.id,
          status: auditLabel,
          changedById: session.userId,
          createdAt: now,
        },
      });
    });

    return { success: true };
  } catch (error) {
    console.error("reviewScreening failed:", error);
    return { success: false, error: "Failed to record the review decision." };
  }
}

/**
 * Record that a government photo ID was checked in person for a high-value
 * shipment (idCheckStatus required -> verified). Logged with who/when + a
 * StatusHistory audit entry.
 */
export async function verifyIdCheck(
  invoiceNumber: string,
): Promise<{ success: boolean; error?: string }> {
  const session = await getSession();
  if (!session?.userId) return { success: false, error: "Not authenticated." };
  if (!ID_CHECK_ROLES.includes(session.role)) {
    return { success: false, error: "Not authorized to record ID checks." };
  }
  const parsed = InvoiceNumberSchema.safeParse(invoiceNumber);
  if (!parsed.success) return { success: false, error: "Invalid shipment reference." };

  try {
    const invoice = await db.invoice.findUnique({
      where: { invoiceNumber: parsed.data },
      select: { id: true, idCheckStatus: true },
    });
    if (!invoice) return { success: false, error: "Shipment not found." };
    if (invoice.idCheckStatus !== "required") {
      return { success: false, error: "This shipment does not require an ID check." };
    }

    // Zone scope: a zone-scoped origin_admin may only attest their own zone's
    // shipments (o_driver / super_admin pass).
    const zoneCheck = await assertInvoiceZoneAccess([invoice.id]);
    if (!zoneCheck.ok) return { success: false, error: zoneCheck.error };

    const now = new Date();
    await db.$transaction(async (tx) => {
      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          idCheckStatus: "verified",
          idCheckedById: session.userId,
          idCheckedAt: now,
        },
      });
      await tx.statusHistory.create({
        data: {
          id: crypto.randomUUID(),
          invoiceId: invoice.id,
          status: "Photo ID verified",
          changedById: session.userId,
          createdAt: now,
        },
      });
    });

    return { success: true };
  } catch (error) {
    console.error("verifyIdCheck failed:", error);
    return { success: false, error: "Failed to record the ID check." };
  }
}

export interface PendingIdCheck {
  invoiceNumber: string;
  consignerName: string;
  amountDue: number;
  pickupCity: string | null;
  pickupState: string | null;
  status: string;
}

/**
 * High-value shipments (>= $5,000) awaiting an in-person photo-ID attestation
 * (idCheckStatus = "required").
 */
export async function listPendingIdChecks(): Promise<PendingIdCheck[]> {
  const session = await getSession();
  if (!session?.userId || !ID_CHECK_ROLES.includes(session.role)) return [];

  const rows = await db.invoice.findMany({
    where: {
      idCheckStatus: "required",
      ...zoneInvoiceWhere(await getZoneViewScope()),
    },
    select: {
      invoiceNumber: true,
      consignerName: true,
      amountDue: true,
      pickupCity: true,
      pickupState: true,
      status: true,
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });

  return rows.map((r) => ({
    invoiceNumber: r.invoiceNumber,
    consignerName: r.consignerName,
    amountDue: Number(r.amountDue),
    pickupCity: r.pickupCity,
    pickupState: r.pickupState,
    status: r.status,
  }));
}

// ── Business (KYB) verification ─────────────────────────────────────────────

export interface BusinessVerificationView {
  customerCode: string;
  businessName: string;
  ein: string | null;
  stateOfRegistration: string | null;
  representativeName: string | null;
  status: string;
  verifiedById: string | null;
  verifiedAt: string | null;
  notes: string | null;
}

export async function getBusinessVerification(
  customerCode: string,
): Promise<BusinessVerificationView | null> {
  const session = await getSession();
  if (!session?.userId || !COMPLIANCE_ROLES.includes(session.role)) return null;

  const code = z.string().trim().min(1).max(50).safeParse(customerCode);
  if (!code.success) return null;

  const row = await db.businessVerification.findUnique({
    where: { customerCode: code.data },
  });
  if (!row) return null;
  return {
    customerCode: row.customerCode,
    businessName: row.businessName,
    ein: row.ein,
    stateOfRegistration: row.stateOfRegistration,
    representativeName: row.representativeName,
    status: row.status,
    verifiedById: row.verifiedById,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    notes: row.notes,
  };
}

const KybSchema = z.object({
  customerCode: z.string().trim().min(1).max(50),
  businessName: z.string().trim().min(1).max(200),
  ein: z.string().trim().max(20).optional().or(z.literal("")),
  stateOfRegistration: z.string().trim().max(50).optional().or(z.literal("")),
  representativeName: z.string().trim().max(200).optional().or(z.literal("")),
  status: z.enum(["unverified", "verified", "rejected"]),
  notes: z.string().trim().max(2000).optional().or(z.literal("")),
});

export async function upsertBusinessVerification(
  input: z.infer<typeof KybSchema>,
): Promise<{ success: boolean; error?: string }> {
  const session = await getSession();
  if (!session?.userId) return { success: false, error: "Not authenticated." };
  if (!COMPLIANCE_ROLES.includes(session.role)) {
    return { success: false, error: "Not authorized for KYB verification." };
  }
  const parsed = KybSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "Invalid KYB details." };
  const d = parsed.data;

  const verifiedFields =
    d.status === "verified"
      ? { verifiedById: session.userId, verifiedAt: new Date() }
      : { verifiedById: null, verifiedAt: null };

  try {
    await db.businessVerification.upsert({
      where: { customerCode: d.customerCode },
      update: {
        businessName: d.businessName,
        ein: d.ein || null,
        stateOfRegistration: d.stateOfRegistration || null,
        representativeName: d.representativeName || null,
        status: d.status,
        notes: d.notes || null,
        ...verifiedFields,
      },
      create: {
        id: crypto.randomUUID(),
        customerCode: d.customerCode,
        businessName: d.businessName,
        ein: d.ein || null,
        stateOfRegistration: d.stateOfRegistration || null,
        representativeName: d.representativeName || null,
        status: d.status,
        notes: d.notes || null,
        ...verifiedFields,
      },
    });
    return { success: true };
  } catch (error) {
    console.error("upsertBusinessVerification failed:", error);
    return { success: false, error: "Failed to save the KYB record." };
  }
}
