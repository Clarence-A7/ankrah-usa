"use server";

import { db } from "../lib/db";
import { getSession } from "../lib/session";

// Read-only driver card for the invoice modal's clickable driver names. Handles
// both an employed driver (o_driver/d_driver user record) and a contracted-
// carrier pickup (the CarrierDispatch's driver). Admin-gated; never returns
// anything sensitive (no tokens/OTP/licence/COI).
const ADMIN_ROLES = ["super_admin", "origin_admin", "destination_admin"];

export interface DriverCard {
  kind: "employee" | "carrier";
  name: string;
  role?: string | null;
  staffId?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  photoUrl?: string | null;
  // carrier-only
  company?: string | null;
  truck?: string | null;
  plate?: string | null;
  mcDot?: string | null;
  status?: string | null;
  agreementStatus?: string | null;
}

export type DriverTarget =
  | { kind: "employee"; ref: string }
  | { kind: "carrier"; dispatchId: string };

export async function getDriverCard(input: DriverTarget): Promise<DriverCard | null> {
  const session = await getSession();
  if (!session?.userId || !ADMIN_ROLES.includes(session.role)) return null;

  if (input.kind === "employee") {
    const ref = (input.ref || "").trim();
    if (!ref) return null;
    const u = await db.user.findFirst({
      where: { OR: [{ staffId: ref }, { id: ref }] },
      select: {
        name: true,
        role: true,
        staffId: true,
        phone: true,
        email: true,
        address: true,
        avatarUrl: true,
      },
    });
    if (!u) return null;
    return {
      kind: "employee",
      name: u.name,
      role: u.role,
      staffId: u.staffId,
      phone: u.phone,
      email: u.email,
      address: u.address,
      photoUrl: u.avatarUrl,
    };
  }

  const id = (input.dispatchId || "").trim();
  if (!id) return null;
  const d = await db.carrierDispatch.findUnique({
    where: { id },
    select: {
      driverName: true,
      carrierCompany: true,
      driverPhone: true,
      driverEmail: true,
      truckMake: true,
      truckModel: true,
      truckColor: true,
      plate: true,
      mcDotNumber: true,
      driverPhotoUrl: true,
      status: true,
      agreementStatus: true,
    },
  });
  if (!d) return null;
  return {
    kind: "carrier",
    name: d.driverName,
    phone: d.driverPhone,
    email: d.driverEmail,
    photoUrl: d.driverPhotoUrl,
    company: d.carrierCompany,
    truck:
      [d.truckColor, d.truckMake, d.truckModel].filter(Boolean).join(" ").trim() || null,
    plate: d.plate,
    mcDot: d.mcDotNumber,
    status: d.status,
    agreementStatus: d.agreementStatus,
  };
}
