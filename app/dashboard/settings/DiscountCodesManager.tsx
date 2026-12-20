"use client";

import React, { useState } from "react";
import { Ticket, Loader2, Pencil, Trash2 } from "lucide-react";
import {
  listDiscountCodes,
  createDiscountCode,
  updateDiscountCode,
  toggleDiscountCode,
  deleteDiscountCode,
  type DiscountCodeView,
  type DiscountCodeInput,
} from "@/app/actions/discount-codes";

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
const fieldCol: React.CSSProperties = { display: "flex", flexDirection: "column", gap: "0.3rem" };
const th: React.CSSProperties = {
  textAlign: "left",
  padding: "8px 10px",
  fontSize: "0.72rem",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
  color: "#64748b",
  borderBottom: "1px solid #e2e8f0",
};
const td: React.CSSProperties = { padding: "9px 10px", fontSize: "0.88rem", color: "#334155", borderBottom: "1px solid #f1f5f9" };

const BLANK: DiscountCodeInput = {
  code: "",
  type: "percent",
  value: "",
  label: "Discount",
  active: true,
  minSubtotal: "",
  startDate: "",
  endDate: "",
  onePerCustomer: true,
};

function prettyValue(c: DiscountCodeView): string {
  return c.type === "flat" ? `$${Number(c.value).toFixed(2)}` : `${Number(c.value)}%`;
}
function prettyWindow(c: DiscountCodeView): string {
  if (!c.startDate && !c.endDate) return "—";
  return `${c.startDate || "…"} → ${c.endDate || "…"}`;
}

