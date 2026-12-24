"use client";

import React, { useState } from "react";
import { Mail, Loader2, Pencil, Trash2 } from "lucide-react";
import {
  listMailboxes,
  createMailbox,
  updateMailbox,
  toggleMailbox,
  deleteMailbox,
  type MailboxView,
  type MailboxInput,
} from "@/app/actions/mailboxes";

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

type FormState = {
  address: string;
  label: string;
  imapHost: string;
  imapPort: string;
  imapUser: string;
  password: string;
  enabled: boolean;
};

const BLANK: FormState = {
  address: "",
  label: "",
  imapHost: "",
  imapPort: "993",
  imapUser: "",
  password: "",
  enabled: true,
};

function toInput(f: FormState): MailboxInput {
  return {
    address: f.address,
    label: f.label,
    imapHost: f.imapHost,
    imapPort: Number(f.imapPort),
    imapUser: f.imapUser,
    password: f.password,
    enabled: f.enabled,
  };
}

function lastPolledLabel(m: MailboxView): string {
  if (m.lastError) return "Error";
  if (!m.lastPolledAt) return "Never";
  const d = new Date(m.lastPolledAt);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default function MailboxesManager({ initialMailboxes }: { initialMailboxes: MailboxView[] }) {
  const [boxes, setBoxes] = useState<MailboxView[]>(initialMailboxes);
  const [form, setForm] = useState<FormState>(BLANK);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);

  function set<K extends keyof FormState>(k: K, v: FormState[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }
  function resetForm() {
    setForm(BLANK);
    setEditingId(null);
  }

  async function refresh() {
    try {
      setBoxes(await listMailboxes());
    } catch {
      /* leave the list as-is on a refresh error */
    }
  }

  function onEdit(m: MailboxView) {
    setEditingId(m.id);
    setForm({
      address: m.address,
      label: m.label,
      imapHost: m.imapHost,
      imapPort: String(m.imapPort),
      imapUser: m.imapUser,
      password: "",
      enabled: m.enabled,
    });
    setBanner(null);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function onSubmit() {
    setBusy(true);
    setBanner(null);
    try {
      const res = editingId
        ? await updateMailbox(editingId, toInput(form))
        : await createMailbox(toInput(form));
      if (res.success) {
        setBanner({ kind: "ok", text: editingId ? "Mailbox updated." : `Added ${form.address}.` });
        resetForm();
        await refresh();
      } else {
        setBanner({ kind: "err", text: res.error ?? "Could not save the mailbox." });
      }
    } catch {
      setBanner({ kind: "err", text: "Could not save the mailbox." });
    } finally {
      setBusy(false);
    }
  }

  async function onToggle(m: MailboxView) {
    const res = await toggleMailbox(m.id, !m.enabled);
    if (res.success) await refresh();
    else setBanner({ kind: "err", text: res.error ?? "Could not update the mailbox." });
  }

  async function onDelete(m: MailboxView) {
    if (typeof window !== "undefined" && !window.confirm(`Remove ${m.address}? Its stored messages are deleted too. This can't be undone.`)) return;
    const res = await deleteMailbox(m.id);
    if (res.success) {
      if (editingId === m.id) resetForm();
      await refresh();
    } else {
      setBanner({ kind: "err", text: res.error ?? "Could not remove the mailbox." });
    }
  }

  return (
    <div style={{ padding: "2rem", maxWidth: 940, borderBottom: "1px solid #e2e8f0" }}>
      <h1 style={{ fontSize: "1.5rem", color: "#2e63af", margin: "0 0 0.25rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <Mail size={22} /> Settings · Inbox Mailboxes
      </h1>
      <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1.25rem", maxWidth: 680 }}>
        Mailboxes polled over IMAP into the dashboard <strong>Feedback → Inbox</strong>. Add
        contact@ankrahfl.com or any other approved address. Passwords are encrypted and never shown
        again — leave the password blank when editing to keep the stored one.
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
      <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: "1.25rem", display: "flex", flexDirection: "column", gap: "0.9rem", background: "#fff" }}>
        <strong style={{ fontSize: "0.95rem", color: "#0f172a" }}>{editingId ? "Edit mailbox" : "Add a mailbox"}</strong>

        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <label style={{ ...fieldCol, flex: "1 1 220px" }}>
            <span style={labelText}>Label</span>
            <input type="text" value={form.label} onChange={(e) => set("label", e.target.value)} placeholder="Support inbox" style={inputStyle} />
          </label>
          <label style={{ ...fieldCol, flex: "1 1 260px" }}>
            <span style={labelText}>Email address</span>
            <input type="email" value={form.address} onChange={(e) => set("address", e.target.value)} placeholder="contact@ankrahfl.com" style={inputStyle} />
          </label>
        </div>

        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <label style={{ ...fieldCol, flex: "2 1 240px" }}>
            <span style={labelText}>IMAP host</span>
            <input type="text" value={form.imapHost} onChange={(e) => set("imapHost", e.target.value)} placeholder="imap.stackmail.com" style={inputStyle} />
          </label>
          <label style={{ ...fieldCol, flex: "1 1 110px" }}>
            <span style={labelText}>Port</span>
            <input type="text" inputMode="numeric" value={form.imapPort} onChange={(e) => set("imapPort", e.target.value)} placeholder="993" style={inputStyle} />
          </label>
        </div>

        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <label style={{ ...fieldCol, flex: "1 1 240px" }}>
            <span style={labelText}>IMAP username</span>
            <input type="text" value={form.imapUser} onChange={(e) => set("imapUser", e.target.value)} placeholder="contact@ankrahfl.com" style={inputStyle} autoComplete="off" />
          </label>
          <label style={{ ...fieldCol, flex: "1 1 240px" }}>
            <span style={labelText}>Password {editingId && <span style={{ color: "#94a3b8", fontWeight: 400 }}>(blank = keep)</span>}</span>
            <input type="password" value={form.password} onChange={(e) => set("password", e.target.value)} placeholder={editingId ? "••••••••" : "mailbox password"} style={inputStyle} autoComplete="new-password" />
          </label>
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
          <input type="checkbox" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} style={{ width: 17, height: 17 }} />
          <span style={labelText}>Enabled (poll this mailbox)</span>
        </label>

        <div style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
          <button
            type="button"
            onClick={onSubmit}
            disabled={busy}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", padding: "0.6rem 1.1rem", borderRadius: 8, border: "none", fontSize: "0.92rem", fontWeight: 600, color: "#fff", background: busy ? "#94a3b8" : "#2e63af", cursor: busy ? "not-allowed" : "pointer" }}
          >
            {busy && <Loader2 size={16} className="spin" />}
            {busy ? "Saving…" : editingId ? "Update mailbox" : "Add mailbox"}
          </button>
          {editingId && (
            <button type="button" onClick={resetForm} disabled={busy} style={{ padding: "0.6rem 1rem", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#475569", fontSize: "0.9rem", fontWeight: 600, cursor: "pointer" }}>
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* Existing mailboxes */}
      <div style={{ marginTop: "1.5rem" }}>
        <strong style={{ fontSize: "0.95rem", color: "#0f172a" }}>Mailboxes</strong>
        {boxes.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: "0.9rem", marginTop: "0.6rem" }}>No mailboxes yet. Add one above.</p>
        ) : (
          <div style={{ overflowX: "auto", marginTop: "0.6rem", border: "1px solid #e2e8f0", borderRadius: 12, background: "#fff" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={th}>Mailbox</th>
                  <th style={th}>Server</th>
                  <th style={th}>Last poll</th>
                  <th style={th}>Status</th>
                  <th style={th} />
                </tr>
              </thead>
              <tbody>
                {boxes.map((m) => (
                  <tr key={m.id}>
                    <td style={td}>
                      <div style={{ fontWeight: 600, color: "#0f172a" }}>{m.label}</div>
                      <div style={{ color: "#64748b", fontSize: "0.8rem" }}>{m.address}</div>
                    </td>
                    <td style={td}>
                      {m.imapHost}:{m.imapPort}
                      <div style={{ color: "#64748b", fontSize: "0.8rem" }}>{m.imapUser}</div>
                    </td>
                    <td style={td} title={m.lastError ?? undefined}>{lastPolledLabel(m)}</td>
                    <td style={td}>
                      <button
                        type="button"
                        onClick={() => onToggle(m)}
                        style={{ border: "none", cursor: "pointer", borderRadius: 999, padding: "2px 10px", fontSize: "0.75rem", fontWeight: 600, background: m.enabled ? "#dcfce7" : "#f1f5f9", color: m.enabled ? "#166534" : "#64748b" }}
                      >
                        {m.enabled ? "Enabled" : "Disabled"}
                      </button>
                    </td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      <button type="button" onClick={() => onEdit(m)} title="Edit" style={{ border: "none", background: "transparent", cursor: "pointer", color: "#2e63af", padding: "4px" }}>
                        <Pencil size={16} />
                      </button>
                      <button type="button" onClick={() => onDelete(m)} title="Remove" style={{ border: "none", background: "transparent", cursor: "pointer", color: "#b91c1c", padding: "4px" }}>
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
