"use client";

import React, { useState } from "react";
import { Warehouse, Loader2, Plus, Trash2 } from "lucide-react";
import {
  saveDropoffFacilities,
  getDropoffFacilitiesForAdmin,
} from "@/app/actions/settings";
import type { DropoffFacility } from "@/app/lib/carrier";

type Banner = { kind: "ok" | "err"; text: string };
type Row = { key: number; id: string; name: string; address: string; active: boolean };

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "0.55rem 0.7rem",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  fontSize: "0.92rem",
  boxSizing: "border-box",
};
const labelText: React.CSSProperties = { fontSize: "0.8rem", fontWeight: 600, color: "#475569" };

let keySeq = 1;
function toRows(list: DropoffFacility[]): Row[] {
  return list.map((f) => ({ key: keySeq++, id: f.id, name: f.name, address: f.address, active: f.active }));
}

export default function DropoffFacilitiesManager({
  initialFacilities,
}: {
  initialFacilities: DropoffFacility[];
}) {
  const [rows, setRows] = useState<Row[]>(() => toRows(initialFacilities));
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);

  const update = (key: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const addRow = () =>
    setRows((rs) => [...rs, { key: keySeq++, id: "", name: "", address: "", active: true }]);

  const removeRow = (key: number) => setRows((rs) => rs.filter((r) => r.key !== key));

  const save = async () => {
    // Drop fully-empty rows; flag half-filled ones before hitting the server.
    const kept = rows.filter((r) => r.name.trim() || r.address.trim());
    const incomplete = kept.find((r) => !r.name.trim() || !r.address.trim());
    if (incomplete) {
      setBanner({ kind: "err", text: "Each facility needs both a name and an address." });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      const res = await saveDropoffFacilities(
        kept.map((r) => ({
          id: r.id || undefined,
          name: r.name.trim(),
          address: r.address.trim(),
          active: r.active,
        })),
      );
      if (!res.success) {
        setBanner({ kind: "err", text: res.error ?? "Could not save the facilities." });
        return;
      }
      // Reload so server-assigned ids are in hand for further edits.
      const fresh = await getDropoffFacilitiesForAdmin();
      setRows(toRows(fresh));
      setBanner({ kind: "ok", text: "Drop-off facilities saved. New dispatches use these." });
    } catch {
      setBanner({ kind: "err", text: "Could not save the facilities." });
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
        <Warehouse size={22} /> Settings · Drop-off Facilities
      </h1>
      <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1.25rem", maxWidth: 640 }}>
        The facilities a contracted carrier can be told to deliver a run to. The dispatcher picks one
        per run; the driver sees its name and address and a Navigate button, then captures proof of
        delivery. Inactive facilities stay on past runs but can&apos;t be chosen for new ones.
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
        {rows.length === 0 && (
          <p style={{ margin: 0, color: "#94a3b8", fontSize: "0.9rem" }}>
            No facilities yet. Add one below.
          </p>
        )}

        {rows.map((r) => (
          <div
            key={r.key}
            style={{
              display: "flex",
              gap: "0.75rem",
              alignItems: "flex-end",
              flexWrap: "wrap",
              borderBottom: "1px solid #f1f5f9",
              paddingBottom: "0.8rem",
            }}
          >
            <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem", flex: "1 1 180px" }}>
              <span style={labelText}>Name</span>
              <input
                type="text"
                value={r.name}
                onChange={(e) => update(r.key, { name: e.target.value })}
                placeholder="e.g. Tema Warehouse"
                style={inputStyle}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem", flex: "2 1 260px" }}>
              <span style={labelText}>Address</span>
              <input
                type="text"
                value={r.address}
                onChange={(e) => update(r.key, { address: e.target.value })}
                placeholder="Street, city"
                style={inputStyle}
              />
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.85rem", color: "#475569", paddingBottom: "0.55rem" }}>
              <input
                type="checkbox"
                checked={r.active}
                onChange={(e) => update(r.key, { active: e.target.checked })}
              />
              Active
            </label>
            <button
              type="button"
              onClick={() => removeRow(r.key)}
              aria-label="Remove facility"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "0.55rem",
                borderRadius: 8,
                border: "1px solid #fecaca",
                background: "#fff",
                color: "#b91c1c",
                cursor: "pointer",
                marginBottom: "0.1rem",
              }}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}

        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={addRow}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.5rem 0.9rem",
              borderRadius: 8,
              border: "1px solid #cbd5e1",
              background: "#fff",
              color: "#334155",
              fontSize: "0.9rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <Plus size={16} /> Add facility
          </button>
          <button
            type="button"
            onClick={save}
            disabled={busy}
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
              background: busy ? "#94a3b8" : "#2e63af",
              cursor: busy ? "not-allowed" : "pointer",
            }}
          >
            {busy && <Loader2 size={16} className="spin" />}
            {busy ? "Saving…" : "Save facilities"}
          </button>
        </div>
      </div>
    </div>
  );
}
