import "server-only";
import { sendMail } from "./mail";
import { escapeHtml, appBaseUrl } from "./carrier";

const BRAND = "#2e63af";

function money(n: number | null | undefined): string {
  if (n == null) return "the agreed amount";
  return "$" + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ── Driver: dispatch email with Accept / Decline ─────────────────────────────
// Both buttons deep-link to the one-time page; the driver enters the emailed OTP
// there, reads the full agreement, and formally accepts/declines (recorded with
// a timestamp). The email is only the entry point.
export async function sendCarrierDispatchEmail(params: {
  to: string;
  driverName: string;
  rawToken: string;
  otp: string;
  agreedAmount: number | null;
  pickupCount: number;
  areas: string[];
  carrierCompany?: string | null;
}): Promise<void> {
  const base = appBaseUrl();
  const acceptUrl = `${base}/carrier/${params.rawToken}`;
  const declineUrl = `${base}/carrier/${params.rawToken}?action=decline`;
  const areaText = params.areas.length ? escapeHtml(params.areas.join(", ")) : "see details after opening";

  await sendMail({
    to: params.to,
    subject: `Pickup assignment from Ankrah F&L (${params.pickupCount} ${params.pickupCount === 1 ? "stop" : "stops"})`,
    bodyHtml: `
      <p>Hi ${escapeHtml(params.driverName)},</p>
      <p>${params.carrierCompany ? escapeHtml(params.carrierCompany) + " has" : "You have"} been offered a pickup run for <strong>Ankrah F&amp;L</strong>.</p>
      <table style="margin:14px 0;font-size:0.95rem;color:#334155;">
        <tr><td style="padding:2px 10px 2px 0;color:#64748b;">Stops</td><td><strong>${params.pickupCount}</strong></td></tr>
        <tr><td style="padding:2px 10px 2px 0;color:#64748b;">Areas</td><td>${areaText}</td></tr>
        <tr><td style="padding:2px 10px 2px 0;color:#64748b;">Agreed payment</td><td><strong>${money(params.agreedAmount)}</strong></td></tr>
      </table>
      <p>Open the secure link below to review the full carrier agreement and accept or decline. When it opens, enter the 6-digit code below, then verify your identity before any addresses are shown.</p>
      <p style="font-size:0.85rem;color:#64748b;margin:18px 0 2px;">Your one-time code to open the link</p>
      <p style="font-size:1.8rem;font-weight:bold;letter-spacing:4px;color:${BRAND};margin:0 0 6px;">${escapeHtml(params.otp)}</p>
      <p style="font-size:0.82rem;color:#94a3b8;margin:0 0 8px;">Keep this code private — it's how we confirm it's you.</p>
      <p style="margin:24px 0;">
        <a href="${acceptUrl}" style="display:inline-block;background:${BRAND};color:#fff;text-decoration:none;padding:12px 26px;border-radius:8px;font-weight:bold;">Accept assignment</a>
        &nbsp;&nbsp;
        <a href="${declineUrl}" style="display:inline-block;background:#fff;color:#b91c1c;border:1px solid #fecaca;text-decoration:none;padding:12px 26px;border-radius:8px;font-weight:bold;">Decline</a>
      </p>
      <p style="font-size:0.82rem;color:#94a3b8;">If the buttons don't work, paste this link into your browser:<br>${acceptUrl}</p>
      <p style="font-size:0.82rem;color:#94a3b8;">This link is for you only. Do not share it. It expires once the run is complete.</p>`,
  });
}

// ── Driver: one-time code to open the link ───────────────────────────────────
export async function sendCarrierOtpEmail(params: {
  to: string;
  driverName: string;
  otp: string;
  minutes: number;
}): Promise<void> {
  await sendMail({
    to: params.to,
    subject: `Your Ankrah F&L pickup code: ${params.otp}`,
    bodyHtml: `
      <p>Hi ${escapeHtml(params.driverName)},</p>
      <p>Your one-time code to open your pickup run is:</p>
      <p style="font-size:1.8rem;font-weight:bold;letter-spacing:4px;color:${BRAND};margin:18px 0;">${params.otp}</p>
      <p style="font-size:0.85rem;color:#64748b;">This code expires in ${params.minutes} minutes. If you didn't request it, you can ignore this email.</p>`,
  });
}

// ── Customer: "driver dispatched" notice ─────────────────────────────────────
export async function sendCustomerDispatchNotice(params: {
  to: string;
  customerName: string;
  invoiceNumber: string;
  driverName: string;
  driverPhotoUrl: string;
  truck: string;
  plate: string;
}): Promise<void> {
  const truckLine = [params.truck, params.plate ? `Plate ${params.plate}` : ""]
    .filter(Boolean)
    .map(escapeHtml)
    .join(" &middot; ");

  await sendMail({
    to: params.to,
    subject: `A driver has been dispatched for pickup ${params.invoiceNumber}`,
    bodyHtml: `
      <p>Hi ${escapeHtml(params.customerName)},</p>
      <p><strong>${escapeHtml(params.driverName)}</strong> has been dispatched to pick up your package (${escapeHtml(params.invoiceNumber)}).</p>
      <div style="margin:16px 0;padding:14px;border:1px solid #e2e8f0;border-radius:10px;max-width:360px;">
        ${params.driverPhotoUrl ? `<img src="${params.driverPhotoUrl}" alt="Driver" style="width:88px;height:88px;object-fit:cover;border-radius:10px;border:1px solid #e2e8f0;" />` : ""}
        <p style="margin:10px 0 2px;font-weight:bold;">${escapeHtml(params.driverName)}</p>
        ${truckLine ? `<p style="margin:0;color:#475569;font-size:0.9rem;">${truckLine}</p>` : ""}
      </div>
      <p style="background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:10px 12px;color:#9a3412;font-size:0.9rem;">
        For your safety: match the person and vehicle to the details above before handing over anything.
        If someone else arrives, or the vehicle doesn't match, do not release your items and contact us right away.
      </p>`,
  });
}
