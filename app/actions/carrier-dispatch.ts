"use server";

import { z } from "zod";
import crypto from "node:crypto";
import { db } from "../lib/db";
import { getSession } from "../lib/session";
import { assertInvoiceZoneAccess } from "../lib/zone-scope";
import {
  getCarrierConfig,
  getDropoffFacilities,
  newLinkToken,
  newOtp,
  sha256Hex,
  appBaseUrl,
} from "../lib/carrier";
import {
  sendCarrierDispatchEmail,
  sendCustomerDispatchNotice,
} from "../lib/carrier-mail";
import { sendDispatchManifest } from "../lib/dispatch-manifest";

const ALLOWED_ROLES = ["origin_admin", "super_admin"];
const DISPATCHABLE_FROM = "Ready For Pickup"; // matched case-insensitively by MySQL
const PENDING = "Pending Pickup";
const CLEARED_SCREENING = ["clear", "cleared"];
const EXPIRY_DAYS = 3;

type Result = {
  success: boolean;
  error?: string;
  dispatched?: number;
  held?: number;
  link?: string;
};

const dataUrlImage = z
  .string()
  .trim()
  .regex(/^data:image\/(png|jpe?g|webp);base64,/, "Please provide a valid image.")
  .max(8_000_000); // ~6MB decoded cap

const optStr = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));

const CarrierDetailsSchema = z.object({
  driverName: z.string().trim().min(1).max(120),
  driverPhone: z.string().trim().min(3).max(40),
  driverEmail: z.string().trim().email().max(160),
  carrierCompany: optStr(160),
  truckMake: optStr(60),
  truckModel: optStr(60),
  truckColor: optStr(40),
  plate: z.string().trim().min(1).max(20),
  vin: optStr(20),
  driverPhoto: dataUrlImage,
  driverLicense: dataUrlImage.optional().or(z.literal("")),
  driverLicenseBack: dataUrlImage.optional().or(z.literal("")),
  mcDotNumber: optStr(40),
  coiPhoto: dataUrlImage.optional().or(z.literal("")),
  coiInsurer: optStr(160),
  coiPolicyNumber: optStr(80),
  coiExpiry: optStr(40), // YYYY-MM-DD
  agreedAmount: z.number().nonnegative().max(1_000_000).nullable().optional(),
  // The saved drop-off facility this run must be delivered to (required). Its
  // name + address are resolved server-side and snapshotted onto the dispatch.
  facilityId: z.string().trim().min(1, { message: "Select a drop-off facility." }).max(64),
});
export type CarrierDetailsInput = z.infer<typeof CarrierDetailsSchema>;

const InvoiceIdsSchema = z
  .array(z.string().trim().min(3).max(64).regex(/^[A-Za-z0-9-]+$/))
  .min(1)
  .max(100);

const StaffIdSchema = z.string().trim().min(1).max(50).regex(/^[A-Za-z0-9-]+$/);

function orNull(v: string | undefined | null): string | null {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
}

function parseExpiry(v: string | undefined | null): Date | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Resolve the chosen drop-off facility to its current name + address so the
// dispatch snapshots real values (and a stale/removed facility id is rejected).
async function resolveFacility(
  facilityId: string,
): Promise<
  { ok: true; name: string; address: string } | { ok: false; error: string }
> {
  const facilities = await getDropoffFacilities();
  const f = facilities.find((x) => x.id === facilityId && x.active);
  if (!f) {
    return {
      ok: false,
      error:
        "Pick an active drop-off facility. You can add facilities in Settings → Contracted Carriers.",
    };
  }
  return { ok: true, name: f.name, address: f.address };
}

// The active drop-off facilities, for the dispatch modal's picker.
export async function listActiveDropoffFacilities(): Promise<
  Array<{ id: string; name: string; address: string }>
> {
  const session = await getSession();
  if (!session?.userId || !ALLOWED_ROLES.includes(session.role)) return [];
  const facilities = await getDropoffFacilities();
  return facilities
    .filter((f) => f.active)
    .map((f) => ({ id: f.id, name: f.name, address: f.address }));
}

