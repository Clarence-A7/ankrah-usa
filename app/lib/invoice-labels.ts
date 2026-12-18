// Shared QR-label generation logic for invoice piece labels.
//
// This is the SINGLE source of truth for what a label's QR encodes and how an
// invoice's manifest items expand into per-piece labels. Both the server action
// that *freezes* a label set (app/actions/invoice-labels.ts) and the print modal
// that renders it import from here, so a frozen set and a freshly-built one are
// byte-identical.
//
// A frozen set is saved the first time "Label" is clicked for an invoice and is
// reprinted verbatim thereafter — so a reprint always matches the stickers
// already on the boxes, even if the invoice's items are edited later.

export interface LabelItemInput {
  id: string;
  itemType: string;
  quantity: number;
}

export interface LabelEntry {
  // Unique per physical piece: `${itemId}-${pieceIndex}`.
  pieceId: string;
  invoiceNumber: string;
  itemType: string;
  pieceIndex: number;
  pieceTotal: number;
  // The exact string encoded into the QR code.
  payload: string;
}

// Must match the shape lib/label-parser.ts expects for JSON QR labels, so the
// container-loading scanner (parseItemLabel) can read these directly. Field
// names are invoiceNumber / itemType / itemId / quantity — not abbreviated — to
// match what the loading terminal destructures. Deliberately excludes PII: no
// consigner/consignee name, phone, email, or address is ever encoded, since a
// printed label can be lost, photographed, or left on a pallet.
export function buildQrPayload(
  invoiceNumber: string,
  itemType: string,
  pieceId: string,
): string {
  return JSON.stringify({
    invoiceNumber,
    itemType,
    // Unique per physical piece so each barrel/box carries its own label and
    // the scanner can dedupe at the piece level if/when that's enabled.
    itemId: pieceId,
    // Each QR represents exactly ONE physical piece.
    quantity: 1,
  });
}

// Expand an invoice's manifest items into one label per PHYSICAL PIECE: a
// "Barrel ×10" line becomes 10 labels (Piece 1..10), "2 Barrels + 2 Boxes"
// becomes 4 — each carrying its own item name, so every piece gets its own
// sticker to scan. Pass CARGO items only (isCharge = false); money lines
// (surcharge/tax/discount) must never get a label.
export function buildLabelEntries(
  invoiceNumber: string,
  items: LabelItemInput[],
): LabelEntry[] {
  return items.flatMap((item) => {
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    return Array.from({ length: qty }, (_, i): LabelEntry => {
      const pieceId = `${item.id}-${i + 1}`;
      return {
        pieceId,
        invoiceNumber,
        itemType: item.itemType,
        pieceIndex: i + 1,
        pieceTotal: qty,
        payload: buildQrPayload(invoiceNumber, item.itemType, pieceId),
      };
    });
  });
}
