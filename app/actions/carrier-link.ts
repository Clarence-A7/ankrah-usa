"use server";

import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { db } from "../lib/db";
import { sendMail } from "../lib/mail";
import {
  getCarrierConfig,
  newOtp,
  sha256Hex,
  signRunCookie,
  verifyRunCookie,
  isDispatchLive,
  resolveDispatchByToken,
  RUN_COOKIE,
  escapeHtml,
} from "../lib/carrier";
import { sendCarrierOtpEmail } from "../lib/carrier-mail";
import { compareRunFarthestFirst, maskConsignerName } from "../lib/pickup-run";

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 6;
const READY = "Ready For Pickup";
const PENDING = "Pending Pickup";
const COLLECTED = "Collected";

type DeadReason = "invalid" | "declined" | "completed" | "expired" | "revoked";

export interface CarrierRunState {
  step: "otp" | "agreement" | "identity" | "run" | "dead";
  deadReason?: DeadReason;
  driverName?: string;
  carrierCompany?: string | null;
  emailMasked?: string;
  reverifyMinutes?: number;
  selfieStale?: boolean;
  agreement?: { text: string; version: string; amount: number | null };
  summary?: { count: number; areas: string[] };
  pickups?: Array<{
    id: string;
    invoiceNumber: string;
    consignerName: string;
    consignerPhone: string | null;
    street: string | null;
    city: string | null;
    state: string | null;
    zip: string | null;
    status: string;
    items: Array<{ itemType: string; quantity: number }>;
  }>;
}

function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "your email";
  const head = user.length <= 1 ? user : user[0] + "*".repeat(Math.max(1, user.length - 1));
  return `${head}@${domain}`;
}

async function clientIp(): Promise<string | null> {
  try {
    const h = await headers();
    const fwd = h.get("x-forwarded-for");
    if (fwd) return fwd.split(",")[0]!.trim().slice(0, 64);
    return h.get("x-real-ip")?.slice(0, 64) ?? null;
  } catch {
    return null;
  }
}

async function isVerified(dispatchId: string): Promise<boolean> {
  const jar = await cookies();
  const did = await verifyRunCookie(jar.get(RUN_COOKIE)?.value);
  return did === dispatchId;
}

function selfieIsStale(lastSelfieAt: Date | null, reverifyMinutes: number): boolean {
  if (!lastSelfieAt) return true;
  return Date.now() - lastSelfieAt.getTime() > reverifyMinutes * 60_000;
}

const dataUrlOk = (s: unknown): s is string =>
  typeof s === "string" && /^data:image\/(png|jpe?g|webp);base64,/.test(s) && s.length < 8_000_000;