export default function DiscountCodesManager({ initialCodes }: { initialCodes: DiscountCodeView[] }) {
  const [codes, setCodes] = useState<DiscountCodeView[]>(initialCodes);
  const [form, setForm] = useState<DiscountCodeInput>(BLANK);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);

  function set<K extends keyof DiscountCodeInput>(k: K, v: DiscountCodeInput[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }
  function resetForm() {
    setForm(BLANK);
    setEditingId(null);
  }

  async function refresh() {
    try {
      setCodes(await listDiscountCodes());
    } catch {
      /* leave the list as-is on a refresh error */
    }
  }

  function onEdit(c: DiscountCodeView) {
    setEditingId(c.id);
    setForm({
      code: c.code,
      type: c.type,
      value: c.value,
      label: c.label,
      active: c.active,
      minSubtotal: c.minSubtotal,
      startDate: c.startDate,
      endDate: c.endDate,
      onePerCustomer: c.onePerCustomer,
    });
    setBanner(null);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function onSubmit() {
    setBusy(true);
    setBanner(null);
    try {
      const res = editingId ? await updateDiscountCode(editingId, form) : await createDiscountCode(form);
      if (res.success) {
        setBanner({ kind: "ok", text: editingId ? "Code updated." : `Code ${form.code.toUpperCase()} created.` });
        resetForm();
        await refresh();
      } else {
        setBanner({ kind: "err", text: res.error ?? "Could not save the code." });
      }
    } catch {
      setBanner({ kind: "err", text: "Could not save the code." });
    } finally {
      setBusy(false);
    }
  }

  async function onToggle(c: DiscountCodeView) {
    const res = await toggleDiscountCode(c.id, !c.active);
    if (res.success) await refresh();
    else setBanner({ kind: "err", text: res.error ?? "Could not update the code." });
  }

  async function onDelete(c: DiscountCodeView) {
    if (typeof window !== "undefined" && !window.confirm(`Delete code ${c.code}? This can't be undone.`)) return;
    const res = await deleteDiscountCode(c.id);
    if (res.success) {
      if (editingId === c.id) resetForm();
      await refresh();
    } else {
      setBanner({ kind: "err", text: res.error ?? "Could not delete the code." });
    }
  }

  return (
    <div style={{ padding: "2rem", maxWidth: 940, borderBottom: "1px solid #e2e8f0" }}>
      <h1 style={{ fontSize: "1.5rem", color: "#2e63af", margin: "0 0 0.25rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <Ticket size={22} /> Settings · Discount Codes
      </h1>
      <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1.25rem", maxWidth: 680 }}>
        Codes customers type at pickup checkout. A valid code replaces the automatic discount for that
        order. Optionally set a date window, a minimum order, and whether each customer can use it only once.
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

      {/* Create / edit form */}
      <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, boxShadow: "var(--shadow-sm)", padding: "1.25rem", display: "flex", flexDirection: "column", gap: "0.9rem", background: "#fff" }}>
        <strong style={{ fontSize: "0.95rem", color: "#0f172a" }}>{editingId ? "Edit code" : "Create a new code"}</strong>

        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <label style={{ ...fieldCol, flex: "1 1 180px" }}>
            <span style={labelText}>Code</span>
            <input type="text" value={form.code} onChange={(e) => set("code", e.target.value.toUpperCase())} placeholder="SAVE10" style={{ ...inputStyle, textTransform: "uppercase", letterSpacing: "0.05em" }} />
          </label>
          <label style={{ ...fieldCol, flex: "1 1 150px" }}>
            <span style={labelText}>Type</span>
            <select value={form.type} onChange={(e) => set("type", e.target.value as DiscountCodeInput["type"])} style={inputStyle}>
              <option value="percent">Percentage (%)</option>
              <option value="flat">Flat amount ($)</option>
            </select>
          </label>
          <label style={{ ...fieldCol, flex: "1 1 130px" }}>
            <span style={labelText}>{form.type === "flat" ? "Amount ($)" : "Percent (%)"}</span>
            <input type="text" inputMode="decimal" value={form.value} onChange={(e) => set("value", e.target.value)} placeholder={form.type === "flat" ? "25" : "10"} style={inputStyle} />
          </label>
          <label style={{ ...fieldCol, flex: "1 1 200px" }}>
            <span style={labelText}>Label on the invoice</span>
            <input type="text" value={form.label} onChange={(e) => set("label", e.target.value)} placeholder="Holiday Promo" style={inputStyle} />
          </label>
        </div>

        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <label style={{ ...fieldCol, flex: "1 1 150px" }}>
            <span style={labelText}>Minimum order ($)</span>
            <input type="text" inputMode="decimal" value={form.minSubtotal} onChange={(e) => set("minSubtotal", e.target.value)} placeholder="0" style={inputStyle} />
          </label>
          <label style={{ ...fieldCol, flex: "1 1 150px" }}>
            <span style={labelText}>Start date</span>
            <input type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} style={inputStyle} />
          </label>
          <label style={{ ...fieldCol, flex: "1 1 150px" }}>
            <span style={labelText}>End date</span>
            <input type="date" value={form.endDate} onChange={(e) => set("endDate", e.target.value)} style={inputStyle} />
          </label>
        </div>

        <div style={{ display: "flex", gap: "1.5rem", flexWrap: "wrap" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
            <input type="checkbox" checked={form.onePerCustomer} onChange={(e) => set("onePerCustomer", e.target.checked)} style={{ width: 17, height: 17 }} />
            <span style={labelText}>One use per customer</span>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
            <input type="checkbox" checked={form.active} onChange={(e) => set("active", e.target.checked)} style={{ width: 17, height: 17 }} />
            <span style={labelText}>Active</span>
          </label>
        </div>

        <div style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
          <button
            type="button"
            onClick={onSubmit}
            disabled={busy}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", padding: "0.6rem 1.1rem", borderRadius: 8, border: "none", fontSize: "0.92rem", fontWeight: 600, color: "#fff", background: busy ? "#94a3b8" : "#2e63af", cursor: busy ? "not-allowed" : "pointer" }}
          >
            {busy && <Loader2 size={16} className="spin" />}
            {busy ? "Saving…" : editingId ? "Update code" : "Create code"}
          </button>
          {editingId && (
            <button type="button" onClick={resetForm} disabled={busy} style={{ padding: "0.6rem 1rem", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#475569", fontSize: "0.9rem", fontWeight: 600, cursor: "pointer" }}>
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* Existing codes */}
      <div style={{ marginTop: "1.5rem" }}>
        <strong style={{ fontSize: "0.95rem", color: "#0f172a" }}>Existing codes</strong>
        {codes.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: "0.9rem", marginTop: "0.6rem" }}>No codes yet. Create one above.</p>
        ) : (
          <div style={{ overflowX: "auto", marginTop: "0.6rem", border: "1px solid #e2e8f0", borderRadius: 12, background: "#fff" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={th}>Code</th>
                  <th style={th}>Discount</th>
                  <th style={th}>Window</th>
                  <th style={th}>Min</th>
                  <th style={th}>1/cust</th>
                  <th style={th}>Used</th>
                  <th style={th}>Status</th>
                  <th style={th} />
                </tr>
              </thead>
              <tbody>
                {codes.map((c) => (
                  <tr key={c.id}>
                    <td style={{ ...td, fontFamily: "monospace", fontWeight: 700, color: "#0f172a" }}>{c.code}</td>
                    <td style={td}>{prettyValue(c)}{c.label && c.label !== "Discount" ? ` · ${c.label}` : ""}</td>
                    <td style={td}>{prettyWindow(c)}</td>
                    <td style={td}>{c.minSubtotal ? `$${Number(c.minSubtotal).toFixed(2)}` : "—"}</td>
                    <td style={td}>{c.onePerCustomer ? "Yes" : "No"}</td>
                    <td style={td}>{c.redeemedCount}</td>
                    <td style={td}>
                      <button
                        type="button"
                        onClick={() => onToggle(c)}
                        style={{ border: "none", cursor: "pointer", borderRadius: 999, padding: "2px 10px", fontSize: "0.75rem", fontWeight: 600, background: c.active ? "#dcfce7" : "#f1f5f9", color: c.active ? "#166534" : "#64748b" }}
                      >
                        {c.active ? "Active" : "Inactive"}
                      </button>
                    </td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      <button type="button" onClick={() => onEdit(c)} title="Edit" style={{ border: "none", background: "transparent", cursor: "pointer", color: "#2e63af", padding: "4px" }}>
                        <Pencil size={16} />
                      </button>
                      <button type="button" onClick={() => onDelete(c)} title="Delete" style={{ border: "none", background: "transparent", cursor: "pointer", color: "#b91c1c", padding: "4px" }}>
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
