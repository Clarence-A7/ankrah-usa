"use client";

import React, { useState } from "react";
import { Smartphone, Loader2, Copy, Check, Trash2, ShieldAlert } from "lucide-react";
import {
  listActivityTokens,
  createActivityToken,
  revokeActivityToken,
} from "@/app/actions/activity-tokens";
import type { ActivityTokenView } from "@/app/lib/dashboard/activity-token";

type Banner = { kind: "ok" | "err"; text: string };

const COUNTS_URL = "https://terminal.ankrahfl.com/api/activity/counts";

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
const td: React.CSSProperties = {
  padding: "9px 10px",
  fontSize: "0.88rem",
  color: "#334155",
  borderBottom: "1px solid #f1f5f9",
};

function fmt(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked — the value is visible to select manually */
        }
      }}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.4rem",
        padding: "0.45rem 0.8rem",
        borderRadius: 8,
        border: "1px solid #cbd5e1",
        background: "#fff",
        fontSize: "0.82rem",
        fontWeight: 600,
        color: "#334155",
        cursor: "pointer",
      }}
    >
      {done ? <Check size={15} /> : <Copy size={15} />} {done ? "Copied" : label}
    </button>
  );
}

export default function WidgetTokenManager({
  initialTokens,
}: {
  initialTokens: ActivityTokenView[];
}) {
  const [tokens, setTokens] = useState<ActivityTokenView[]>(initialTokens);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  // The raw token is returned once by the server and shown only until dismissed.
  const [freshToken, setFreshToken] = useState<string | null>(null);

  async function refresh() {
    try {
      setTokens(await listActivityTokens());
    } catch {
      /* leave the list as-is on a refresh error */
    }
  }

  async function onCreate() {
    setBanner(null);
    setBusy(true);
    const res = await createActivityToken({ label: label.trim() });
    setBusy(false);
    if (res.success) {
      setFreshToken(res.token);
      setLabel("");
      setBanner({ kind: "ok", text: "Token created. Copy it now — it won't be shown again." });
      await refresh();
    } else {
      setBanner({ kind: "err", text: res.error });
    }
  }

  async function onRevoke(t: ActivityTokenView) {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Revoke "${t.label}"? Any widget using it will stop updating immediately.`)
    )
      return;
    const res = await revokeActivityToken(t.id);
    if (res.success) {
      await refresh();
    } else {
      setBanner({ kind: "err", text: res.error ?? "Could not revoke the token." });
    }
  }

  return (
    <div style={{ padding: "2rem", maxWidth: 940, borderBottom: "1px solid #e2e8f0" }}>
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
        <Smartphone size={22} /> Settings · Home Screen Widget
      </h1>
      <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1.25rem", maxWidth: 680 }}>
        Create a read-only token for an iOS <strong>Scriptable</strong> Home Screen widget that shows
        today&apos;s live activity counts (bookings, status changes, payments, deliveries) plus shipments
        in transit now. The token reads <em>only</em> the counts — never customer, invoice, or payment
        detail — and you can revoke it any time. Keep it secret: anyone with it can see the counts until
        you revoke it.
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

      {/* Fresh token — shown once */}
      {freshToken && (
        <div
          style={{
            margin: "0 0 1.25rem",
            padding: "1rem 1.1rem",
            borderRadius: 12,
            background: "#fffbeb",
            border: "1px solid #fde68a",
            display: "flex",
            flexDirection: "column",
            gap: "0.7rem",
          }}
        >
          <strong style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "#92400e", fontSize: "0.92rem" }}>
            <ShieldAlert size={18} /> Copy your token now — it will never be shown again
          </strong>
          <code
            style={{
              display: "block",
              wordBreak: "break-all",
              background: "#fff",
              border: "1px solid #fde68a",
              borderRadius: 8,
              padding: "0.7rem 0.8rem",
              fontSize: "0.85rem",
              color: "#0f172a",
            }}
          >
            {freshToken}
          </code>
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
            <CopyButton value={freshToken} label="Copy token" />
            <CopyButton value={COUNTS_URL} label="Copy endpoint URL" />
            <button
              type="button"
              onClick={() => setFreshToken(null)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                background: "#fff",
                fontSize: "0.82rem",
                fontWeight: 600,
                color: "#334155",
                cursor: "pointer",
              }}
            >
              Done
            </button>
          </div>
          <p style={{ margin: 0, fontSize: "0.82rem", color: "#92400e" }}>
            Paste it into the Scriptable script (see the install steps you were given). Endpoint:{" "}
            <code style={{ background: "#fff", padding: "1px 5px", borderRadius: 5 }}>{COUNTS_URL}</code>
          </p>
        </div>
      )}

      {/* Create form */}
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
          marginBottom: "1.5rem",
        }}
      >
        <strong style={{ fontSize: "0.95rem", color: "#0f172a" }}>Create a token</strong>
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "flex-end" }}>
          <label style={{ ...fieldCol, flex: "1 1 260px" }}>
            <span style={labelText}>Label (which device / where it lives)</span>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="My iPhone Home Screen"
              style={inputStyle}
            />
          </label>
          <button
            type="button"
            onClick={onCreate}
            disabled={busy || label.trim().length === 0}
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
              background: busy || label.trim().length === 0 ? "#94a3b8" : "#2e63af",
              cursor: busy || label.trim().length === 0 ? "not-allowed" : "pointer",
            }}
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : null} Create token
          </button>
        </div>
      </div>

      {/* Existing tokens */}
      {tokens.length === 0 ? (
        <p style={{ color: "#94a3b8", fontSize: "0.9rem", margin: 0 }}>No tokens yet.</p>
      ) : (
        <div style={{ overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: 12 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", background: "#fff" }}>
            <thead>
              <tr>
                <th style={th}>Label</th>
                <th style={th}>Token</th>
                <th style={th}>Created</th>
                <th style={th}>Last used</th>
                <th style={th}>Status</th>
                <th style={th}></th>
              </tr>
            </thead>
            <tbody>
              {tokens.map((t) => (
                <tr key={t.id}>
                  <td style={td}>{t.label}</td>
                  <td style={{ ...td, fontFamily: "ui-monospace, monospace", color: "#64748b" }}>
                    {t.tokenPreview}
                  </td>
                  <td style={td}>{fmt(t.createdAt)}</td>
                  <td style={td}>{fmt(t.lastUsedAt)}</td>
                  <td style={td}>
                    <span
                      style={{
                        fontSize: "0.76rem",
                        fontWeight: 700,
                        padding: "2px 8px",
                        borderRadius: 999,
                        background: t.revoked ? "#fef2f2" : "#f0fdf4",
                        color: t.revoked ? "#b91c1c" : "#15803d",
                      }}
                    >
                      {t.revoked ? "Revoked" : "Active"}
                    </span>
                  </td>
                  <td style={{ ...td, textAlign: "right" }}>
                    {!t.revoked && (
                      <button
                        type="button"
                        onClick={() => onRevoke(t)}
                        title="Revoke"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.35rem",
                          padding: "0.4rem 0.7rem",
                          borderRadius: 8,
                          border: "1px solid #fecaca",
                          background: "#fff",
                          fontSize: "0.82rem",
                          fontWeight: 600,
                          color: "#b91c1c",
                          cursor: "pointer",
                        }}
                      >
                        <Trash2 size={14} /> Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