// Build the CarrierDispatch data block from validated details (minus token/run
// fields the caller sets). Shared by dispatch + reassign.
function dispatchDataFromDetails(
  d: CarrierDetailsInput,
  extra: {
    tokenHash: string;
    createdById: string;
    expiresAt: Date;
    agreementVersion: string;
    otpHash: string;
    otpExpiresAt: Date;
    dropoffName: string;
    dropoffAddress: string;
  },
) {
  return {
    tokenHash: extra.tokenHash,
    status: "pending_accept",
    dropoffName: extra.dropoffName,
    dropoffAddress: extra.dropoffAddress,
    // OTP ships inside the assignment email (one email); valid for the link's
    // whole lifetime, so the driver can open it any time before it expires.
    otpHash: extra.otpHash,
    otpExpiresAt: extra.otpExpiresAt,
    otpAttempts: 0,
    carrierCompany: orNull(d.carrierCompany),
    driverName: d.driverName.trim(),
    driverPhone: d.driverPhone.trim(),
    driverEmail: d.driverEmail.trim().toLowerCase(),
    driverPhotoUrl: d.driverPhoto,
    driverLicenseUrl: d.driverLicense ? d.driverLicense : null,
    driverLicenseBackUrl: d.driverLicenseBack ? d.driverLicenseBack : null,
    mcDotNumber: orNull(d.mcDotNumber),
    truckMake: orNull(d.truckMake),
    truckModel: orNull(d.truckModel),
    truckColor: orNull(d.truckColor),
    plate: d.plate.trim().toUpperCase(),
    vin: orNull(d.vin),
    coiUrl: d.coiPhoto ? d.coiPhoto : null,
    coiInsurer: orNull(d.coiInsurer),
    coiPolicyNumber: orNull(d.coiPolicyNumber),
    coiExpiry: parseExpiry(d.coiExpiry),
    agreedAmount: d.agreedAmount ?? null,
    agreementStatus: "pending",
    agreementVersion: extra.agreementVersion,
    createdById: extra.createdById,
    expiresAt: extra.expiresAt,
  };
}

function truckLabel(d: {
  truckMake: string | null;
  truckModel: string | null;
  truckColor: string | null;
}): string {
  return [d.truckColor, d.truckMake, d.truckModel].filter(Boolean).join(" ").trim();
}

// Fire the driver + customer emails for a committed dispatch. Never throws.
async function notifyForDispatch(
  dispatch: {
    id: string;
    driverName: string;
    driverEmail: string;
    driverPhotoUrl: string;
    plate: string;
    truckMake: string | null;
    truckModel: string | null;
    truckColor: string | null;
    agreedAmount: unknown;
    carrierCompany: string | null;
  },
  rawToken: string,
  rawOtp: string,
  customers: Array<{
    invoiceNumber: string;
    consignerEmail: string;
    consignerName: string;
    pickupCity: string | null;
  }>,
): Promise<void> {
  const areas = Array.from(
    new Set(customers.map((c) => (c.pickupCity ?? "").trim()).filter(Boolean)),
  );
  const amount =
    dispatch.agreedAmount == null ? null : Number(dispatch.agreedAmount as number);
  try {
    await sendCarrierDispatchEmail({
      to: dispatch.driverEmail,
      driverName: dispatch.driverName,
      rawToken,
      otp: rawOtp,
      agreedAmount: amount,
      pickupCount: customers.length,
      areas,
      carrierCompany: dispatch.carrierCompany,
    });
  } catch (e) {
    console.error("carrier dispatch email failed:", e);
  }
  const truck = truckLabel(dispatch);
  for (const c of customers) {
    if (!c.consignerEmail) continue;
    try {
      await sendCustomerDispatchNotice({
        to: c.consignerEmail,
        customerName: c.consignerName,
        invoiceNumber: c.invoiceNumber,
        driverName: dispatch.driverName,
        driverPhotoUrl: dispatch.driverPhotoUrl,
        truck,
        plate: dispatch.plate,
      });
    } catch (e) {
      console.error(`customer dispatch notice failed (${c.invoiceNumber}):`, e);
    }
  }
}

