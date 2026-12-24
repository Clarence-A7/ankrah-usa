import "server-only";
import { db } from "@/app/lib/db";

// Loaders for the super-admin Feedback page: customer delivery reviews (from the
// shared `reviews` table, written by both the Next review API and the PHP portal)
// and inbound emails pulled into `inbox_messages` by the IMAP poller.

export interface ReviewRow {
  id: string;
  rating: number;
  feedback: string | null;
  reviewerName: string | null;
  destinationCity: string | null;
  invoiceNumber: string;
  source: string;
  createdAt: string; // ISO
}

export interface InboxRow {
  id: string;
  fromAddr: string | null;
  fromName: string | null;
  subject: string | null;
  snippet: string | null;
  body: string | null;
  receivedAt: string | null; // ISO
  mailbox: string; // the approved address it landed in
}

export async function getReviews(limit = 200): Promise<ReviewRow[]> {
  const rows = await db.review.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      rating: true,
      feedback: true,
      reviewerName: true,
      destinationCity: true,
      invoiceNumber: true,
      source: true,
      createdAt: true,
    },
  });
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

export async function getInboxMessages(limit = 200): Promise<InboxRow[]> {
  const rows = await db.inboxMessage.findMany({
    orderBy: [{ receivedAt: "desc" }, { createdAt: "desc" }],
    take: limit,
    select: {
      id: true,
      fromAddr: true,
      fromName: true,
      subject: true,
      snippet: true,
      body: true,
      receivedAt: true,
      mailbox: { select: { address: true } },
    },
  });
  return rows.map((m) => ({
    id: m.id,
    fromAddr: m.fromAddr,
    fromName: m.fromName,
    subject: m.subject,
    snippet: m.snippet,
    body: m.body,
    receivedAt: m.receivedAt ? m.receivedAt.toISOString() : null,
    mailbox: m.mailbox?.address ?? "",
  }));
}
