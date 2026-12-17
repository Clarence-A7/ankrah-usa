import "server-only";
import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { SECRET_KEY } from "./auth-config";
import { db } from "./db";

// ── Config (app_settings, shared with the PHP side) ──────────────────────────
// Read without an auth gate because the dispatch flow and the public driver link
// both need the real configured values (not role-gated defaults).

export const CARRIER_KEYS = {
  reverifyMinutes: "carrier_selfie_reverify_minutes",
  agreementText: "carrier_agreement_text",
  agreementVersion: "carrier_agreement_version",
} as const;

// Starter agreement — editable by a super admin in Settings. Kept free of
// em-dashes and smart quotes so it renders cleanly in email + plain contexts.
export const DEFAULT_AGREEMENT_TEXT = `Contracted Carrier Pickup Agreement

By accepting this assignment you agree, on behalf of yourself and your carrier company, to the following for every pickup in this run performed for Ankrah F&L:

1. You will personally perform these pickups using the driver and vehicle details provided to Ankrah F&L. You will not re-broker, subcontract, or hand these pickups to any other person or company. If a different driver or vehicle arrives, Ankrah F&L may refuse the pickup and withhold payment.
2. You will collect every item listed, keep it secure and unopened, and deliver it directly to the Ankrah F&L facility without diversion or delay.
3. You will complete the identity and location checks in this app: a photo of yourself and your driver's license when you start, a fresh photo of yourself at every pickup so we can confirm it is you making each collection, and your device location at each collect.
4. You will not open or inspect the contents beyond confirming the item count and visible condition.
5. The agreed amount is paid only after all items arrive at the Ankrah F&L facility, the counts match, and any tamper seals are intact.
6. You confirm you hold valid insurance covering the cargo and the vehicle used for these pickups.

Accepting below is recorded with a timestamp and is binding for this run.`;

export const CARRIER_DEFAULTS = {
  reverifyMinutes: 120,
  agreementVersion: "2026-12-v2",
  agreementText: DEFAULT_AGREEMENT_TEXT,
} as const;

export interface CarrierConfig {
  reverifyMinutes: number;
  agreementText: string;
  agreementVersion: string;
}

export async function getCarrierConfig(): Promise<CarrierConfig> {
  try {
    const rows = await db.app_settings.findMany({
      where: {
        key: {
          in: [
            CARRIER_KEYS.reverifyMinutes,
            CARRIER_KEYS.agreementText,
            CARRIER_KEYS.agreementVersion,
          ],
        },
      },
    });
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const mins = parseInt(map.get(CARRIER_KEYS.reverifyMinutes) ?? "", 10);
    return {
      reverifyMinutes:
        Number.isFinite(mins) && mins > 0 ? mins : CARRIER_DEFAULTS.reverifyMinutes,
      agreementText: map.get(CARRIER_KEYS.agreementText) || CARRIER_DEFAULTS.agreementText,
      agreementVersion:
        map.get(CARRIER_KEYS.agreementVersion) || CARRIER_DEFAULTS.agreementVersion,
    };
  } catch {
    return { ...CARRIER_DEFAULTS };
  }
}

// ── Crypto helpers ───────────────────────────────────────────────────────────

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

/** Raw link token (64 hex chars). Only the SHA-256 is stored. */
export function newLinkToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

/** 6-digit numeric OTP, emailed to the driver to open the link. */
export function newOtp(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

// ── Run-scoped cookie (proves this device cleared the OTP for this dispatch) ──

export const RUN_COOKIE = "carrier_run";

export async function signRunCookie(dispatchId: string, expiresAt: Date): Promise<string> {
  return await new SignJWT({ did: dispatchId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(SECRET_KEY);
}

export async function verifyRunCookie(jwt: string | undefined): Promise<string | null> {
  if (!jwt) return null;
  try {
    const { payload } = await jwtVerify(jwt, SECRET_KEY, { algorithms: ["HS256"] });
    return typeof payload.did === "string" ? payload.did : null;
  } catch {
    return null;
  }
}

// ── Dispatch lookup / status ─────────────────────────────────────────────────

// Terminal statuses that can never act on the link again.
export const DEAD_STATUSES = new Set(["declined", "completed", "expired", "revoked"]);

export async function resolveDispatchByToken(rawToken: string) {
  if (!rawToken || rawToken.length < 16) return null;
  return db.carrierDispatch.findUnique({ where: { tokenHash: sha256Hex(rawToken) } });
}

/** True when the dispatch can still be opened/acted on by the driver. */
export function isDispatchLive(d: { status: string; expiresAt: Date }): boolean {
  if (DEAD_STATUSES.has(d.status)) return false;
  return d.expiresAt.getTime() > Date.now();
}

export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!),
  );
}

export function appBaseUrl(): string {
  return (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
}
