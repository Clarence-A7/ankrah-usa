"use server";

import { db } from "../lib/db";
import { getSession } from "../lib/session";
import { zoneInvoiceWhere, getZoneViewScope, assertInvoiceZoneAccess } from "../lib/zone-scope";

const ALLOWED_ROLES = ["origin_admin", "super_admin"];

async function requireAdmin(): Promise<{ ok: true } | { ok: false }> {
  const session = await getSession();
  if (!session?.userId || !ALLOWED_ROLES.includes(session.role)) return { ok: false };
  return { ok: true };
}

export interface CarrierDispatchRow {
  id: string;
  driverName: string;
  carrierCompany: string | null;
  driverPhone: string;
  driverEmail: string;
  plate: string;
  status: string;
  agreementStatus: string;
  agreedAmount: number | null;
  createdAt: string;
  expiresAt: string;
  pickupCount: number;
  hasCoi: boolean;
  held: boolean; // a pickup on this run is blocked on a failed face match, awaiting approval
}

export async function listCarrierDispatches(q?: string): Promise<CarrierDispatchRow[]> {
  const session = await getSession();
  if (!session?.userId || !ALLOWED_ROLES.includes(session.role)) return [];
  const term = (q ?? "").trim();

  // Zone scope: a zone-scoped origin_admin only sees dispatches with at least
  // one invoice in their zone; super_admin sees all, or the one zone picked in
  // the "Viewing" switcher.
  const scope = zoneInvoiceWhere(await getZoneViewScope());
  const and: Record<string, unknown>[] = [];
  if (term) {
    and.push({
      OR: [
        { driverName: { contains: term } },
        { driverPhone: { contains: term } },
        { driverEmail: { contains: term } },
        { carrierCompany: { contains: term } },
        { plate: { contains: term } },
      ],
    });
  }
  if (scope.zoneId) {
    and.push({ invoices: { some: { zoneId: scope.zoneId } } });
  }

  const rows = await db.carrierDispatch.findMany({
    where: and.length ? { AND: and } : undefined,
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { invoices: true } } },
    take: 200,
  });
  return rows.map((d) => ({
    id: d.id,
    driverName: d.driverName,
    carrierCompany: d.carrierCompany,
    driverPhone: d.driverPhone,
    driverEmail: d.driverEmail,
    plate: d.plate,
    status: d.status,
    agreementStatus: d.agreementStatus,
    agreedAmount: d.agreedAmount == null ? null : Number(d.agreedAmount),
    createdAt: d.createdAt.toISOString(),
    expiresAt: d.expiresAt.toISOString(),
    pickupCount: d._count.invoices,
    hasCoi: !!d.coiUrl,
    held: !!d.heldInvoiceId,
  }));
}

export interface CarrierCapture {
  id: string;
  kind: string;
  photo: string | null;
  lat: number | null;
  lng: number | null;
  locationDenied: boolean;
  invoiceId: string | null;
  matchVerdict: string | null;
  matchRationale: string | null;
  matchCheckedAt: string | null;
  capturedAt: string;
}

export interface CarrierDispatchDetail {
  id: string;
  status: string;
  carrierCompany: string | null;
  driverName: string;
  driverPhone: string;
  driverEmail: string;
  driverPhotoUrl: string;
  driverLicenseUrl: string | null;
  driverLicenseBackUrl: string | null;
  mcDotNumber: string | null;
  truck: string;
  plate: string;
  vin: string | null;
  coiUrl: string | null;
  coiInsurer: string | null;
  coiPolicyNumber: string | null;
  coiExpiry: string | null;
  agreedAmount: number | null;
  agreementStatus: string;
  agreementVersion: string | null;
  agreementText: string | null;
  agreementAcceptedAt: string | null;
  agreementIp: string | null;
  licensePhotoUrl: string | null;
  lastSelfieAt: string | null;
  heldInvoiceId: string | null;
  heldAt: string | null;
  overrideInvoiceId: string | null;
  // Drop-off facility snapshot + the driver's delivery claim (POD is in captures,
  // kind "dropoff_pod"). The run truly completes on admin receipt, not this claim.
  dropoffName: string | null;
  dropoffAddress: string | null;
  deliveredAt: string | null;
  deliveryLat: number | null;
  deliveryLng: number | null;
  createdAt: string;
  expiresAt: string;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    status: string;
    consignerName: string;
    pickupCity: string | null;
    orderedUnits: number; // total cargo pieces expected
    receivedUnits: number; // pieces an admin confirmed received (short if < ordered)
  }>;
  captures: CarrierCapture[];
}

