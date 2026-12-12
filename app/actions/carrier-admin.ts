"use server";

import { db } from "../lib/db";
import { getSession } from "../lib/session";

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
}

export async function listCarrierDispatches(q?: string): Promise<CarrierDispatchRow[]> {
  if (!(await requireAdmin()).ok) return [];
  const term = (q ?? "").trim();
  const rows = await db.carrierDispatch.findMany({
    where: term
      ? {
          OR: [
            { driverName: { contains: term } },
            { driverPhone: { contains: term } },
            { driverEmail: { contains: term } },
            { carrierCompany: { contains: term } },
            { plate: { contains: term } },
          ],
        }
      : undefined,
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
  createdAt: string;
  expiresAt: string;
  invoices: Array<{ id: string; invoiceNumber: string; status: string; consignerName: string; pickupCity: string | null }>;
  captures: CarrierCapture[];
}

export async function getCarrierDispatchDetail(id: string): Promise<CarrierDispatchDetail | null> {
  if (!(await requireAdmin()).ok) return null;
  const d = await db.carrierDispatch.findUnique({
    where: { id },
    include: {
      invoices: {
        select: { id: true, invoiceNumber: true, status: true, consignerName: true, pickupCity: true },
      },
      verifications: { orderBy: { capturedAt: "desc" } },
    },
  });
  if (!d) return null;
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
    createdAt: d.createdAt.toISOString(),
    expiresAt: d.expiresAt.toISOString(),
    invoices: d.invoices,
    captures: d.verifications.map((v) => ({
      id: v.id,
      kind: v.kind,
      photo: v.photo,
      lat: v.lat == null ? null : Number(v.lat),
      lng: v.lng == null ? null : Number(v.lng),
      locationDenied: v.locationDenied,
      invoiceId: v.invoiceId,
      capturedAt: v.capturedAt.toISOString(),
    })),
  };
}
