"use client";

import React, { useEffect, useState } from "react";
import { getDriverCard, type DriverCard, type DriverTarget } from "../actions/driver-details";

const BRAND = "#2e63af";

const ROLE_LABELS: Record<string, string> = {
  o_driver: "Pickup driver",
  d_driver: "Delivery driver",
  origin_admin: "Origin admin",
  destination_admin: "Destination admin",
  super_admin: "Super admin",
};

function roleLabel(role?: string | null): string {
  if (!role) return "—";
  return ROLE_LABELS[role] ?? role.replace(/_/g, " ");
}

function Row({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", padding: "0.4rem 0", borderBottom: "1px solid #f1f5f9" }}>
      <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.03em" }}>{label}</span>
      <span style={{ fontSize: "0.9rem", color: "#0f172a", textAlign: "right", wordBreak: "break-word" }}>{value}</span>
    </div>
  );
}

// Read-only driver details, opened from a clickable driver name in the invoice
// modal. `target` null = closed.
export function DriverDetailsModal({
  target,
  onClose,
}: {
  target: DriverTarget | null;
  onClose: () => void;
}) {
  const [card, setCard] = useState<DriverCard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    let active = true;
    setLoading(true);
    setError(null);
    setCard(null);
    getDriverCard(target)
      .then((c) => {
        if (!active) return;
        if (!c) setError("Driver details not found.");
        else setCard(c);
      })
      .catch(() => {
        if (active) setError("Couldn't load driver details.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [target]);

  if (!target) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(0,0,0,0.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 2000,
        padding: "1rem",
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 400,
          background: "white",
          borderRadius: 14,
          boxShadow: "0 10px 30px rgba(0,0,0,0.2)",
          padding: "1.25rem",
          maxHeight: "90vh",
          overflowY: "auto",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
          <h3 style={{ margin: 0, fontSize: "1.05rem", color: BRAND }}>Driver details</h3>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{ background: "none", border: "none", fontSize: "1.4rem", lineHeight: 1, color: "#94a3b8", cursor: "pointer" }}
          >
            &times;
          </button>
        </div>

        {loading && <p style={{ color: "#64748b", fontSize: "0.9rem" }}>Loading…</p>}
        {!loading && error && <p style={{ color: "#b91c1c", fontSize: "0.9rem" }}>{error}</p>}

        {!loading && card && (
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.8rem", marginBottom: "0.9rem" }}>
              {card.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={card.photoUrl}
                  alt={card.name}
                  style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 10, border: "1px solid #e2e8f0" }}
                />
              ) : (
                <div style={{ width: 64, height: 64, borderRadius: 10, background: "#eff6ff", color: BRAND, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: "1.3rem" }}>
                  {card.name?.trim()?.charAt(0)?.toUpperCase() || "?"}
                </div>
              )}
              <div>
                <div style={{ fontWeight: 700, fontSize: "1.05rem", color: "#0f172a" }}>{card.name}</div>
                <div style={{ fontSize: "0.82rem", color: "#64748b" }}>
                  {card.kind === "carrier" ? "Contracted carrier" : roleLabel(card.role)}
                </div>
              </div>
            </div>

            {card.kind === "employee" ? (
              <>
                <Row label="Role" value={roleLabel(card.role)} />
                <Row label="Staff ID" value={card.staffId} />
                <Row label="Phone" value={card.phone} />
                <Row label="Email" value={card.email} />
                <Row label="Address" value={card.address} />
              </>
            ) : (
              <>
                <Row label="Carrier" value={card.company || "—"} />
                <Row label="Phone" value={card.phone} />
                <Row label="Email" value={card.email} />
                <Row label="Vehicle" value={card.truck} />
                <Row label="Plate" value={card.plate} />
                <Row label="MC/DOT #" value={card.mcDot} />
                <Row label="Status" value={card.status} />
                <Row label="Agreement" value={card.agreementStatus} />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
