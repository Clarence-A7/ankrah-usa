import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { SECRET_KEY } from "./auth-config";

// Stateless review link token. Signed with the same HS256 key as the session
// (app/lib/auth-config.ts) so no DB row is needed for the emailed link — the
// review row is created/updated only when the customer actually submits.
//
// The token carries the invoice id and a fixed purpose so a session cookie can
// never be replayed here and vice-versa. ~60-day lifetime: long enough that a
// customer who opens the email a few weeks later can still rate the delivery.
const REVIEW_PURPOSE = "review";
const REVIEW_TOKEN_TTL = "60d";

export async function signReviewToken(invoiceId: string): Promise<string> {
  return new SignJWT({ invoiceId, purpose: REVIEW_PURPOSE })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(REVIEW_TOKEN_TTL)
    .sign(SECRET_KEY);
}

/** Returns the invoiceId if the token is a valid, unexpired review token, else null. */
export async function verifyReviewToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, SECRET_KEY, {
      algorithms: ["HS256"],
    });
    if (payload.purpose !== REVIEW_PURPOSE) return null;
    const invoiceId = payload.invoiceId;
    if (typeof invoiceId !== "string" || !invoiceId) return null;
    return invoiceId;
  } catch {
    return null;
  }
}
