"use client";

import { useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  reviewScreening,
  verifyIdCheck,
  getBusinessVerification,
  upsertBusinessVerification,
  type FlaggedShipment,
  type PendingIdCheck,
  type BusinessVerificationView,
} from "@/app/actions/compliance";

// ── Shared inline styles (theme-aware via globals.css tokens) ────────────────
const card: CSSProperties = {
  background: "var(--card-bg)",
  border: "1px solid var(--border-color)",
  borderRadius: 12,
  padding: "20px 22px",
  marginBottom: "2rem",
  boxShadow: "var(--shadow-sm)",
};
const subtitle: CSSProperties = {
  fontSize: 14,
  color: "var(--muted-text)",
  margin: "4px 0 18px",
};
const innerCard: CSSProperties = {
  border: "1px solid var(--border-color)",
  borderRadius: 10,
  padding: 16,
};
const metaText: CSSProperties = { fontSize: 14, color: "var(--color-text-secondary)", margin: "6px 0 0" };
const hitBox: CSSProperties = {
  background: "var(--table-header-bg)",
  borderRadius: 8,
  padding: "8px 12px",
  fontSize: 12.5,
  color: "var(--color-text-secondary)",
  marginTop: 10,
  lineHeight: 1.5,
};
const inputStyle: CSSProperties = {
  marginTop: 4,
  width: "100%",
  borderRadius: 8,
  border: "1px solid var(--border-color)",
  padding: "8px 12px",
  fontSize: 14,
  background: "var(--card-bg)",
  color: "var(--foreground)",
  boxSizing: "border-box",
};
const labelStyle: CSSProperties = { display: "block", fontSize: 12, fontWeight: 600, color: "var(--muted-text)" };
const emptyStyle: CSSProperties = {
  background: "var(--table-header-bg)",
  borderRadius: 8,
  padding: "22px 16px",
  textAlign: "center",
  fontSize: 14,
  color: "var(--muted-text)",
};
// Page title, matching the shared admin-page heading (.title in dashboard.module.css:
// #202124, 1.5rem, weight 700) used by Staff / Customers / Reporting / Pricing.
const pageTitle: CSSProperties = {
  fontSize: "1.5rem",
  fontWeight: 700,
  color: "#202124",
  fontFamily: "Montserrat, var(--font-heading), sans-serif",
  margin: 0,
};

