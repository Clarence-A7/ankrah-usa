"use client";

import React, { useState } from "react";
import { Truck, Loader2 } from "lucide-react";
import { saveCarrierSettings, type CarrierSettings } from "@/app/actions/settings";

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

export default function CarrierManager({ initialCarrier }: { initialCarrier: CarrierSettings }) {
  const [reverifyMinutes, setReverifyMinutes] = useState(initialCarrier.reverifyMinutes);
  const [agreementText, setAgreementText] = useState(initialCarrier.agreementText);
  const [agreementVersion, setAgreementVersion] = useState(initialCarrier.agreementVersion);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);

  const dirty =
    reverifyMinutes !== initialCarrier.reverifyMinutes ||
    agreementText !== initialCarrier.agreementText ||
    agreementVersion !== initialCarrier.agreementVersion;

  const save = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await saveCarrierSettings({
        reverifyMinutes: reverifyMinutes.trim(),
        agreementText: agreementText.trim(),
        agreementVersion: agreementVersion.trim(),
      });
      setBanner(
        res.success
          ? { kind: "ok", text: "Carrier settings saved. New dispatches use these values." }
          : { kind: "err", text: res.error ?? "Could not save the carrier settings." },
      );
    } catch {
      setBanner({ kind: "err", text: "Could not save the carrier settings." });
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
        <Truck size={22} /> Settings · Contracted Carriers
      </h1>
      <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1.25rem", maxWidth: 640 }}>
        Controls for the ad-hoc carrier pickup link: how often a driver must re-take a selfie during
        a run, and the agreement each driver accepts before any addresses are shown. Changing the
        version is recommended whenever you change the text, so you can tell which drivers accepted
        which version.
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
          padding: "1.25rem",
          display: "flex",
          flexDirection: "column",
          gap: "0.9rem",
          background: "#fff",
        }}
      >
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem", flex: "1 1 180px" }}>
            <span style={labelText}>Selfie re-verify interval (minutes)</span>
            <input
              type="text"
              inputMode="numeric"
              value={reverifyMinutes}
              onChange={(e) => setReverifyMinutes(e.target.value)}
              placeholder="120"
              style={inputStyle}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem", flex: "1 1 180px" }}>
            <span style={labelText}>Agreement version</span>
            <input
              type="text"
              value={agreementVersion}
              onChange={(e) => setAgreementVersion(e.target.value)}
              placeholder="2026-12-v1"
              style={inputStyle}
            />
          </label>
        </div>

        <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
          <span style={labelText}>Carrier agreement text</span>
          <textarea
            value={agreementText}
            onChange={(e) => setAgreementText(e.target.value)}
            rows={14}
            style={{ ...inputStyle, fontFamily: "inherit", lineHeight: 1.5, resize: "vertical" }}
          />
        </label>

        <p style={{ margin: 0, color: "#94a3b8", fontSize: "0.8rem", lineHeight: 1.5 }}>
          The driver sees this text plus the agreed payout on the link, and must accept before
          addresses are revealed. The accepted text and version are snapshotted against that driver
          for the record. A short interval (e.g. <code>1</code>) is useful for testing the re-verify
          prompt.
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
            {busy ? "Saving…" : "Save carrier settings"}
          </button>
        </div>
      </div>
    </div>
  );
}
