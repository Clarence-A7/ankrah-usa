"use client";

import React from "react";

// Step one of dispatch: the admin picks WHO collects — an employed pickup driver
// or an ad-hoc contracted carrier — then the matching modal opens. Replaces the
// old side-by-side "Dispatch" + "Carrier" buttons with a single entry point.
interface Props {
  isOpen: boolean;
  count: number;
  onClose: () => void;
  onEmployee: () => void;
  onCarrier: () => void;
}

const BRAND = "#2e63af";

export function DispatchChooserModal({ isOpen, count, onClose, onEmployee, onCarrier }: Props) {
  if (!isOpen) return null;

  const noun = count === 1 ? "pickup" : "pickups";

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(0,0,0,0.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
        padding: "1rem",
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 440,
          background: "white",
          borderRadius: 14,
          boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
          padding: "1.25rem",
        }}
      >
        <h2 style={{ fontSize: "1.15rem", color: BRAND, margin: "0 0 0.25rem" }}>
          Dispatch {count} {noun}
        </h2>
        <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1rem" }}>
          Who will collect {count === 1 ? "this pickup" : "these pickups"}?
        </p>

        <button type="button" onClick={onEmployee} style={choiceStyle}>
          <div style={{ fontWeight: 700, color: "#0f172a" }}>Employed driver</div>
          <div style={{ fontSize: "0.85rem", color: "#64748b" }}>
            Assign one of your own pickup drivers.
          </div>
        </button>

        <button type="button" onClick={onCarrier} style={{ ...choiceStyle, marginBottom: "0.25rem" }}>
          <div style={{ fontWeight: 700, color: "#0f172a" }}>Contracted carrier</div>
          <div style={{ fontSize: "0.85rem", color: "#64748b" }}>
            Send a secure one-time link to an ad-hoc carrier (driver + truck details, agreement, ID checks).
          </div>
        </button>

        <button
          type="button"
          onClick={onClose}
          style={{
            width: "100%",
            marginTop: "0.75rem",
            background: "none",
            border: "none",
            color: "#64748b",
            fontWeight: 600,
            cursor: "pointer",
            padding: "0.5rem",
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

const choiceStyle: React.CSSProperties = {
  display: "block",
  width: "100%",
  textAlign: "left",
  background: "#f8fafc",
  border: "1px solid #e2e8f0",
  borderRadius: 10,
  padding: "0.9rem 1rem",
  marginBottom: "0.6rem",
  cursor: "pointer",
};
