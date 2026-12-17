import crypto from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import type { FaceVerdict } from "./verify";

// Core of the contracted-carrier collect step, extracted from the
// "use server" action so it can be exercised by a test harness against the DB
// without the Next.js request context (cookies/auth) or the live camera.
//
// The server action (app/actions/carrier-link.ts) handles auth, validation and
// the matchSelfies() network call, then hands the verdict here. The admin
// email on a new hold is sent by the action (kept out of this core so tests
// never send mail).

const PENDING = "Pending Pickup";
const COLLECTED = "Collected";

// A fresh arrival selfie gates every collect. The driver gets this many tries
// to pass the face match before the pickup is held for admin approval.
export const MAX_FACE_ATTEMPTS = 3;

export type Geo = { lat?: number; lng?: number; locationDenied?: boolean };

export function cleanCoord(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

// The dispatch fields the collect core reads (subset of CarrierDispatch).
export interface CollectDispatch {
  id: string;
  createdById: string;
  heldInvoiceId: string | null;
  overrideInvoiceId: string | null;
}

export type CollectDecision =
  | { kind: "override" }
  | { kind: "match"; verdict: FaceVerdict; rationale: string };

export type CollectOutcome =
  | { outcome: "collected"; verdict: FaceVerdict }
  | { outcome: "retry"; attemptsLeft: number; verdict: FaceVerdict }
  | { outcome: "held"; firstHold: boolean; verdict: FaceVerdict };

// Mark an invoice collected inside an open transaction (location capture +
// status + history + run-completion check). The arrival selfie row is created
// by the caller before this runs.
export async function markCollected(
  tx: Prisma.TransactionClient,
  dispatch: CollectDispatch,
  invoiceId: string,
  geo: Geo,
  now: Date,
): Promise<void> {
  await tx.pickupVerification.create({
    data: {
      id: crypto.randomUUID(),
      carrierDispatchId: dispatch.id,
      invoiceId,
      kind: "collect_location",
      lat: cleanCoord(geo.lat),
      lng: cleanCoord(geo.lng),
      locationDenied: geo.locationDenied ? true : false,
      capturedAt: now,
    },
  });
  await tx.invoice.update({ where: { id: invoiceId }, data: { status: COLLECTED } });
  await tx.statusHistory.create({
    data: {
      id: crypto.randomUUID(),
      invoiceId,
      status: COLLECTED,
      changedById: dispatch.createdById,
      createdAt: now,
    },
  });
  const remaining = await tx.invoice.count({
    where: { carrierDispatchId: dispatch.id, status: PENDING },
  });
  // Complete the run when nothing is left, and clear any hold/override — but
  // only the one that belongs to THIS invoice, never another pickup's.
  const data: Prisma.CarrierDispatchUpdateInput = {};
  if (remaining === 0) data.status = "completed";
  if (dispatch.heldInvoiceId === invoiceId) {
    data.heldInvoiceId = null;
    data.heldAt = null;
  }
  if (dispatch.overrideInvoiceId === invoiceId) {
    data.overrideInvoiceId = null;
    data.overrideById = null;
    data.overrideAt = null;
  }
  if (Object.keys(data).length > 0) {
    await tx.carrierDispatch.update({ where: { id: dispatch.id }, data });
  }
}

// Given a verdict (or an admin override), record the arrival selfie and either
// collect the pickup, ask the driver to retry, or hold it for approval. A
// service "error" verdict fails OPEN (collects, flagged) so our own outage
// never strands a driver; mismatch/uncertain fail closed (retry then hold).
export async function applyCollectDecision(
  db: PrismaClient,
  dispatch: CollectDispatch,
  invoiceId: string,
  payload: { selfie: string } & Geo,
  decision: CollectDecision,
  now: Date,
): Promise<CollectOutcome> {
  const geo: Geo = { lat: payload.lat, lng: payload.lng, locationDenied: payload.locationDenied };

  if (decision.kind === "override") {
    await db.$transaction(async (tx) => {
      await tx.pickupVerification.create({
        data: {
          id: crypto.randomUUID(),
          carrierDispatchId: dispatch.id,
          invoiceId,
          kind: "collect_selfie",
          photo: payload.selfie,
          lat: cleanCoord(geo.lat),
          lng: cleanCoord(geo.lng),
          locationDenied: geo.locationDenied ? true : false,
          matchVerdict: "override",
          matchRationale: "Approved by an admin after a failed face match.",
          matchCheckedAt: now,
          capturedAt: now,
        },
      });
      await tx.carrierDispatch.update({ where: { id: dispatch.id }, data: { lastSelfieAt: now } });
      await markCollected(tx, dispatch, invoiceId, geo, now);
    });
    return { outcome: "collected", verdict: "match" };
  }

  const passed = decision.verdict === "match" || decision.verdict === "error"; // error → fail open

  return db.$transaction(async (tx): Promise<CollectOutcome> => {
    await tx.pickupVerification.create({
      data: {
        id: crypto.randomUUID(),
        carrierDispatchId: dispatch.id,
        invoiceId,
        kind: "collect_selfie",
        photo: payload.selfie,
        lat: cleanCoord(geo.lat),
        lng: cleanCoord(geo.lng),
        locationDenied: geo.locationDenied ? true : false,
        matchVerdict: decision.verdict,
        matchRationale: decision.rationale,
        matchCheckedAt: now,
        capturedAt: now,
      },
    });

    if (passed) {
      await tx.carrierDispatch.update({ where: { id: dispatch.id }, data: { lastSelfieAt: now } });
      await markCollected(tx, dispatch, invoiceId, geo, now);
      return { outcome: "collected", verdict: decision.verdict };
    }

    // Failed identity match — count attempts for this pickup.
    const fails = await tx.pickupVerification.count({
      where: {
        carrierDispatchId: dispatch.id,
        invoiceId,
        kind: "collect_selfie",
        matchVerdict: { in: ["mismatch", "uncertain"] },
      },
    });
    if (fails >= MAX_FACE_ATTEMPTS) {
      const firstHold = dispatch.heldInvoiceId !== invoiceId;
      await tx.carrierDispatch.update({
        where: { id: dispatch.id },
        data: { heldInvoiceId: invoiceId, heldAt: now },
      });
      return { outcome: "held", firstHold, verdict: decision.verdict };
    }
    return { outcome: "retry", attemptsLeft: MAX_FACE_ATTEMPTS - fails, verdict: decision.verdict };
  });
}