// ── Dispatch a run to a contracted carrier ───────────────────────────────────
export async function dispatchContractedCarrier(
  invoiceIds: string[],
  details: CarrierDetailsInput,
): Promise<Result> {
  const session = await getSession();
  if (!session?.userId) return { success: false, error: "Not authenticated." };
  if (!ALLOWED_ROLES.includes(session.role)) {
    return { success: false, error: "Not authorized to dispatch pickups." };
  }

  const idsParsed = InvoiceIdsSchema.safeParse(invoiceIds);
  const dParsed = CarrierDetailsSchema.safeParse(details);
  if (!idsParsed.success) return { success: false, error: "Invalid invoice selection." };
  if (!dParsed.success) {
    return { success: false, error: dParsed.error.issues[0]?.message ?? "Invalid carrier details." };
  }

  // Zone scope: a zone-scoped origin_admin may only dispatch their own zone.
  const zoneCheck = await assertInvoiceZoneAccess(idsParsed.data, "id");
  if (!zoneCheck.ok) return { success: false, error: zoneCheck.error };

  const facility = await resolveFacility(dParsed.data.facilityId);
  if (!facility.ok) return { success: false, error: facility.error };

  const config = await getCarrierConfig();
  const rawToken = newLinkToken();
  const rawOtp = newOtp();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + EXPIRY_DAYS * 24 * 60 * 60 * 1000);

  try {
    const committed = await db.$transaction(async (tx) => {
      const eligible = await tx.invoice.findMany({
        where: { id: { in: idsParsed.data }, status: DISPATCHABLE_FROM },
        select: {
          id: true,
          invoiceNumber: true,
          screeningStatus: true,
          consignerEmail: true,
          consignerName: true,
          pickupCity: true,
        },
      });
      if (eligible.length === 0) return { dispatched: 0, held: 0, dispatch: null, customers: [] };

      const dispatchable = eligible.filter((i) =>
        CLEARED_SCREENING.includes(i.screeningStatus ?? ""),
      );
      const held = eligible.length - dispatchable.length;
      if (dispatchable.length === 0) return { dispatched: 0, held, dispatch: null, customers: [] };

      const dispatch = await tx.carrierDispatch.create({
        data: dispatchDataFromDetails(dParsed.data, {
          tokenHash: sha256Hex(rawToken),
          createdById: session.userId,
          expiresAt,
          agreementVersion: config.agreementVersion,
          otpHash: sha256Hex(rawOtp),
          otpExpiresAt: expiresAt,
          dropoffName: facility.name,
          dropoffAddress: facility.address,
        }),
      });

      const ids = dispatchable.map((i) => i.id);
      await tx.invoice.updateMany({
        where: { id: { in: ids } },
        data: { status: PENDING, carrierDispatchId: dispatch.id, pickupDriver: null },
      });
      await tx.statusHistory.createMany({
        data: ids.map((id) => ({
          id: crypto.randomUUID(),
          invoiceId: id,
          status: PENDING,
          changedById: session.userId,
          createdAt: now,
        })),
      });

      return {
        dispatched: ids.length,
        held,
        dispatch,
        customers: dispatchable.map((i) => ({
          invoiceNumber: i.invoiceNumber,
          consignerEmail: i.consignerEmail,
          consignerName: i.consignerName,
          pickupCity: i.pickupCity,
        })),
      };
    });

    if (committed.dispatched === 0 || !committed.dispatch) {
      return {
        success: false,
        held: committed.held,
        error:
          committed.held > 0
            ? `${committed.held} shipment(s) are held for compliance review and can't be dispatched until cleared.`
            : "No selected invoices are in 'Ready For Pickup' status.",
      };
    }

    await notifyForDispatch(committed.dispatch, rawToken, rawOtp, committed.customers);

    return {
      success: true,
      dispatched: committed.dispatched,
      held: committed.held,
      link: `${appBaseUrl()}/carrier/${rawToken}`,
    };
  } catch (error) {
    console.error("dispatchContractedCarrier failed:", error);
    return { success: false, error: "Failed to dispatch to the contracted carrier." };
  }
}

