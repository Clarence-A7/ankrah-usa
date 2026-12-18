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
import { appBaseUrl } from "../lib/carrier";
import { matchSelfies, type FaceVerdict } from "../lib/verify";
import { applyCollectDecision, cleanCoord } from "../lib/carrier-collect";

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 6;
const READY = "Ready For Pickup";
const PENDING = "Pending Pickup";
const COLLECTED = "Collected";

type DeadReason =
  | "invalid"
  | "declined"
  | "completed"
  | "expired"
  | "revoked"
  | "delivered";

export interface CarrierRunState {
  step: "otp" | "agreement" | "identity" | "run" | "dropoff" | "dead";
  deadReason?: DeadReason;
  driverName?: string;
  carrierCompany?: string | null;
  emailMasked?: string;
  agreement?: { text: string; version: string; amount: number | null };
  summary?: { count: number; areas: string[] };
  // Set on the "dropoff" step: where the collected run must be delivered.
  dropoff?: { name: string; address: string };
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
    // Per-collect face-verification state (see collectCarrierPickup):
    held?: boolean; // the face match failed repeatedly — blocked awaiting admin approval
    overrideReady?: boolean; // an admin approved this pickup — the driver may now collect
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

const dataUrlOk = (s: unknown): s is string =>
  typeof s === "string" && /^data:image\/(png|jpe?g|webp);base64,/.test(s) && s.length < 8_000_000;

// ── Page state ───────────────────────────────────────────────────────────────
export async function getCarrierRunState(token: string): Promise<CarrierRunState> {
  const dispatch = await resolveDispatchByToken(token);
  if (!dispatch) return { step: "dead", deadReason: "invalid" };

  if (["declined", "completed", "revoked", "delivered"].includes(dispatch.status)) {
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
    return { step: "identity", ...base };
  }

  const invoices = await db.invoice.findMany({
    where: { carrierDispatchId: dispatch.id, status: { in: [PENDING, COLLECTED] } },
    include: { items: { select: { itemType: true, quantity: true, isCharge: true } } },
  });

  // All pickups collected (and there was at least one) → the final drop-off step:
  // deliver the run to the facility and capture a POD. The driver's delivery is a
  // CLAIM; the run only truly completes when an admin confirms receipt per item.
  const pendingCount = invoices.filter((i) => i.status === PENDING).length;
  if (invoices.length > 0 && pendingCount === 0 && !dispatch.deliveredAt) {
    return {
      step: "dropoff",
      ...base,
      dropoff: {
        name: dispatch.dropoffName ?? "the Ankrah F&L facility",
        address: dispatch.dropoffAddress ?? "",
      },
    };
  }

  // Shared run ordering: farthest-from-hub first (see app/lib/pickup-run.ts).
  invoices.sort(compareRunFarthestFirst);

  return {
    step: "run",
    ...base,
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
      held: dispatch.heldInvoiceId === i.id,
      overrideReady: dispatch.overrideInvoiceId === i.id,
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

// ── Enrolment (once, before the run) ─────────────────────────────────────────
// Captures the reference selfie + licence. The selfie stored here (kind
// "selfie", no invoiceId) is the baseline every arrival selfie is matched to.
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

// Notify the dispatching admin that a pickup is blocked on a failed face match
// and needs their approval. Best-effort — never throws.
async function notifyHold(
  dispatch: { id: string; createdById: string; driverName: string },
  invoiceNumber: string,
): Promise<void> {
  try {
    const admin = await db.user.findUnique({
      where: { id: dispatch.createdById },
      select: { email: true, name: true },
    });
    if (!admin?.email) return;
    await sendMail({
      to: admin.email,
      subject: `Pickup needs approval — ${dispatch.driverName} (${invoiceNumber})`,
      bodyHtml: `<p>Hi ${escapeHtml(admin.name ?? "")},</p>
        <p>The driver <strong>${escapeHtml(dispatch.driverName)}</strong> could not be matched to their enrolment selfie at pickup <strong>${escapeHtml(invoiceNumber)}</strong>, so the collection is on hold.</p>
        <p>Review the enrolment and arrival selfies and approve or reassign it in the Contracted Carriers dashboard:</p>
        <p><a href="${appBaseUrl()}/dashboard/admins/carriers">Open Contracted Carriers</a></p>`,
    });
  } catch (e) {
    console.error("notifyHold email failed:", e);
  }
}

// ── Collect a pickup (gated by a fresh arrival selfie face match) ────────────
// Every collect requires a live selfie taken at the address. It is matched
// against the enrolment selfie: a clear match collects; mismatch/uncertain is
// retried a few times then held for admin approval; a service error fails open
// (collects, flagged) so our own outage never strands a driver at the door.
// The DB effects live in app/lib/carrier-collect.ts (applyCollectDecision) so
// they can be tested without a request context; this wrapper does auth, the
// face-match call, and the admin email on a new hold.
export async function collectCarrierPickup(
  token: string,
  invoiceId: string,
  payload: { selfie?: string; lat?: number; lng?: number; locationDenied?: boolean },
): Promise<{
  ok: boolean;
  error?: string;
  retry?: boolean;
  attemptsLeft?: number;
  held?: boolean;
  verdict?: FaceVerdict;
}> {
  const dispatch = await resolveDispatchByToken(token);
  if (!dispatch || !isDispatchLive(dispatch)) return { ok: false, error: "This link is no longer valid." };
  if (!(await isVerified(dispatch.id))) return { ok: false, error: "Verify the emailed code first." };
  if (dispatch.agreementStatus !== "accepted" || !dispatch.licensePhotoUrl) {
    return { ok: false, error: "Complete identity verification first." };
  }
  if (!dataUrlOk(payload.selfie)) {
    return { ok: false, error: "A fresh selfie is required to collect this pickup." };
  }
  const selfie = payload.selfie;
  const geo = { selfie, lat: payload.lat, lng: payload.lng, locationDenied: payload.locationDenied };
  const now = new Date();

  // The invoice must still be an open pickup on this dispatch.
  const inv = await db.invoice.findFirst({
    where: { id: invoiceId, carrierDispatchId: dispatch.id, status: PENDING },
    select: { id: true, invoiceNumber: true },
  });
  if (!inv) return { ok: false, error: "This pickup isn't available to collect." };

  try {
    // Admin override: approved despite a failed match — collect, no re-match.
    if (dispatch.overrideInvoiceId === inv.id) {
      const r = await applyCollectDecision(db, dispatch, inv.id, geo, { kind: "override" }, now);
      return { ok: true, verdict: r.verdict };
    }

    // Match the arrival selfie against the enrolment selfie (network call — kept
    // out of any DB transaction). Falls back to the dispatch headshot if the
    // enrolment selfie row is somehow missing.
    const reference = await db.pickupVerification.findFirst({
      where: { carrierDispatchId: dispatch.id, kind: "selfie", invoiceId: null, photo: { not: null } },
      orderBy: { capturedAt: "asc" },
      select: { photo: true },
    });
    const refPhoto = reference?.photo ?? dispatch.driverPhotoUrl;
    const match = await matchSelfies(refPhoto, selfie);

    const result = await applyCollectDecision(
      db,
      dispatch,
      inv.id,
      geo,
      { kind: "match", verdict: match.verdict, rationale: match.rationale },
      now,
    );

    if (result.outcome === "collected") return { ok: true, verdict: result.verdict };
    if (result.outcome === "held") {
      if (result.firstHold) await notifyHold(dispatch, inv.invoiceNumber);
      return { ok: false, held: true, verdict: result.verdict };
    }
    return { ok: false, retry: true, attemptsLeft: result.attemptsLeft, verdict: result.verdict };
  } catch (e) {
    console.error("collectCarrierPickup failed:", e);
    return { ok: false, error: "Couldn't record the collection. Please try again." };
  }
}

// ── Deliver to facility (the driver's drop-off CLAIM) ─────────────────────────
// After every pickup is collected, the driver delivers the run to the dispatch's
// drop-off facility and captures a POD photo. This records the claim (POD +
// timestamp + best-effort location) and marks the link "delivered" — it does NOT
// complete the run or clear the carrier for payment. That happens only when an
// admin confirms receipt per item (Mark as Received). Location is best-effort and
// never gates the button.
export async function confirmCarrierDelivery(
  token: string,
  payload: { pod?: string; lat?: number; lng?: number; locationDenied?: boolean },
): Promise<{ ok: boolean; error?: string }> {
  const dispatch = await resolveDispatchByToken(token);
  if (!dispatch) return { ok: false, error: "This link is no longer valid." };
  if (dispatch.deliveredAt) return { ok: true }; // idempotent — already delivered
  if (!isDispatchLive(dispatch)) return { ok: false, error: "This link is no longer valid." };
  if (!(await isVerified(dispatch.id))) return { ok: false, error: "Verify the emailed code first." };
  if (dispatch.agreementStatus !== "accepted" || !dispatch.licensePhotoUrl) {
    return { ok: false, error: "Complete identity verification first." };
  }
  if (!dataUrlOk(payload.pod)) {
    return { ok: false, error: "A clear drop-off photo is required." };
  }

  // Every pickup must be collected before the run can be delivered.
  const stillPending = await db.invoice.count({
    where: { carrierDispatchId: dispatch.id, status: PENDING },
  });
  if (stillPending > 0) {
    return { ok: false, error: "Collect every pickup before delivering the run." };
  }

  const now = new Date();
  try {
    await db.$transaction([
      db.pickupVerification.create({
        data: {
          id: crypto.randomUUID(),
          carrierDispatchId: dispatch.id,
          kind: "dropoff_pod",
          photo: payload.pod,
          lat: cleanCoord(payload.lat),
          lng: cleanCoord(payload.lng),
          locationDenied: payload.locationDenied ? true : false,
          capturedAt: now,
        },
      }),
      db.carrierDispatch.update({
        where: { id: dispatch.id },
        data: {
          status: "delivered",
          deliveredAt: now,
          deliveryLat: cleanCoord(payload.lat),
          deliveryLng: cleanCoord(payload.lng),
        },
      }),
    ]);
    return { ok: true };
  } catch (e) {
    console.error("confirmCarrierDelivery failed:", e);
    return { ok: false, error: "Couldn't record the delivery. Please try again." };
  }
}