export async function getCarrierDispatchDetail(id: string): Promise<CarrierDispatchDetail | null> {
  if (!(await requireAdmin()).ok) return null;
  const d = await db.carrierDispatch.findUnique({
    where: { id },
    include: {
      invoices: {
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          consignerName: true,
          pickupCity: true,
          items: { select: { quantity: true, receivedQuantity: true, isCharge: true } },
        },
      },
      verifications: { orderBy: { capturedAt: "desc" } },
    },
  });
  if (!d) return null;

  // Zone scope: a zone-scoped origin_admin may only open a dispatch whose
  // invoices are in their zone (super_admin passes).
  const zoneCheck = await assertInvoiceZoneAccess(d.invoices.map((i) => i.id));
  if (!zoneCheck.ok) return null;

  return {
    id: d.id,
    status: d.status,
    carrierCompany: d.carrierCompany,
    driverName: d.driverName,
    driverPhone: d.driverPhone,
    driverEmail: d.driverEmail,
    driverPhotoUrl: d.driverPhotoUrl,
    driverLicenseUrl: d.driverLicenseUrl,
    driverLicenseBackUrl: d.driverLicenseBackUrl,
    mcDotNumber: d.mcDotNumber,
    truck: [d.truckColor, d.truckMake, d.truckModel].filter(Boolean).join(" ").trim(),
    plate: d.plate,
    vin: d.vin,
    coiUrl: d.coiUrl,
    coiInsurer: d.coiInsurer,
    coiPolicyNumber: d.coiPolicyNumber,
    coiExpiry: d.coiExpiry ? d.coiExpiry.toISOString() : null,
    agreedAmount: d.agreedAmount == null ? null : Number(d.agreedAmount),
    agreementStatus: d.agreementStatus,
    agreementVersion: d.agreementVersion,
    agreementText: d.agreementText,
    agreementAcceptedAt: d.agreementAcceptedAt ? d.agreementAcceptedAt.toISOString() : null,
    agreementIp: d.agreementIp,
    licensePhotoUrl: d.licensePhotoUrl,
    lastSelfieAt: d.lastSelfieAt ? d.lastSelfieAt.toISOString() : null,
    heldInvoiceId: d.heldInvoiceId,
    heldAt: d.heldAt ? d.heldAt.toISOString() : null,
    overrideInvoiceId: d.overrideInvoiceId,
    dropoffName: d.dropoffName,
    dropoffAddress: d.dropoffAddress,
    deliveredAt: d.deliveredAt ? d.deliveredAt.toISOString() : null,
    deliveryLat: d.deliveryLat == null ? null : Number(d.deliveryLat),
    deliveryLng: d.deliveryLng == null ? null : Number(d.deliveryLng),
    createdAt: d.createdAt.toISOString(),
    expiresAt: d.expiresAt.toISOString(),
    invoices: d.invoices.map((inv) => {
      const cargo = inv.items.filter((it) => !it.isCharge);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        status: inv.status,
        consignerName: inv.consignerName,
        pickupCity: inv.pickupCity,
        orderedUnits: cargo.reduce((s, it) => s + it.quantity, 0),
        receivedUnits: cargo.reduce((s, it) => s + it.receivedQuantity, 0),
      };
    }),
    captures: d.verifications.map((v) => ({
      id: v.id,
      kind: v.kind,
      photo: v.photo,
      lat: v.lat == null ? null : Number(v.lat),
      lng: v.lng == null ? null : Number(v.lng),
      locationDenied: v.locationDenied,
      invoiceId: v.invoiceId,
      matchVerdict: v.matchVerdict,
      matchRationale: v.matchRationale,
      matchCheckedAt: v.matchCheckedAt ? v.matchCheckedAt.toISOString() : null,
      capturedAt: v.capturedAt.toISOString(),
    })),
  };
}

// ── Resolve a held pickup ─────────────────────────────────────────────────────
// A collect is blocked when the driver's arrival selfie keeps failing the face
// match. An admin reviews the selfies and either approves it (the driver may
// then collect that one pickup without re-matching) or dismisses the alert.

export async function approveCarrierHold(
  dispatchId: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session?.userId || !ALLOWED_ROLES.includes(session.role)) {
    return { ok: false, error: "Not authorized." };
  }
  const d = await db.carrierDispatch.findUnique({
    where: { id: dispatchId },
    select: { id: true, heldInvoiceId: true, invoices: { select: { id: true } } },
  });
  if (!d) return { ok: false, error: "Dispatch not found." };
  const zoneCheck = await assertInvoiceZoneAccess(d.invoices.map((i) => i.id));
  if (!zoneCheck.ok) return { ok: false, error: zoneCheck.error };
  if (!d.heldInvoiceId) return { ok: false, error: "There is no pickup awaiting approval." };
  await db.carrierDispatch.update({
    where: { id: d.id },
    data: {
      overrideInvoiceId: d.heldInvoiceId,
      overrideById: session.userId,
      overrideAt: new Date(),
      heldInvoiceId: null,
      heldAt: null,
    },
  });
  return { ok: true };
}

export async function dismissCarrierHold(
  dispatchId: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session?.userId || !ALLOWED_ROLES.includes(session.role)) {
    return { ok: false, error: "Not authorized." };
  }
  const d = await db.carrierDispatch.findUnique({
    where: { id: dispatchId },
    select: { id: true, invoices: { select: { id: true } } },
  });
  if (!d) return { ok: false, error: "Dispatch not found." };
  const zoneCheck = await assertInvoiceZoneAccess(d.invoices.map((i) => i.id));
  if (!zoneCheck.ok) return { ok: false, error: zoneCheck.error };
  await db.carrierDispatch.update({
    where: { id: d.id },
    data: { heldInvoiceId: null, heldAt: null },
  });
  return { ok: true };
}
