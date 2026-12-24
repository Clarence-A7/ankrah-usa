// app/api/reviews/route.ts
//
// Public endpoint that records a delivery review submitted from the emailed
// review link. Auth is the signed review token (app/lib/review-token.ts) — it
// pins the submission to one invoice, so no session is required. The matching
// portal path lives in PHP (api/submit_review.php) for logged-in customers.
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/app/lib/db";
import { verifyReviewToken } from "@/app/lib/review-token";
import { sendMail } from "@/app/lib/mail";

const COMPANY_INBOX = process.env.REVIEWS_INBOX || "contact@ankrahfl.com";
const MAX_FEEDBACK = 4000;

function escapeHtml(s: string): string {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!),
  );
}

export async function POST(req: NextRequest) {
  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const b = (body ?? {}) as { token?: unknown; rating?: unknown; feedback?: unknown };

  const token = typeof b.token === "string" ? b.token : "";
  const invoiceId = token ? await verifyReviewToken(token) : null;
  if (!invoiceId) {
    return NextResponse.json(
      { error: "This review link is invalid or has expired." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const rating = Number(b.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json(
      { error: "Please choose a rating from 1 to 5 stars." },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const feedback =
    typeof b.feedback === "string" ? b.feedback.trim().slice(0, MAX_FEEDBACK) : "";

  const invoice = await db.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      invoiceNumber: true,
      consignerName: true,
      destinationCity: true,
      customerCode: true,
    },
  });
  if (!invoice) {
    return NextResponse.json(
      { error: "Shipment not found." },
      { status: 404, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  try {
    await db.review.upsert({
      where: { invoiceId },
      update: {
        rating,
        feedback: feedback || null,
        reviewerName: invoice.consignerName,
        destinationCity: invoice.destinationCity,
        invoiceNumber: invoice.invoiceNumber,
        customerCode: invoice.customerCode ?? null,
        source: "email",
      },
      create: {
        invoiceId,
        invoiceNumber: invoice.invoiceNumber,
        customerCode: invoice.customerCode ?? null,
        rating,
        feedback: feedback || null,
        reviewerName: invoice.consignerName,
        destinationCity: invoice.destinationCity,
        source: "email",
      },
    });
  } catch (err) {
    console.error("Failed to save review:", err);
    return NextResponse.json(
      { error: "Could not save your review. Please try again." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  // Notify the company inbox — best-effort, never fails the save.
  try {
    const stars = "★".repeat(rating) + "☆".repeat(5 - rating);
    await sendMail({
      to: COMPANY_INBOX,
      subject: `New review — #${invoice.invoiceNumber} (${rating}/5)`,
      bodyHtml: `
        <h2 style="color:#0f172a;font-size:1.2rem;margin:0 0 6px;text-align:center;">New delivery review</h2>
        <p style="text-align:center;font-size:1.4rem;color:#e0a528;letter-spacing:3px;margin:0 0 18px;">${stars}</p>
        <p style="margin:0 0 8px;"><strong>Invoice:</strong> #${escapeHtml(invoice.invoiceNumber)}</p>
        <p style="margin:0 0 8px;"><strong>Customer:</strong> ${escapeHtml(invoice.consignerName)}</p>
        <p style="margin:0 0 8px;"><strong>Destination:</strong> ${escapeHtml(invoice.destinationCity)}</p>
        <p style="margin:0 0 4px;"><strong>Rating:</strong> ${rating} / 5</p>
        ${
          feedback
            ? `<p style="margin:14px 0 4px;font-weight:600;color:#0f172a;">Feedback</p><p style="margin:0;white-space:pre-wrap;">${escapeHtml(feedback)}</p>`
            : `<p style="margin:14px 0 0;color:#94a3b8;">No written feedback left.</p>`
        }`,
    });
  } catch (mailErr) {
    console.error(`Review notification email failed for ${invoice.invoiceNumber}:`, mailErr);
  }

  return NextResponse.json(
    { success: true },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function GET() {
  return NextResponse.json({ error: "Method not allowed" }, { status: 405 });
}