function cleanCoord(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

// ── Page state ───────────────────────────────────────────────────────────────
export async function getCarrierRunState(token: string): Promise<CarrierRunState> {
  const dispatch = await resolveDispatchByToken(token);
  if (!dispatch) return { step: "dead", deadReason: "invalid" };

  if (["declined", "completed", "revoked"].includes(dispatch.status)) {
    return { step: "dead", deadReason: dispatch.status as DeadReason };
  }
  if (!isDispatchLive(dispatch)) return { step: "dead", deadReason: "expired" };

  const base = {
    driverName: dispatch.driverName,
    carrierCompany: dispatch.carrierCompany,
    emailMasked: maskEmail(dispatch.driverEmail),
  };

  if (!(await isVerified(dispatch.id))) {
    return { step: "otp", ...base };
  }

  const config = await getCarrierConfig();

  if (dispatch.agreementStatus !== "accepted") {
    const runInvoices = await db.invoice.findMany({
      where: { carrierDispatchId: dispatch.id, status: PENDING },
      select: { pickupCity: true },
    });
    const areas = Array.from(
      new Set(runInvoices.map((i) => (i.pickupCity ?? "").trim()).filter(Boolean)),
    );
    return {
      step: "agreement",
      ...base,
      agreement: {
        text: config.agreementText,
        version: config.agreementVersion,
        amount: dispatch.agreedAmount == null ? null : Number(dispatch.agreedAmount),
      },
      summary: { count: runInvoices.length, areas },
    };
  }

  if (!dispatch.licensePhotoUrl) {
    return { step: "identity", ...base, reverifyMinutes: config.reverifyMinutes };
  }

  const invoices = await db.invoice.findMany({
    where: { carrierDispatchId: dispatch.id, status: { in: [PENDING, COLLECTED] } },
    include: { items: { select: { itemType: true, quantity: true, isCharge: true } } },
  });

  // Shared run ordering: farthest-from-hub first (see app/lib/pickup-run.ts).
  invoices.sort(compareRunFarthestFirst);

  return {
    step: "run",
    ...base,
    reverifyMinutes: config.reverifyMinutes,
    selfieStale: selfieIsStale(dispatch.lastSelfieAt, config.reverifyMinutes),
    pickups: invoices.map((i) => ({
      id: i.id,
      invoiceNumber: i.invoiceNumber,
      consignerName: maskConsignerName(i.consignerName),
      consignerPhone: i.consignerPhone,
      street: i.pickupStreet,
      city: i.pickupCity,
      state: i.pickupState,
      zip: i.pickupZip,
      status: i.status,
      items: i.items
        .filter((it) => !it.isCharge)
        .map((it) => ({ itemType: it.itemType, quantity: it.quantity })),
    })),
  };
}

// ── OTP ──────────────────────────────────────────────────────────────────────
export async function requestCarrierOtp(
  token: string,
): Promise<{ ok: boolean; emailMasked?: string; error?: string }> {
  const dispatch = await resolveDispatchByToken(token);
  if (!dispatch || !isDispatchLive(dispatch)) {
    return { ok: false, error: "This link is no longer valid." };
  }
  const code = newOtp();
  try {
    await db.carrierDispatch.update({
      where: { id: dispatch.id },
      data: {
        otpHash: sha256Hex(code),
        otpExpiresAt: new Date(Date.now() + OTP_TTL_MS),
        otpAttempts: 0,
      },
    });
    await sendCarrierOtpEmail({
      to: dispatch.driverEmail,
      driverName: dispatch.driverName,
      otp: code,
      minutes: Math.round(OTP_TTL_MS / 60000),
    });
    return { ok: true, emailMasked: maskEmail(dispatch.driverEmail) };
  } catch (e) {
    console.error("requestCarrierOtp failed:", e);
    return { ok: false, error: "Couldn't send the code. Please try again." };
  }
}

export async function verifyCarrierOtp(
  token: string,
  code: string,
): Promise<{ ok: boolean; error?: string }> {
  const dispatch = await resolveDispatchByToken(token);
  if (!dispatch || !isDispatchLive(dispatch)) {
    return { ok: false, error: "This link is no longer valid." };
  }
  const entered = String(code || "").trim();
  if (!/^\d{6}$/.test(entered)) return { ok: false, error: "Enter the 6-digit code." };

  if (!dispatch.otpHash || !dispatch.otpExpiresAt || dispatch.otpExpiresAt.getTime() < Date.now()) {
    return { ok: false, error: "The code has expired. Request a new one." };
  }
  if (dispatch.otpAttempts >= MAX_OTP_ATTEMPTS) {
    return { ok: false, error: "Too many attempts. Request a new code." };
  }
  if (sha256Hex(entered) !== dispatch.otpHash) {
    await db.carrierDispatch.update({
      where: { id: dispatch.id },
      data: { otpAttempts: { increment: 1 } },
    });
    return { ok: false, error: "That code is incorrect." };
  }

  // Success — clear the OTP and set the run-scoped cookie.
  await db.carrierDispatch.update({
    where: { id: dispatch.id },
    data: { otpHash: null, otpExpiresAt: null, otpAttempts: 0 },
  });
  const jar = await cookies();
  jar.set(RUN_COOKIE, await signRunCookie(dispatch.id, dispatch.expiresAt), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/carrier",
    expires: dispatch.expiresAt,
  });
  return { ok: true };
}

