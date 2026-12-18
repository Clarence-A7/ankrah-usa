"use client";

import React, { useEffect, useMemo, useState } from "react";
import { QRCodeCanvas } from "qrcode.react"; // named export in qrcode.react v3+ — generates QR client-side, no data leaves the browser
import { X, Printer, RefreshCw } from "lucide-react";
import {
  getInvoiceLabelSets,
  regenerateInvoiceLabels,
  type InvoiceLabelSetResult,
} from "../actions/invoice-labels";

interface PrintInvoiceQRModalProps {
  // Only the invoice number is needed — the frozen label set is loaded from the
  // server (and frozen there on first access), so the modal never regenerates
  // QR codes from live item data. A reprint is always the original set.
  invoices: { invoiceNumber: string }[];
  onClose: () => void;
}

function formatWhen(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function PrintInvoiceQRModal({
  invoices,
  onClose,
}: PrintInvoiceQRModalProps) {
  const invoiceNumbers = useMemo(
    () =>
      Array.from(
        new Set(invoices.map((i) => i.invoiceNumber).filter(Boolean)),
      ),
    [invoices],
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sets, setSets] = useState<InvoiceLabelSetResult[]>([]);
  const [canRegenerate, setCanRegenerate] = useState(false);
  const [regenerating, setRegenerating] = useState<string | null>(null);
  const [confirmRegen, setConfirmRegen] = useState<string | null>(null);
  const [regenError, setRegenError] = useState<string | null>(null);

  // Each QR prints on its OWN sheet (one label per physical piece). The toggle
  // picks the paper: "letter" centres a 4x6 label on an office page (works on a
  // normal inkjet now), "thermal" sets the page itself to 4x6 for a dedicated
  // label/Zebra printer later. Default letter — the common office printer.
  const [labelSize, setLabelSize] = useState<"letter" | "thermal">("letter");

  // Load the frozen label sets (freezing each on first access). The server is
  // the source of truth so a reprint is byte-identical to the originals. The
  // modal mounts fresh each time it's opened, so initial state (loading = true)
  // covers the first render — no synchronous setState needed here.
  useEffect(() => {
    let active = true;
    getInvoiceLabelSets(invoiceNumbers)
      .then((res) => {
        if (!active) return;
        if (!res.success) {
          setError(res.error || "Could not load labels.");
          setSets([]);
        } else {
          setSets(res.sets);
          setCanRegenerate(res.canRegenerate);
        }
      })
      .catch(() => {
        if (active) setError("Could not load labels.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [invoiceNumbers]);

  // Total QR codes to be printed (one per piece).
  const totalItemCount = sets.reduce((sum, s) => sum + s.entries.length, 0);

  const isBulk = invoiceNumbers.length > 1;
  const headerTitle = isBulk
    ? `QR Codes — ${invoiceNumbers.length} Invoices`
    : `QR Codes — Invoice ${invoiceNumbers[0] ?? ""}`;

  const handlePrint = () => window.print();

  // Super-admin escape hatch: discard the saved set and rebuild from current
  // items. Two-step inline confirm (not a native dialog) because it breaks the
  // match with any labels already applied to boxes.
  const doRegenerate = async (invoiceNumber: string) => {
    if (regenerating) return;
    setRegenerating(invoiceNumber);
    setRegenError(null);
    try {
      const res = await regenerateInvoiceLabels(invoiceNumber);
      const next = res.sets[0];
      if (res.success && next) {
        setSets((prev) =>
          prev.map((s) => (s.invoiceNumber === invoiceNumber ? next : s)),
        );
        setConfirmRegen(null);
      } else {
        setRegenError(res.error || "Could not regenerate labels.");
      }
    } catch {
      setRegenError("Could not regenerate labels.");
    } finally {
      setRegenerating(null);
    }
  };

  const nothingToPrint = !loading && !error && totalItemCount === 0;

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
            <button
              type="button"
              onClick={handlePrint}
              className="qrPrintBtn"
              disabled={loading || totalItemCount === 0}
            >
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

        {loading ? (
          <p className="qrEmptyState">Loading labels…</p>
        ) : error ? (
          <p className="qrEmptyState">{error}</p>
        ) : nothingToPrint ? (
          <p className="qrEmptyState">No manifest items to print.</p>
        ) : (
          <>
            <p className="qrPrintHint">
              {totalItemCount} label{totalItemCount === 1 ? "" : "s"} — each
              prints on its own{" "}
              {labelSize === "thermal" ? "4×6 label" : "sheet (one per page)"}.
              Reprints use the saved set, so a replacement sticker matches the
              original.
            </p>
            <div className="qrPrintWrapper">
              {sets.map((group) => (
                <div key={group.invoiceNumber} className="qrInvoiceGroup">
                  {(isBulk || group.generatedAt || canRegenerate) && (
                    <div className="qrInvoiceGroupHead qrNoPrint">
                      {isBulk && (
                        <h3 className="qrInvoiceGroupTitle">
                          Invoice {group.invoiceNumber}
                        </h3>
                      )}
                      <div className="qrGroupMeta">
                        {group.generatedAt && (
                          <span className="qrSavedNote">
                            {group.regeneratedAt
                              ? `Regenerated ${formatWhen(group.regeneratedAt)}`
                              : `Saved ${formatWhen(group.generatedAt)}`}
                          </span>
                        )}
                        {canRegenerate &&
                          !isBulk &&
                          group.entries.length > 0 &&
                          (confirmRegen === group.invoiceNumber ? (
                            <span className="qrRegenConfirm">
                              <span className="qrRegenWarn">
                                Replace saved set with current items? Stickers
                                already applied won&apos;t match.
                              </span>
                              <button
                                type="button"
                                className="qrRegenYes"
                                onClick={() =>
                                  doRegenerate(group.invoiceNumber)
                                }
                                disabled={!!regenerating}
                              >
                                {regenerating === group.invoiceNumber
                                  ? "Replacing…"
                                  : "Yes, replace"}
                              </button>
                              <button
                                type="button"
                                className="qrRegenNo"
                                onClick={() => {
                                  setConfirmRegen(null);
                                  setRegenError(null);
                                }}
                                disabled={!!regenerating}
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="qrRegenBtn"
                              onClick={() => {
                                setRegenError(null);
                                setConfirmRegen(group.invoiceNumber);
                              }}
                            >
                              <RefreshCw size={13} />
                              Regenerate
                            </button>
                          ))}
                        {regenError && confirmRegen === group.invoiceNumber && (
                          <span className="qrRegenErr">{regenError}</span>
                        )}
                      </div>
                    </div>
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
                          <p className="qrCardLabel">{entry.itemType}</p>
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
          /* On-screen chrome that must never land on a label. */
          .qrNoPrint {
            display: none !important;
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
          /* Above the dashboard modal overlay (z-index 2000) so "Reprint Labels"
             opened from the invoice details modal sits on top, not behind it. */
          z-index: 3000;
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
        .qrPrintBtn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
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
        .qrInvoiceGroupHead {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          flex-wrap: wrap;
          margin-bottom: 0.5rem;
        }
        .qrGroupMeta {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          margin-left: auto;
        }
        .qrSavedNote {
          font-size: 0.75rem;
          color: #6b7280;
        }
        .qrRegenBtn {
          display: inline-flex;
          align-items: center;
          gap: 0.25rem;
          font-size: 0.75rem;
          color: #b45309;
          background: #fffbeb;
          border: 1px solid #fcd34d;
          border-radius: 6px;
          padding: 0.25rem 0.5rem;
          cursor: pointer;
        }
        .qrRegenBtn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
        .qrRegenConfirm {
          display: inline-flex;
          align-items: center;
          gap: 0.375rem;
          flex-wrap: wrap;
          justify-content: flex-end;
        }
        .qrRegenWarn {
          font-size: 0.7rem;
          color: #b45309;
          max-width: 260px;
        }
        .qrRegenYes {
          font-size: 0.72rem;
          font-weight: 600;
          color: #fff;
          background: #b45309;
          border: none;
          border-radius: 6px;
          padding: 0.25rem 0.5rem;
          cursor: pointer;
        }
        .qrRegenYes:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
        .qrRegenNo {
          font-size: 0.72rem;
          color: #374151;
          background: #fff;
          border: 1px solid #d1d5db;
          border-radius: 6px;
          padding: 0.25rem 0.5rem;
          cursor: pointer;
        }
        .qrRegenErr {
          font-size: 0.7rem;
          color: #b91c1c;
          width: 100%;
          text-align: right;
        }
        .qrInvoiceGroupTitle {
          font-size: 0.9375rem;
          font-weight: 600;
          color: #111827;
          margin: 0;
          padding-bottom: 0.375rem;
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
