"use server";

import { db } from "../lib/db";
import { getSession } from "../lib/session";
import { buildLabelEntries, type LabelEntry } from "../lib/invoice-labels";

// Who may generate / view labels. Mirrors where the "Label" button lives (the
// admin dashboards). Regenerating a frozen set is super-admin only.
const LABEL_ROLES = ["origin_admin", "destination_admin", "super_admin"];

export interface InvoiceLabelSetResult {
  invoiceNumber: string;
  found: boolean; // the invoice exists
  generatedAt: string | null; // ISO; when the set was first frozen
  regeneratedAt: string | null; // ISO; when a super-admin last regenerated it
  createdNow: boolean; // true if this call froze the set for the first time
  entries: LabelEntry[];
}

export interface InvoiceLabelsResponse {
  success: boolean;
  error?: string;
  canRegenerate: boolean; // current user is a super-admin
  sets: InvoiceLabelSetResult[];
}

// Defensive parse of a stored label payload: always return a clean LabelEntry[].
function parseEntries(payload: string): LabelEntry[] {
  try {
    const raw = JSON.parse(payload);
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (e): e is LabelEntry =>
          e &&
          typeof e.pieceId === "string" &&
          typeof e.payload === "string" &&
          typeof e.invoiceNumber === "string",
      )
      .map((e) => ({
        pieceId: e.pieceId,
        invoiceNumber: e.invoiceNumber,
        itemType: typeof e.itemType === "string" ? e.itemType : "",
        pieceIndex: Number(e.pieceIndex) || 1,
        pieceTotal: Number(e.pieceTotal) || 1,
        payload: e.payload,
      }));
  } catch {
    return [];
  }
}

function loadInvoiceWithCargo(invoiceNumber: string) {
  return db.invoice.findUnique({
    where: { invoiceNumber },
    select: {
      id: true,
      invoiceNumber: true,
      // Cargo only — a money line (surcharge/tax/discount) never gets a label.
      items: {
        where: { isCharge: false },
        select: { id: true, itemType: true, quantity: true },
      },
    },
  });
}

// Return the frozen label set for an invoice, freezing it on first access.
async function getOrCreateSet(
  invoiceNumber: string,
  userId: string,
): Promise<InvoiceLabelSetResult> {
  const empty = {
    invoiceNumber,
    found: false,
    generatedAt: null,
    regeneratedAt: null,
    createdNow: false,
    entries: [],
  } satisfies InvoiceLabelSetResult;

  const invoice = await loadInvoiceWithCargo(invoiceNumber);
  if (!invoice) return empty;

  const existing = await db.invoiceLabelSet.findUnique({
    where: { invoiceId: invoice.id },
  });
  if (existing) {
    return {
      invoiceNumber: invoice.invoiceNumber,
      found: true,
      generatedAt: existing.generatedAt.toISOString(),
      regeneratedAt: existing.regeneratedAt?.toISOString() ?? null,
      createdNow: false,
      entries: parseEntries(existing.payload),
    };
  }

  const entries = buildLabelEntries(invoice.invoiceNumber, invoice.items);
  if (entries.length === 0) {
    // Nothing to freeze yet (no cargo items). Don't persist an empty set — a
    // later click, once items exist, will freeze the real set.
    return {
      invoiceNumber: invoice.invoiceNumber,
      found: true,
      generatedAt: null,
      regeneratedAt: null,
      createdNow: false,
      entries: [],
    };
  }

  try {
    const created = await db.invoiceLabelSet.create({
      data: {
        invoiceId: invoice.id,
        payload: JSON.stringify(entries),
        pieceCount: entries.length,
        generatedById: userId,
      },
    });
    return {
      invoiceNumber: invoice.invoiceNumber,
      found: true,
      generatedAt: created.generatedAt.toISOString(),
      regeneratedAt: null,
      createdNow: true,
      entries,
    };
  } catch {
    // Concurrent create raced us (unique invoiceId). Re-read the winner so both
    // callers see the same frozen set.
    const winner = await db.invoiceLabelSet.findUnique({
      where: { invoiceId: invoice.id },
    });
    if (winner) {
      return {
        invoiceNumber: invoice.invoiceNumber,
        found: true,
        generatedAt: winner.generatedAt.toISOString(),
        regeneratedAt: winner.regeneratedAt?.toISOString() ?? null,
        createdNow: false,
        entries: parseEntries(winner.payload),
      };
    }
    // Couldn't persist and couldn't read a winner — still return the built set
    // so the admin can at least print now (it just isn't frozen).
    return {
      invoiceNumber: invoice.invoiceNumber,
      found: true,
      generatedAt: null,
      regeneratedAt: null,
      createdNow: false,
      entries,
    };
  }
}

// View / print labels for one or more invoices. Freezes each invoice's set on
// first access, then always returns the frozen set — so reprints are identical.
export async function getInvoiceLabelSets(
  invoiceNumbers: string[],
): Promise<InvoiceLabelsResponse> {
  const session = await getSession();
  if (!session?.userId || !LABEL_ROLES.includes(session.role)) {
    return { success: false, error: "Not authorized.", canRegenerate: false, sets: [] };
  }

  const nums = Array.from(
    new Set((invoiceNumbers || []).map((s) => String(s).trim()).filter(Boolean)),
  ).slice(0, 200);

  const sets: InvoiceLabelSetResult[] = [];
  for (const n of nums) {
    sets.push(await getOrCreateSet(n, session.userId));
  }

  return {
    success: true,
    canRegenerate: session.role === "super_admin",
    sets,
  };
}

// Super-admin escape hatch: discard the frozen set and rebuild it from the
// invoice's CURRENT items. Use only when the saved labels are genuinely wrong
// (e.g. the invoice was corrected before any label was physically applied).
export async function regenerateInvoiceLabels(
  invoiceNumber: string,
): Promise<InvoiceLabelsResponse> {
  const session = await getSession();
  if (!session?.userId || session.role !== "super_admin") {
    return {
      success: false,
      error: "Only a super-admin can regenerate labels.",
      canRegenerate: false,
      sets: [],
    };
  }

  const invoice = await loadInvoiceWithCargo(String(invoiceNumber).trim());
  if (!invoice) {
    return { success: false, error: "Invoice not found.", canRegenerate: true, sets: [] };
  }

  const entries = buildLabelEntries(invoice.invoiceNumber, invoice.items);
  const now = new Date();
  const saved = await db.invoiceLabelSet.upsert({
    where: { invoiceId: invoice.id },
    create: {
      invoiceId: invoice.id,
      payload: JSON.stringify(entries),
      pieceCount: entries.length,
      generatedById: session.userId,
    },
    update: {
      payload: JSON.stringify(entries),
      pieceCount: entries.length,
      generatedById: session.userId,
      regeneratedAt: now,
    },
  });

  return {
    success: true,
    canRegenerate: true,
    sets: [
      {
        invoiceNumber: invoice.invoiceNumber,
        found: true,
        generatedAt: saved.generatedAt.toISOString(),
        regeneratedAt: saved.regeneratedAt?.toISOString() ?? null,
        createdNow: false,
        entries,
      },
    ],
  };
}