// ── Agreement ────────────────────────────────────────────────────────────────
export async function respondToAgreement(
  token: string,
  decision: "accept" | "decline",
): Promise<{ ok: boolean; error?: string }> {
  const dispatch = await resolveDispatchByToken(token);
  if (!dispatch || !isDispatchLive(dispatch)) {
    return { ok: false, error: "This link is no longer valid." };
  }
  if (!(await isVerified(dispatch.id))) {
    return { ok: false, error: "Please verify the emailed code first." };
  }
  if (dispatch.agreementStatus === "accepted") return { ok: true }; // idempotent

  if (decision === "decline") {
    try {
      await db.$transaction(async (tx) => {
        // Detach the still-pending pickups and send them back to the queue.
        await tx.invoice.updateMany({
          where: { carrierDispatchId: dispatch.id, status: PENDING },
          data: { status: READY, carrierDispatchId: null, pickupDriver: null },
        });
        await tx.carrierDispatch.update({
          where: { id: dispatch.id },
          data: { status: "declined", agreementStatus: "declined" },
        });
      });
      // Notify the dispatching admin (best-effort).
      const admin = await db.user.findUnique({
        where: { id: dispatch.createdById },
        select: { email: true, name: true },
      });
      if (admin?.email) {
        await sendMail({
          to: admin.email,
          subject: `Carrier declined a pickup run — ${dispatch.driverName}`,
          bodyHtml: `<p>Hi ${escapeHtml(admin.name ?? "")},</p>
            <p><strong>${escapeHtml(dispatch.driverName)}</strong> declined the pickup assignment. The affected pickups are back in <strong>Ready For Pickup</strong> for reassignment.</p>`,
        });
      }
      return { ok: true };
    } catch (e) {
      console.error("respondToAgreement(decline) failed:", e);
      return { ok: false, error: "Couldn't record your response. Please try again." };
    }
  }

  // Accept — snapshot the agreement the driver saw.
  const config = await getCarrierConfig();
  try {
    await db.carrierDispatch.update({
      where: { id: dispatch.id },
      data: {
        status: "accepted",
        agreementStatus: "accepted",
        agreementText: config.agreementText,
        agreementVersion: config.agreementVersion,
        agreementAcceptedAt: new Date(),
        agreementIp: await clientIp(),
      },
    });
    return { ok: true };
  } catch (e) {
    console.error("respondToAgreement(accept) failed:", e);
    return { ok: false, error: "Couldn't record your acceptance. Please try again." };
  }
}

// ── Identity (first collect) + selfie re-verify ──────────────────────────────
export async function submitCarrierIdentity(
  token: string,
  payload: { selfie: string; license: string; lat?: number; lng?: number; locationDenied?: boolean },
): Promise<{ ok: boolean; error?: string }> {
  const dispatch = await resolveDispatchByToken(token);
  if (!dispatch || !isDispatchLive(dispatch)) return { ok: false, error: "This link is no longer valid." };
  if (!(await isVerified(dispatch.id))) return { ok: false, error: "Verify the emailed code first." };
  if (dispatch.agreementStatus !== "accepted") return { ok: false, error: "Accept the agreement first." };
  if (!dataUrlOk(payload.selfie) || !dataUrlOk(payload.license)) {
    return { ok: false, error: "A clear selfie and a driver's-license photo are required." };
  }

  const now = new Date();
  const lat = cleanCoord(payload.lat);
  const lng = cleanCoord(payload.lng);
  try {
    await db.$transaction([
      db.pickupVerification.create({
        data: { id: crypto.randomUUID(), carrierDispatchId: dispatch.id, kind: "license", photo: payload.license, capturedAt: now },
      }),
      db.pickupVerification.create({
        data: {
          id: crypto.randomUUID(),
          carrierDispatchId: dispatch.id,
          kind: "selfie",
          photo: payload.selfie,
          lat,
          lng,
          locationDenied: payload.locationDenied ? true : false,
          capturedAt: now,
        },
      }),
      db.carrierDispatch.update({
        where: { id: dispatch.id },
        data: { licensePhotoUrl: payload.license, lastSelfieAt: now },
      }),
    ]);
    return { ok: true };
  } catch (e) {
    console.error("submitCarrierIdentity failed:", e);
    return { ok: false, error: "Couldn't save your verification. Please try again." };
  }
}

