"use client";

import React, { useMemo, useState } from "react";
import { QRCodeCanvas } from "qrcode.react"; // named export in qrcode.react v3+ — generates QR client-side, no data leaves the browser
import { X, Printer } from "lucide-react";

interface QRModalItem {
  id: string;
  itemType: string;
  quantity: number;
}

interface QRInvoiceGroup {
  invoiceNumber: string;
  items: QRModalItem[];
}

interface PrintInvoiceQRModalProps {
  invoices: QRInvoiceGroup[];
  onClose: () => void;
}

// Must match the shape lib/label-parser.ts expects for JSON QR labels, so
// the container-loading scanner (parseItemLabel) can read these directly.
// Field names are invoiceNumber / itemType / itemId / quantity — not
// abbreviated (inv/type) — to match what the loading terminal destructures.
// Still deliberately excludes PII: no consigner/consignee name, phone,
// email, or address is ever encoded, since a printed label can be lost,
// photographed, or left on a pallet.
function buildQrPayload(
  invoiceNumber: string,
  item: QRModalItem,
  pieceId: string,
) {
  return JSON.stringify({
    invoiceNumber,
    itemType: item.itemType,
    // Unique per physical piece so each barrel/box carries its own label and
    // the scanner can dedupe at the piece level if/when that's enabled.
    itemId: pieceId,
    // Each QR represents exactly ONE physical piece.
    quantity: 1,
  });
}