function solidBtn(bg: string, fg = "#fff"): CSSProperties {
  return {
    background: bg,
    color: fg,
    border: "none",
    borderRadius: 8,
    padding: "7px 14px",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
  };
}
const outlineBtn: CSSProperties = {
  background: "transparent",
  color: "var(--color-primary)",
  border: "1px solid var(--color-primary)",
  borderRadius: 8,
  padding: "8px 16px",
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
};

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { bg: string; fg: string; label: string }> = {
    review: { bg: "#fee2e2", fg: "#991b1b", label: "Potential match" },
    pending: { bg: "#fef3c7", fg: "#92400e", label: "Unscreened" },
    cleared: { bg: "#dcfce7", fg: "#166534", label: "Cleared" },
    clear: { bg: "#dcfce7", fg: "#166534", label: "Clear" },
    blocked: { bg: "#1f2937", fg: "#ffffff", label: "Blocked" },
  };
  const s = map[status] ?? { bg: "#e5e7eb", fg: "#374151", label: status };
  return (
    <span style={{ background: s.bg, color: s.fg, borderRadius: 999, padding: "2px 10px", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>
      {s.label}
    </span>
  );
}

export default function ComplianceClient({
  flagged,
  idChecks,
}: {
  flagged: FlaggedShipment[];
  idChecks: PendingIdCheck[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  function notify(kind: "ok" | "err", text: string) {
    setMessage({ kind, text });
    window.setTimeout(() => setMessage(null), 5000);
  }

  function onReview(invoiceNumber: string, decision: "clear" | "block") {
    setBusyKey(`${decision}:${invoiceNumber}`);
    startTransition(async () => {
      const res = await reviewScreening(invoiceNumber, decision);
      setBusyKey(null);
      if (res.success) {
        notify("ok", `Shipment ${invoiceNumber} ${decision === "clear" ? "cleared" : "blocked"}.`);
        router.refresh();
      } else {
        notify("err", res.error ?? "Action failed.");
      }
    });
  }

  function onVerifyId(invoiceNumber: string) {
    setBusyKey(`id:${invoiceNumber}`);
    startTransition(async () => {
      const res = await verifyIdCheck(invoiceNumber);
      setBusyKey(null);
      if (res.success) {
        notify("ok", `Photo ID recorded as verified for ${invoiceNumber}.`);
        router.refresh();
      } else {
        notify("err", res.error ?? "Action failed.");
      }
    });
  }

  const thStyle: CSSProperties = {
    textAlign: "left",
    padding: "8px 16px 8px 0",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: "var(--muted-text)",
    borderBottom: "1px solid var(--border-color)",
  };
  const tdStyle: CSSProperties = {
    padding: "10px 16px 10px 0",
    fontSize: 14,
    color: "var(--color-text-secondary)",
    borderBottom: "1px solid var(--border-color)",
  };

  return (
    <div style={{ maxWidth: 1400, margin: "0 auto", padding: "2rem" }}>
      <header style={{ marginBottom: 28 }}>
        <h1 style={pageTitle}>Compliance</h1>
        <p style={{ margin: "6px 0 0", fontSize: 14, color: "var(--muted-text)" }}>Sanctions screening review, high-value ID checks, and business (KYB) verification.</p>
      </header>

      {message && (
        <div
          style={{
            marginBottom: 16,
            borderRadius: 8,
            padding: "10px 16px",
            fontSize: 14,
            background: message.kind === "ok" ? "#dcfce7" : "#fee2e2",
            color: message.kind === "ok" ? "#166534" : "#991b1b",
          }}
        >
          {message.text}
        </div>
      )}

      {/* ── Sanctions screening review ─────────────────────────────── */}
      <section style={card}>
        <h2 style={{ marginBottom: 0 }}>Sanctions screening review</h2>
        <p style={subtitle}>Shipments held by OFAC/CSL screening. A shipment cannot be dispatched until it is cleared.</p>

        {flagged.length === 0 ? (
          <p style={emptyStyle}>Nothing awaiting review. All screened shipments are clear.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {flagged.map((s) => (
              <div key={s.invoiceNumber} style={innerCard}>
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontFamily: "monospace", fontSize: 14, fontWeight: 700, color: "var(--foreground)" }}>{s.invoiceNumber}</span>
                      <StatusBadge status={s.screeningStatus} />
                    </div>
                    <div style={metaText}>
                      Shipper: <strong>{s.consignerName}</strong>
                      {s.consigneeName ? <> &middot; Consignee: <strong>{s.consigneeName}</strong></> : null}
                      {" "}&middot; {s.destinationCity} &middot; ${s.amountDue.toFixed(2)}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button type="button" disabled={isPending} style={solidBtn("#16a34a")} onClick={() => onReview(s.invoiceNumber, "clear")}>
                      {busyKey === `clear:${s.invoiceNumber}` ? "Clearing…" : "Clear"}
                    </button>
                    <button type="button" disabled={isPending} style={solidBtn("#1f2937")} onClick={() => onReview(s.invoiceNumber, "block")}>
                      {busyKey === `block:${s.invoiceNumber}` ? "Blocking…" : "Block"}
                    </button>
                  </div>
                </div>

                {s.results.filter((r) => r.matchStatus !== "clear").map((r, i) => (
                  <div key={i} style={hitBox}>
                    <span style={{ fontWeight: 600, textTransform: "capitalize" }}>{r.subjectType}</span> &ldquo;{r.nameScreened}&rdquo;:{" "}
                    {r.matchStatus === "error" ? (
                      <span style={{ color: "#b45309" }}>screening error — screen manually</span>
                    ) : (
                      <>
                        possible match {r.matchName ? <strong>&ldquo;{r.matchName}&rdquo;</strong> : null} on{" "}
                        <strong>{r.matchList ?? "a watchlist"}</strong>
                        {r.topScore != null ? <> (score {(r.topScore * 100).toFixed(0)}%)</> : null}
                      </>
                    )}
                    {r.payload ? (
                      <details style={{ marginTop: 6 }}>
                        <summary style={{ cursor: "pointer", color: "var(--muted-text)" }}>Raw hit detail</summary>
                        <pre style={{ marginTop: 6, whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 11 }}>{r.payload}</pre>
                      </details>
                    ) : null}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── High-value ID checks ───────────────────────────────────── */}
      <section style={card}>
        <h2 style={{ marginBottom: 0 }}>Photo-ID checks (&ge; $5,000)</h2>
        <p style={subtitle}>High-value shipments requiring an in-person government photo-ID check at pickup/intake.</p>

        {idChecks.length === 0 ? (
          <p style={emptyStyle}>No shipments awaiting an ID check.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={thStyle}>Invoice</th>
                  <th style={thStyle}>Shipper</th>
                  <th style={thStyle}>Value</th>
                  <th style={thStyle}>Pickup</th>
                  <th style={thStyle}>Status</th>
                  <th style={thStyle} />
                </tr>
              </thead>
              <tbody>
                {idChecks.map((c) => (
                  <tr key={c.invoiceNumber}>
                    <td style={{ ...tdStyle, fontFamily: "monospace", fontWeight: 700, color: "var(--foreground)" }}>{c.invoiceNumber}</td>
                    <td style={tdStyle}>{c.consignerName}</td>
                    <td style={tdStyle}>${c.amountDue.toFixed(2)}</td>
                    <td style={tdStyle}>{[c.pickupCity, c.pickupState].filter(Boolean).join(", ") || "—"}</td>
                    <td style={tdStyle}>{c.status}</td>
                    <td style={{ ...tdStyle, textAlign: "right" }}>
                      <button type="button" disabled={isPending} style={solidBtn("#2563eb")} onClick={() => onVerifyId(c.invoiceNumber)}>
                        {busyKey === `id:${c.invoiceNumber}` ? "Saving…" : "Confirm ID checked"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ── KYB ────────────────────────────────────────────────────── */}
      <KybSection notify={notify} />
    </div>
  );
}

function KybSection({ notify }: { notify: (kind: "ok" | "err", text: string) => void }) {
  const [isPending, startTransition] = useTransition();
  const empty: BusinessVerificationView = {
    customerCode: "",
    businessName: "",
    ein: "",
    stateOfRegistration: "",
    representativeName: "",
    status: "unverified",
    verifiedById: null,
    verifiedAt: null,
    notes: "",
  };
  const [form, setForm] = useState<BusinessVerificationView>(empty);
  const [loaded, setLoaded] = useState(false);

  function set<K extends keyof BusinessVerificationView>(k: K, v: BusinessVerificationView[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  function onLookup() {
    const code = form.customerCode.trim();
    if (!code) return;
    startTransition(async () => {
      const row = await getBusinessVerification(code);
      if (row) {
        setForm({ ...row, ein: row.ein ?? "", stateOfRegistration: row.stateOfRegistration ?? "", representativeName: row.representativeName ?? "", notes: row.notes ?? "" });
        notify("ok", `Loaded existing record for ${code}.`);
      } else {
        setForm({ ...empty, customerCode: code });
        notify("ok", `No record yet for ${code} — enter details to create one.`);
      }
      setLoaded(true);
    });
  }

  function onSave() {
    startTransition(async () => {
      const res = await upsertBusinessVerification({
        customerCode: form.customerCode.trim(),
        businessName: form.businessName.trim(),
        ein: form.ein ?? "",
        stateOfRegistration: form.stateOfRegistration ?? "",
        representativeName: form.representativeName ?? "",
        status: (form.status as "unverified" | "verified" | "rejected") ?? "unverified",
        notes: form.notes ?? "",
      });
      if (res.success) notify("ok", "KYB record saved.");
      else notify("err", res.error ?? "Save failed.");
    });
  }

  const field = (label: string, node: ReactNode) => (
    <div>
      <label style={labelStyle}>{label}</label>
      {node}
    </div>
  );

  return (
    <section style={card}>
      <h2 style={{ marginBottom: 0 }}>Business (KYB) verification</h2>
      <p style={subtitle}>Record EIN / state-registry verification for a commercial shipper, keyed by customer code.</p>

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 12 }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <label style={labelStyle}>Customer code</label>
          <input
            style={inputStyle}
            value={form.customerCode}
            onChange={(e) => set("customerCode", e.target.value)}
            placeholder="e.g. PA12345 or a business account code"
          />
        </div>
        <button type="button" disabled={isPending || !form.customerCode.trim()} style={outlineBtn} onClick={onLookup}>
          {isPending ? "Looking up…" : "Look up"}
        </button>
      </div>

      {loaded && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginTop: 20 }}>
          {field("Business name", <input style={inputStyle} value={form.businessName} onChange={(e) => set("businessName", e.target.value)} />)}
          {field("EIN", <input style={inputStyle} value={form.ein ?? ""} onChange={(e) => set("ein", e.target.value)} placeholder="XX-XXXXXXX" />)}
          {field("State of registration", <input style={inputStyle} value={form.stateOfRegistration ?? ""} onChange={(e) => set("stateOfRegistration", e.target.value)} />)}
          {field("Authorized representative", <input style={inputStyle} value={form.representativeName ?? ""} onChange={(e) => set("representativeName", e.target.value)} />)}
          {field(
            "Status",
            <select style={inputStyle} value={form.status} onChange={(e) => set("status", e.target.value)}>
              <option value="unverified">Unverified</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
            </select>,
          )}
          <div style={{ gridColumn: "1 / -1" }}>
            <label style={labelStyle}>Notes</label>
            <textarea style={{ ...inputStyle, minHeight: 56 }} value={form.notes ?? ""} onChange={(e) => set("notes", e.target.value)} />
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <button type="button" disabled={isPending || !form.businessName.trim()} style={solidBtn("#2563eb")} onClick={onSave}>
              {isPending ? "Saving…" : "Save KYB record"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