export async function submitCarrierSelfie(
  token: string,
  payload: { selfie: string; lat?: number; lng?: number; locationDenied?: boolean },
): Promise<{ ok: boolean; error?: string }> {
  const dispatch = await resolveDispatchByToken(token);
  if (!dispatch || !isDispatchLive(dispatch)) return { ok: false, error: "This link is no longer valid." };
  if (!(await isVerified(dispatch.id))) return { ok: false, error: "Verify the emailed code first." };
  if (dispatch.agreementStatus !== "accepted") return { ok: false, error: "Accept the agreement first." };
  if (!dataUrlOk(payload.selfie)) return { ok: false, error: "A clear selfie is required." };

  const now = new Date();
  try {
    await db.$transaction([
      db.pickupVerification.create({
        data: {
          id: crypto.randomUUID(),
          carrierDispatchId: dispatch.id,
          kind: "selfie",
          photo: payload.selfie,
          lat: cleanCoord(payload.lat),
          lng: cleanCoord(payload.lng),
          locationDenied: payload.locationDenied ? true : false,
          capturedAt: now,
        },
      }),
      db.carrierDispatch.update({ where: { id: dispatch.id }, data: { lastSelfieAt: now } }),
    ]);
    return { ok: true };
  } catch (e) {
    console.error("submitCarrierSelfie failed:", e);
    return { ok: false, error: "Couldn't save your selfie. Please try again." };
  }
}

// ── Collect a pickup ─────────────────────────────────────────────────────────
export async function collectCarrierPickup(
  token: string,
  invoiceId: string,
  geo: { lat?: number; lng?: number; locationDenied?: boolean },
): Promise<{ ok: boolean; error?: string; needSelfie?: boolean }> {
  const dispatch = await resolveDispatchByToken(token);
  if (!dispatch || !isDispatchLive(dispatch)) return { ok: false, error: "This link is no longer valid." };
  if (!(await isVerified(dispatch.id))) return { ok: false, error: "Verify the emailed code first." };
  if (dispatch.agreementStatus !== "accepted" || !dispatch.licensePhotoUrl) {
    return { ok: false, error: "Complete identity verification first." };
  }

  const config = await getCarrierConfig();
  if (selfieIsStale(dispatch.lastSelfieAt, config.reverifyMinutes)) {
    return { ok: false, needSelfie: true, error: "Please take a fresh selfie before this pickup." };
  }

  const now = new Date();
  try {
    const result = await db.$transaction(async (tx) => {
      const inv = await tx.invoice.findFirst({
        where: { id: invoiceId, carrierDispatchId: dispatch.id, status: PENDING },
        select: { id: true },
      });
      if (!inv) return { ok: false as const, error: "This pickup isn't available to collect." };

      await tx.pickupVerification.create({
        data: {
          id: crypto.randomUUID(),
          carrierDispatchId: dispatch.id,
          invoiceId: inv.id,
          kind: "collect_location",
          lat: cleanCoord(geo.lat),
          lng: cleanCoord(geo.lng),
          locationDenied: geo.locationDenied ? true : false,
          capturedAt: now,
        },
      });
      await tx.invoice.update({ where: { id: inv.id }, data: { status: COLLECTED } });
      await tx.statusHistory.create({
        data: {
          id: crypto.randomUUID(),
          invoiceId: inv.id,
          status: COLLECTED,
          changedById: dispatch.createdById,
          createdAt: now,
        },
      });

      const remaining = await tx.invoice.count({
        where: { carrierDispatchId: dispatch.id, status: PENDING },
      });
      if (remaining === 0) {
        await tx.carrierDispatch.update({ where: { id: dispatch.id }, data: { status: "completed" } });
      }
      return { ok: true as const };
    });
    return result;
  } catch (e) {
    console.error("collectCarrierPickup failed:", e);
    return { ok: false, error: "Couldn't record the collection. Please try again." };
  }
}