// ── Reassign / change the carrier or driver on not-yet-collected pickups ──────
// target is either new contracted-carrier details, or an employed o_driver staffId.
export async function reassignCarrierDispatch(
  invoiceIds: string[],
  target:
    | { kind: "carrier"; details: CarrierDetailsInput }
    | { kind: "employee"; staffId: string },
): Promise<Result> {
  const session = await getSession();
  if (!session?.userId) return { success: false, error: "Not authenticated." };
  if (!ALLOWED_ROLES.includes(session.role)) {
    return { success: false, error: "Not authorized to reassign pickups." };
  }

  const idsParsed = InvoiceIdsSchema.safeParse(invoiceIds);
  if (!idsParsed.success) return { success: false, error: "Invalid invoice selection." };

  // Zone scope: a zone-scoped origin_admin may only reassign their own zone.
  const zoneCheck = await assertInvoiceZoneAccess(idsParsed.data, "id");
  if (!zoneCheck.ok) return { success: false, error: zoneCheck.error };

  // Validate the target up front.
  let detailsParsed: CarrierDetailsInput | null = null;
  let reassignFacility: { name: string; address: string } | null = null;
  let employee: { id: string; staffId: string | null; name: string; email: string; phone: string | null } | null = null;
  if (target.kind === "carrier") {
    const p = CarrierDetailsSchema.safeParse(target.details);
    if (!p.success) return { success: false, error: p.error.issues[0]?.message ?? "Invalid carrier details." };
    detailsParsed = p.data;
    const facility = await resolveFacility(p.data.facilityId);
    if (!facility.ok) return { success: false, error: facility.error };
    reassignFacility = { name: facility.name, address: facility.address };
  } else {
    const sp = StaffIdSchema.safeParse(target.staffId);
    if (!sp.success) return { success: false, error: "Invalid driver." };
    employee = await db.user.findFirst({
      where: { staffId: sp.data, role: "o_driver" },
      select: { id: true, staffId: true, name: true, email: true, phone: true },
    });
    if (!employee) return { success: false, error: "Selected driver not found or not a pickup driver." };
  }

  const config = await getCarrierConfig();
  const rawToken = newLinkToken();
  const rawOtp = newOtp();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + EXPIRY_DAYS * 24 * 60 * 60 * 1000);

  try {
    const committed = await db.$transaction(async (tx) => {
      // Only not-yet-collected, already-dispatched pickups can be reassigned.
      const eligible = await tx.invoice.findMany({
        where: { id: { in: idsParsed.data }, status: PENDING },
        select: {
          id: true,
          invoiceNumber: true,
          carrierDispatchId: true,
          consignerEmail: true,
          consignerName: true,
          pickupCity: true,
        },
      });
      if (eligible.length === 0) return { moved: 0, dispatch: null, customers: [], oldIds: [] as string[] };

      const ids = eligible.map((i) => i.id);
      const oldIds = Array.from(
        new Set(eligible.map((i) => i.carrierDispatchId).filter((x): x is string => !!x)),
      );

      let newDispatch: Awaited<ReturnType<typeof tx.carrierDispatch.create>> | null = null;

      if (target.kind === "carrier" && detailsParsed && reassignFacility) {
        newDispatch = await tx.carrierDispatch.create({
          data: dispatchDataFromDetails(detailsParsed, {
            tokenHash: sha256Hex(rawToken),
            createdById: session.userId,
            expiresAt,
            agreementVersion: config.agreementVersion,
            otpHash: sha256Hex(rawOtp),
            otpExpiresAt: expiresAt,
            dropoffName: reassignFacility.name,
            dropoffAddress: reassignFacility.address,
          }),
        });
        await tx.invoice.updateMany({
          where: { id: { in: ids } },
          data: { carrierDispatchId: newDispatch.id, pickupDriver: null, status: PENDING },
        });
      } else if (employee) {
        await tx.invoice.updateMany({
          where: { id: { in: ids } },
          data: { carrierDispatchId: null, pickupDriver: employee.staffId, status: PENDING },
        });
      }

      // Revoke any old dispatch that no longer has an active (pending) pickup.
      for (const oldId of oldIds) {
        const remaining = await tx.invoice.count({
          where: { carrierDispatchId: oldId, status: PENDING },
        });
        if (remaining === 0) {
          await tx.carrierDispatch.update({
            where: { id: oldId },
            data: {
              status: "revoked",
              revokedAt: now,
              supersededByDispatchId: newDispatch?.id ?? null,
            },
          });
        }
      }

      await tx.statusHistory.createMany({
        data: ids.map((id) => ({
          id: crypto.randomUUID(),
          invoiceId: id,
          status: "Pickup reassigned",
          changedById: session.userId,
          createdAt: now,
        })),
      });

      return {
        moved: ids.length,
        dispatch: newDispatch,
        customers: eligible.map((i) => ({
          invoiceNumber: i.invoiceNumber,
          consignerEmail: i.consignerEmail,
          consignerName: i.consignerName,
          pickupCity: i.pickupCity,
        })),
        oldIds,
      };
    });

    if (committed.moved === 0) {
      return { success: false, error: "No selected pickups are awaiting pickup (already collected or not dispatched)." };
    }

    if (target.kind === "carrier" && committed.dispatch) {
      await notifyForDispatch(committed.dispatch, rawToken, rawOtp, committed.customers);
      return {
        success: true,
        dispatched: committed.moved,
        link: `${appBaseUrl()}/carrier/${rawToken}`,
      };
    }

    // Employed reassignment: email the driver their run sheet (non-blocking).
    if (employee) {
      try {
        const dispatcher = await db.user.findUnique({
          where: { id: session.userId },
          select: { name: true },
        });
        await sendDispatchManifest({
          side: "origin",
          invoiceNumbers: committed.customers.map((c) => c.invoiceNumber),
          driver: { name: employee.name, email: employee.email, phone: employee.phone },
          dispatchedBy: dispatcher?.name ?? "Admin",
        });
      } catch (e) {
        console.error("employed reassign manifest email failed:", e);
      }
    }
    return { success: true, dispatched: committed.moved };
  } catch (error) {
    console.error("reassignCarrierDispatch failed:", error);
    return { success: false, error: "Failed to reassign the pickup(s)." };
  }
}
