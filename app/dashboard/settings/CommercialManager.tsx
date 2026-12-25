"use client";

import React, { useState } from "react";
import { Package, Loader2 } from "lucide-react";
import { saveCommercialSettings, type CommercialSettings } from "@/app/actions/settings";

type Banner = { kind: "ok" | "err"; text: string };

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "0.55rem 0.7rem",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  fontSize: "0.92rem",
  boxSizing: "border-box",
};
const labelText: React.CSSProperties = { fontSize: "0.8rem", fontWeight: 600, color: "#475569" };

export default function CommercialManager({
  initialCommercial,
}: {
  initialCommercial: CommercialSettings;
}) {
  const [rate, setRate] = useState(initialCommercial.rate);
  const [min, setMin] = useState(initialCommercial.min);
  const [label, setLabel] = useState(initialCommercial.label);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);

  const dirty =
    rate !== initialCommercial.rate ||
    min !== initialCommercial.min ||
    label !== initialCommercial.label;

  const save = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await saveCommercialSettings({
        rate: rate.trim(),
        min: min.trim(),
        label: label.trim(),
      });
      setBanner(
        res.success
          ? {
              kind: "ok",
              text: "Commercial settings saved. New commercial shipments are charged at this rate.",
            }
          : { kind: "err", text: res.error ?? "Could not save the commercial settings." },
      );
    } catch {
      setBanner({ kind: "err", text: "Could not save the commercial settings." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ padding: "2rem", maxWidth: 820, borderBottom: "1px solid #e2e8f0" }}>
      <h1
        style={{
          fontSize: "1.5rem",
          color: "#2e63af",
          margin: "0 0 0.25rem",
          display: "flex",
          alignItems: "center",
          gap: "0.5rem",
        }}
      >
        <Package size={22} /> Settings · Commercial Goods
      </h1>
      <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1.25rem", maxWidth: 640 }}>
        At checkout, customers mark a shipment as personal effects or commercial goods. All
        non-vehicle shipments are delivered duty-paid (the price covers destination duty, VAT,
        levies, and clearing). Commercial goods require a declared value and carry an extra
        ad-valorem charge computed as a percentage of that value, on top of the normal item-list
        freight, to cover their higher destination duty and clearance exposure, and ship under
        distinct commercial terms. Personal effects are unaffected.
      </p>

      {banner && (
        <div
          role="status"
          style={{
            margin: "0 0 1rem",
            padding: "10px 14px",
            borderRadius: 10,
            fontSize: "0.9rem",
            background: banner.kind === "ok" ? "#f0fdf4" : "#fef2f2",
            color: banner.kind === "ok" ? "#15803d" : "#b91c1c",
            border: `1px solid ${banner.kind === "ok" ? "#bbf7d0" : "#fecaca"}`,
          }}
        >
          {banner.text}
        </div>
      )}

      <div
        style={{
          border: "1px solid #e2e8f0",
          borderRadius: 12,
          boxShadow: "var(--shadow-sm)",
          padding: "1.25rem",
          display: "flex",
          flexDirection: "column",
          gap: "0.9rem",
          background: "#fff",
        }}
      >
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem", flex: "1 1 160px" }}>
            <span style={labelText}>Rate (% of declared value)</span>
            <input
              type="text"
              inputMode="decimal"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              placeholder="3"
              style={inputStyle}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem", flex: "1 1 160px" }}>
            <span style={labelText}>Minimum charge (USD)</span>
            <input
              type="text"
              inputMode="decimal"
              value={min}
              onChange={(e) => setMin(e.target.value)}
              placeholder="0"
              style={inputStyle}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem", flex: "1 1 260px" }}>
            <span style={labelText}>Label on the invoice</span>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Commercial duties & handling"
              style={inputStyle}
            />
          </label>
        </div>

        <p style={{ margin: 0, color: "#94a3b8", fontSize: "0.8rem", lineHeight: 1.5 }}>
          Enter the rate as a whole number or decimal — e.g. <code>3</code> for 3% of the declared
          value. A commercial shipment with a $2,000 declared value is charged{" "}
          <code>$60.00</code> at 3%. The minimum floors small shipments; leave it blank or{" "}
          <code>0</code> for no floor.
        </p>

        <div>
          <button
            type="button"
            onClick={save}
            disabled={busy || !dirty}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.5rem",
              padding: "0.6rem 1.1rem",
              borderRadius: 8,
              border: "none",
              fontSize: "0.92rem",
              fontWeight: 600,
              color: "#fff",
              background: busy || !dirty ? "#94a3b8" : "#2e63af",
              cursor: busy || !dirty ? "not-allowed" : "pointer",
            }}
          >
            {busy && <Loader2 size={16} className="spin" />}
            {busy ? "Saving…" : "Save commercial settings"}
          </button>
        </div>
      </div>
    </div>
  );
}