export default function PrintInvoiceQRModal({
  invoices,
  onClose,
}: PrintInvoiceQRModalProps) {
  // One QR per PHYSICAL PIECE, not per item row: a "Barrel ×10" line prints 10
  // separate labels (Piece 1..10), "2 Barrels + 2 Boxes" prints 4 — each
  // carrying its own item name, so every piece gets its own sticker to scan.
  const invoiceGroups = useMemo(
    () =>
      invoices.map((inv) => ({
        invoiceNumber: inv.invoiceNumber,
        entries: inv.items.flatMap((item) => {
          const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
          return Array.from({ length: qty }, (_, i) => {
            const pieceId = `${item.id}-${i + 1}`;
            return {
              item,
              pieceId,
              pieceIndex: i + 1,
              pieceTotal: qty,
              payload: buildQrPayload(inv.invoiceNumber, item, pieceId),
            };
          });
        }),
      })),
    [invoices],
  );

  // Total QR codes to be printed (one per piece).
  const totalItemCount = invoiceGroups.reduce(
    (sum, group) => sum + group.entries.length,
    0,
  );

  const isBulk = invoices.length > 1;
  const headerTitle = isBulk
    ? `QR Codes — ${invoices.length} Invoices`
    : `QR Codes — Invoice ${invoices[0]?.invoiceNumber ?? ""}`;

  // Each QR prints on its OWN sheet (one label per physical piece). The toggle
  // picks the paper: "letter" centres a 4x6 label on an office page (works on a
  // normal inkjet now), "thermal" sets the page itself to 4x6 for a dedicated
  // label/Zebra printer later. Default letter — the common office printer.
  const [labelSize, setLabelSize] = useState<"letter" | "thermal">("letter");

  const handlePrint = () => window.print();

  return (
    <div className="qrModalOverlay" role="dialog" aria-modal="true">
      <div className="qrModalPanel">
        <div className="qrModalHeader">
          <h2>{headerTitle}</h2>
          <div className="qrModalHeaderActions">
            <div className="qrSizeToggle" role="group" aria-label="Label size">
              <button
                type="button"
                className={labelSize === "letter" ? "qrSizeActive" : ""}
                onClick={() => setLabelSize("letter")}
              >
                Office sheet
              </button>
              <button
                type="button"
                className={labelSize === "thermal" ? "qrSizeActive" : ""}
                onClick={() => setLabelSize("thermal")}
              >
                4×6 label
              </button>
            </div>
            <button type="button" onClick={handlePrint} className="qrPrintBtn">
              <Printer size={16} />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="qrCloseBtn"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {totalItemCount === 0 ? (
          <p className="qrEmptyState">No manifest items to print.</p>
        ) : (
          <>
          <p className="qrPrintHint">
            {totalItemCount} label{totalItemCount === 1 ? "" : "s"} — each prints
            on its own{" "}
            {labelSize === "thermal" ? "4×6 label" : "sheet (one per page)"}.
          </p>
          <div className="qrPrintWrapper">
            {invoiceGroups.map((group) => (
              <div key={group.invoiceNumber} className="qrInvoiceGroup">
                {isBulk && (
                  <h3 className="qrInvoiceGroupTitle">
                    Invoice {group.invoiceNumber}
                  </h3>
                )}
                {group.entries.length === 0 ? (
                  <p className="qrEmptyState">
                    No manifest items on this invoice.
                  </p>
                ) : (
                  <div className="qrPrintGrid">
                    {group.entries.map((entry) => (
                      <div key={entry.pieceId} className="qrPrintCard">
                        <p className="qrCardInv">INV {group.invoiceNumber}</p>
                        <p className="qrCardPiece">
                          {entry.pieceTotal > 1
                            ? `Piece ${entry.pieceIndex} of ${entry.pieceTotal}`
                            : "Single piece"}
                        </p>
                        <QRCodeCanvas
                          value={entry.payload}
                          size={256}
                          level="M"
                          includeMargin
                        />
                        <p className="qrCardLabel">{entry.item.itemType}</p>
                        <p className="qrCardBrand">Shipped by Ankrah F&L</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          </>
        )}
      </div>

      {/* Print-only styling: one QR label per PAGE (one physical piece per
          sheet). "thermal" sizes the page itself to 4x6; "letter" centres a 4x6
          label on an office page so a normal inkjet prints one per sheet. */}
      <style jsx global>{`
        @media print {
          @page {
            size: ${labelSize === "thermal" ? "4in 6in" : "auto"};
            margin: ${labelSize === "thermal" ? "0" : "0.25in"};
          }
          body * {
            visibility: hidden;
          }
          .qrPrintWrapper,
          .qrPrintWrapper * {
            visibility: visible;
          }
          .qrPrintWrapper {
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
          }
          /* Each label self-identifies with its invoice number, so the on-screen
             group heading is redundant on paper. */
          .qrInvoiceGroupTitle {
            display: none;
          }
          .qrInvoiceGroup,
          .qrPrintGrid {
            display: block;
          }
          /* One label per page. break-before (not after) avoids a trailing blank
             page; the very first label stays on page 1. */
          .qrPrintCard {
            box-sizing: border-box;
            width: 4in;
            height: 6in;
            margin: 0 auto;
            padding: 0.2in;
            border: ${labelSize === "thermal" ? "none" : "1px solid #cbd5e1"};
            border-radius: 0;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 0.08in;
            break-before: page;
            page-break-before: always;
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .qrInvoiceGroup:first-child .qrPrintCard:first-child {
            break-before: auto;
            page-break-before: avoid;
          }
          .qrPrintCard canvas {
            width: 2.5in !important;
            height: 2.5in !important;
          }
          .qrCardInv {
            font-size: 22pt;
            font-weight: 700;
            letter-spacing: 0.5px;
          }
          .qrCardPiece {
            font-size: 15pt;
            font-weight: 600;
          }
          .qrCardLabel {
            font-size: 14pt;
            font-weight: 600;
          }
          .qrCardBrand {
            font-size: 9pt;
          }
        }
        .qrModalOverlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.5);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
        }
        .qrModalPanel {
          background: #fff;
          border-radius: 12px;
          padding: 1.5rem;
          max-width: 720px;
          width: 90%;
          max-height: 85vh;
          overflow-y: auto;
        }
        .qrModalHeader {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 1rem;
        }
        .qrModalHeaderActions {
          display: flex;
          gap: 0.5rem;
          align-items: center;
        }
        .qrSizeToggle {
          display: inline-flex;
          border: 1px solid #d1d5db;
          border-radius: 8px;
          overflow: hidden;
        }
        .qrSizeToggle button {
          padding: 0.5rem 0.75rem;
          background: #fff;
          border: none;
          font-size: 0.8125rem;
          color: #374151;
          cursor: pointer;
        }
        .qrSizeToggle button + button {
          border-left: 1px solid #d1d5db;
        }
        .qrSizeToggle .qrSizeActive {
          background: #eff6ff;
          color: #1d4ed8;
          font-weight: 600;
        }
        .qrPrintHint {
          font-size: 0.8125rem;
          color: #6b7280;
          margin: 0 0 1rem;
        }
        .qrPrintBtn {
          display: flex;
          align-items: center;
          gap: 0.375rem;
          padding: 0.5rem 0.875rem;
          background: #2563eb;
          color: #fff;
          border: none;
          border-radius: 8px;
          font-size: 0.875rem;
          cursor: pointer;
        }
        .qrCloseBtn {
          background: none;
          border: none;
          cursor: pointer;
          color: #6b7280;
        }
        .qrPrintWrapper {
          display: flex;
          flex-direction: column;
          gap: 1.5rem;
        }
        .qrInvoiceGroupTitle {
          font-size: 0.9375rem;
          font-weight: 600;
          color: #111827;
          margin: 0 0 0.5rem;
          padding-bottom: 0.375rem;
          border-bottom: 1px solid #e5e7eb;
        }
        .qrPrintGrid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
          gap: 1rem;
        }
        .qrPrintCard {
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          padding: 0.75rem;
          text-align: center;
          display: flex;
          flex-direction: column;
          align-items: center;
        }
        /* Preview the 256px QR at a compact size on screen; print CSS enlarges it.
           !important overrides qrcode.react's inline width/height. */
        .qrPrintCard canvas {
          width: 128px !important;
          height: 128px !important;
        }
        .qrCardInv {
          font-weight: 700;
          font-size: 0.875rem;
          color: #111827;
          margin: 0 0 0.125rem;
        }
        .qrCardPiece {
          font-size: 0.75rem;
          color: #6b7280;
          margin: 0 0 0.5rem;
        }
        .qrCardLabel {
          font-weight: 600;
          font-size: 0.8125rem;
          margin: 0.5rem 0 0.125rem;
        }
        .qrCardBrand {
          font-size: 0.6875rem;
          font-style: italic;
          color: #9ca3af;
          margin: 0.375rem 0 0;
          padding-top: 0.375rem;
          border-top: 1px dashed #e5e7eb;
        }
        .qrEmptyState {
          font-size: 0.875rem;
          color: #6b7280;
        }
      `}</style>
    </div>
  );
}
