"use client";

import React, { useEffect, useState } from "react";
import {
  listCarrierDispatches,
  getCarrierDispatchDetail,
  approveCarrierHold,
  dismissCarrierHold,
  type CarrierDispatchRow,
  type CarrierDispatchDetail,
  type CarrierCapture,
} from "../../../actions/carrier-admin";

const STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  pending_accept: { bg: "#fff7ed", text: "#c2410c" },
  accepted: { bg: "#eff6ff", text: "#1d4ed8" },
  completed: { bg: "#f0fdf4", text: "#15803d" },
  declined: { bg: "#fef2f2", text: "#b91c1c" },
  revoked: { bg: "#f3f4f6", text: "#6b7280" },
  expired: { bg: "#f3f4f6", text: "#6b7280" },
};

function StatusPill({ status }: { status: string }) {
  const c = STATUS_COLORS[status] ?? { bg: "#f3f4f6", text: "#374151" };
  return (
    <span style={{ background: c.bg, color: c.text, borderRadius: 9999, padding: "0.15rem 0.6rem", fontSize: "0.72rem", fontWeight: 700 }}>
      {status.replace(/_/g, " ")}
    </span>
  );
}

function fmt(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function money(n: number | null): string {
  return n == null ? "—" : `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function CarriersClient() {
  const [rows, setRows] = useState<CarrierDispatchRow[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<CarrierDispatchDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [resolving, setResolving] = useState(false);

  useEffect(() => {
    let cancel = false;
    const t = setTimeout(() => {
      setLoading(true);
      listCarrierDispatches(q)
        .then((r) => {
          if (!cancel) setRows(r);
        })
        .finally(() => {
          if (!cancel) setLoading(false);
        });
    }, 250);
    return () => {
      cancel = true;
      clearTimeout(t);
    };
  }, [q]);

  async function openDetail(id: string) {
    setLoadingDetail(true);
    const d = await getCarrierDispatchDetail(id);
    setLoadingDetail(false);
    setDetail(d);
  }

  async function resolveHold(kind: "approve" | "dismiss") {
    if (!detail) return;
    setResolving(true);
    const r = kind === "approve" ? await approveCarrierHold(detail.id) : await dismissCarrierHold(detail.id);
    if (r.ok) {
      const [d, list] = await Promise.all([getCarrierDispatchDetail(detail.id), listCarrierDispatches(q)]);
      setDetail(d);
      setRows(list);
    }
    setResolving(false);
  }

  return (
    <div style={{ padding: "2rem" }}>
      <h1 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#202124", margin: "0 0 0.25rem" }}>Contracted Carriers</h1>
      <p style={{ color: "#6b7280", fontSize: "0.9rem", margin: "0 0 1rem" }}>
        Ad-hoc carrier pickup runs — agreements, insurance, and the identity/location captures made during pickup.
      </p>

      <input
        type="text"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search driver, company, phone, email, or plate"
        style={{ width: "100%", maxWidth: 420, padding: "0.5rem 0.75rem", borderRadius: 8, border: "1px solid #d1d5db", marginBottom: "1rem" }}
      />

      {loading ? (
        <p style={{ color: "#6b7280" }}>Loading…</p>
      ) : rows.length === 0 ? (
        <p style={{ color: "#6b7280" }}>No contracted-carrier dispatches yet.</p>
      ) : (
        <div style={{ overflowX: "auto", border: "1px solid #e5e7eb", borderRadius: 10 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.88rem" }}>
            <thead>
              <tr style={{ background: "#f9fafb", textAlign: "left", color: "#6b7280" }}>
                <th style={{ padding: "0.6rem 0.8rem" }}>Driver</th>
                <th style={{ padding: "0.6rem 0.8rem" }}>Company</th>
                <th style={{ padding: "0.6rem 0.8rem" }}>Plate</th>
                <th style={{ padding: "0.6rem 0.8rem" }}>Pickups</th>
                <th style={{ padding: "0.6rem 0.8rem" }}>Payout</th>
                <th style={{ padding: "0.6rem 0.8rem" }}>Agreement</th>
                <th style={{ padding: "0.6rem 0.8rem" }}>Status</th>
                <th style={{ padding: "0.6rem 0.8rem" }}>Dispatched</th>
                <th style={{ padding: "0.6rem 0.8rem" }}></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} style={{ borderTop: "1px solid #f1f5f9" }}>
                  <td style={{ padding: "0.6rem 0.8rem" }}>
                    <div style={{ fontWeight: 600 }}>{r.driverName}</div>
                    <div style={{ color: "#94a3b8", fontSize: "0.78rem" }}>{r.driverPhone}</div>
                  </td>
                  <td style={{ padding: "0.6rem 0.8rem" }}>{r.carrierCompany || "—"}</td>
                  <td style={{ padding: "0.6rem 0.8rem" }}>{r.plate}</td>
                  <td style={{ padding: "0.6rem 0.8rem" }}>{r.pickupCount}</td>
                  <td style={{ padding: "0.6rem 0.8rem" }}>{money(r.agreedAmount)}</td>
                  <td style={{ padding: "0.6rem 0.8rem" }}>
                    <span style={{ color: r.agreementStatus === "accepted" ? "#15803d" : r.agreementStatus === "declined" ? "#b91c1c" : "#c2410c", fontWeight: 600 }}>
                      {r.agreementStatus}
                    </span>
                  </td>
                  <td style={{ padding: "0.6rem 0.8rem" }}>
                    <StatusPill status={r.status} />
                    {r.held && (
                      <div style={{ marginTop: 4 }}>
                        <span style={{ background: "#fef2f2", color: "#b91c1c", borderRadius: 9999, padding: "0.1rem 0.5rem", fontSize: "0.68rem", fontWeight: 800 }}>
                          needs approval
                        </span>
                      </div>
                    )}
                  </td>
                  <td style={{ padding: "0.6rem 0.8rem", color: "#64748b" }}>{fmt(r.createdAt)}</td>
                  <td style={{ padding: "0.6rem 0.8rem" }}>
                    <button onClick={() => openDetail(r.id)} style={{ background: "none", border: "none", color: "#2563eb", fontWeight: 600, cursor: "pointer" }}>
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(detail || loadingDetail) && (
        <DetailModal
          detail={detail}
          loading={loadingDetail}
          resolving={resolving}
          onApprove={() => resolveHold("approve")}
          onDismiss={() => resolveHold("dismiss")}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}

function verdictPill(verdict: string | null): { label: string; bg: string; text: string } | null {
  if (!verdict) return null;
  const map: Record<string, { label: string; bg: string; text: string }> = {
    match: { label: "Face match", bg: "#ecfdf5", text: "#15803d" },
    mismatch: { label: "No match", bg: "#fef2f2", text: "#b91c1c" },
    uncertain: { label: "Uncertain", bg: "#fffbeb", text: "#b45309" },
    error: { label: "Unverified", bg: "#f1f5f9", text: "#475569" },
    override: { label: "Admin override", bg: "#eff6ff", text: "#1d4ed8" },
  };
  return map[verdict] ?? { label: verdict, bg: "#f1f5f9", text: "#475569" };
}

function DetailModal({
  detail,
  loading,
  resolving,
  onApprove,
  onDismiss,
  onClose,
}: {
  detail: CarrierDispatchDetail | null;
  loading: boolean;
  resolving: boolean;
  onApprove: () => void;
  onDismiss: () => void;
  onClose: () => void;
}) {
  const heldInvoice =
    detail && detail.heldInvoiceId
      ? detail.invoices.find((i) => i.id === detail.heldInvoiceId)
      : null;
  const enrolmentSelfie: CarrierCapture | undefined = detail
    ? detail.captures.filter((c) => c.kind === "selfie" && !c.invoiceId).at(-1)
    : undefined;
  const latestArrival: CarrierCapture | undefined =
    detail && detail.heldInvoiceId
      ? detail.captures.find((c) => c.kind === "collect_selfie" && c.invoiceId === detail.heldInvoiceId)
      : undefined;
  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "2rem 1rem", zIndex: 1000, overflowY: "auto" }}
      onClick={onClose}
    >
      <div style={{ background: "white", borderRadius: 12, padding: "1.5rem", width: 640, maxWidth: "95vw" }} onClick={(e) => e.stopPropagation()}>
        {loading || !detail ? (
          <p style={{ color: "#6b7280" }}>Loading…</p>
        ) : (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "1rem" }}>
              <div>
                <h2 style={{ margin: 0, fontSize: "1.2rem" }}>{detail.driverName}</h2>
                <div style={{ color: "#64748b", fontSize: "0.85rem" }}>
                  {detail.carrierCompany ? `${detail.carrierCompany} · ` : ""}
                  {detail.driverPhone} · {detail.driverEmail}
                </div>
              </div>
              <StatusPill status={detail.status} />
            </div>

            {detail.heldInvoiceId && (
              <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 10, padding: "1rem", marginBottom: "1rem" }}>
                <div style={{ fontWeight: 800, color: "#b91c1c", marginBottom: "0.2rem" }}>
                  Pickup needs approval
                </div>
                <div style={{ fontSize: "0.85rem", color: "#7f1d1d", marginBottom: "0.7rem" }}>
                  The arrival selfie for{" "}
                  <strong>{heldInvoice ? heldInvoice.invoiceNumber : "a pickup"}</strong> could not be
                  matched to the enrolment selfie{detail.heldAt ? ` · ${fmt(detail.heldAt)}` : ""}. Compare
                  the two photos and approve to let the driver collect, or dismiss and reassign the pickup.
                </div>
                <div style={{ display: "flex", gap: "0.8rem", flexWrap: "wrap", marginBottom: "0.8rem" }}>
                  {enrolmentSelfie?.photo && <Figure label="Enrolment selfie" src={enrolmentSelfie.photo} />}
                  {latestArrival?.photo && <Figure label="Arrival selfie (at pickup)" src={latestArrival.photo} />}
                </div>
                {latestArrival?.matchRationale && (
                  <div style={{ fontSize: "0.8rem", color: "#7f1d1d", marginBottom: "0.7rem" }}>
                    Model note: {latestArrival.matchRationale}
                  </div>
                )}
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <button
                    onClick={onApprove}
                    disabled={resolving}
                    style={{ padding: "0.5rem 1.1rem", borderRadius: 8, border: "none", background: resolving ? "#86efac" : "#15803d", color: "white", fontWeight: 700, cursor: resolving ? "not-allowed" : "pointer" }}
                  >
                    {resolving ? "Working…" : "Approve — let them collect"}
                  </button>
                  <button
                    onClick={onDismiss}
                    disabled={resolving}
                    style={{ padding: "0.5rem 1.1rem", borderRadius: 8, border: "1px solid #cbd5e1", background: "white", color: "#334155", fontWeight: 600, cursor: resolving ? "not-allowed" : "pointer" }}
                  >
                    Dismiss alert
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: "flex", gap: "1rem", marginBottom: "1rem", flexWrap: "wrap" }}>
              {detail.driverPhotoUrl && (
                <Figure label="Driver photo" src={detail.driverPhotoUrl} />
              )}
              {detail.driverLicenseUrl && (
                <Figure label="License front (on file)" src={detail.driverLicenseUrl} />
              )}
              {detail.driverLicenseBackUrl && (
                <Figure label="License back (on file)" src={detail.driverLicenseBackUrl} />
              )}
              {detail.licensePhotoUrl && <Figure label="License (at pickup)" src={detail.licensePhotoUrl} />}
              {detail.coiUrl && <Figure label="COI" src={detail.coiUrl} />}
            </div>

            <Section title="Vehicle">
              <KV k="Truck" v={detail.truck || "—"} />
              <KV k="Plate" v={detail.plate} />
              <KV k="VIN" v={detail.vin || "—"} />
              <KV k="MC/DOT #" v={detail.mcDotNumber || "—"} />
            </Section>

            <Section title="Insurance (COI)">
              <KV k="Insurer" v={detail.coiInsurer || "—"} />
              <KV k="Policy #" v={detail.coiPolicyNumber || "—"} />
              <KV k="Expiry" v={detail.coiExpiry ? fmt(detail.coiExpiry) : "—"} />
            </Section>

            <Section title="Agreement">
              <KV k="Status" v={detail.agreementStatus} />
              <KV k="Agreed payout" v={money(detail.agreedAmount)} />
              <KV k="Version" v={detail.agreementVersion || "—"} />
              <KV k="Accepted" v={fmt(detail.agreementAcceptedAt)} />
              <KV k="From IP" v={detail.agreementIp || "—"} />
              {detail.agreementText && (
                <div style={{ marginTop: "0.5rem", whiteSpace: "pre-wrap", fontSize: "0.8rem", color: "#475569", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: "0.7rem", maxHeight: 180, overflowY: "auto" }}>
                  {detail.agreementText}
                </div>
              )}
            </Section>

            <Section title="Drop-off & delivery">
              <KV k="Facility" v={detail.dropoffName || "—"} />
              {detail.dropoffAddress && <KV k="Address" v={detail.dropoffAddress} />}
              <KV
                k="Carrier delivered"
                v={detail.deliveredAt ? fmt(detail.deliveredAt) : "Not yet (awaiting carrier drop-off)"}
              />
              {detail.deliveryLat != null && detail.deliveryLng != null && (
                <div style={{ fontSize: "0.82rem", marginTop: "0.2rem" }}>
                  <a href={`https://www.google.com/maps/search/?api=1&query=${detail.deliveryLat},${detail.deliveryLng}`} target="_blank" rel="noreferrer" style={{ color: "#2563eb" }}>
                    View drop-off location
                  </a>
                </div>
              )}
              <div style={{ fontSize: "0.78rem", color: "#94a3b8", marginTop: "0.4rem" }}>
                A delivery is the carrier&apos;s claim. The run completes only when an admin
                confirms receipt per item (Mark as Received).
              </div>
            </Section>

            <Section title={`Pickups (${detail.invoices.length})`}>
              {detail.invoices.map((i) => {
                const isReceived = !["Pending Pickup", "Collected", "Booked"].includes(i.status);
                const short = isReceived && i.receivedUnits < i.orderedUnits;
                return (
                  <div key={i.id} style={{ display: "flex", justifyContent: "space-between", padding: "0.3rem 0", borderBottom: "1px solid #f1f5f9", fontSize: "0.85rem" }}>
                    <span>
                      <strong>{i.invoiceNumber}</strong> · {i.consignerName}
                      {i.pickupCity ? ` · ${i.pickupCity}` : ""}
                      {isReceived && (
                        <span style={{ color: short ? "#b91c1c" : "#15803d", fontWeight: 700, marginLeft: 6 }}>
                          · {i.receivedUnits}/{i.orderedUnits} received{short ? " — short" : ""}
                        </span>
                      )}
                    </span>
                    <span style={{ color: "#64748b" }}>{i.status}</span>
                  </div>
                );
              })}
              {detail.invoices.length === 0 && <div style={{ color: "#94a3b8", fontSize: "0.85rem" }}>No pickups currently linked.</div>}
            </Section>

            <Section title={`Captures (${detail.captures.length})`}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: "0.6rem" }}>
                {detail.captures.map((c) => (
                  <div key={c.id} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "0.4rem" }}>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#475569", textTransform: "capitalize" }}>{c.kind.replace(/_/g, " ")}</div>
                    {(() => {
                      const vp = verdictPill(c.matchVerdict);
                      return vp ? (
                        <div style={{ marginTop: 2 }}>
                          <span style={{ background: vp.bg, color: vp.text, borderRadius: 9999, padding: "0.05rem 0.45rem", fontSize: "0.66rem", fontWeight: 800 }}>
                            {vp.label}
                          </span>
                        </div>
                      ) : null;
                    })()}
                    {c.photo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.photo} alt={c.kind} style={{ width: "100%", height: 90, objectFit: "cover", borderRadius: 6, margin: "0.3rem 0" }} />
                    )}
                    <div style={{ fontSize: "0.72rem", color: "#94a3b8" }}>{fmt(c.capturedAt)}</div>
                    {c.lat != null && c.lng != null ? (
                      <a href={`https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`} target="_blank" rel="noreferrer" style={{ fontSize: "0.72rem", color: "#2563eb" }}>
                        View location
                      </a>
                    ) : c.locationDenied ? (
                      <div style={{ fontSize: "0.72rem", color: "#c2410c" }}>Location blocked</div>
                    ) : null}
                  </div>
                ))}
              </div>
              {detail.captures.length === 0 && <div style={{ color: "#94a3b8", fontSize: "0.85rem" }}>No captures yet.</div>}
            </Section>

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "1rem" }}>
              <button onClick={onClose} style={{ padding: "0.5rem 1.1rem", borderRadius: 8, border: "none", background: "#2563eb", color: "white", fontWeight: 600, cursor: "pointer" }}>
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: "1rem" }}>
      <div style={{ fontSize: "0.78rem", fontWeight: 800, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: "0.4rem" }}>{title}</div>
      {children}
    </div>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ display: "flex", gap: "0.5rem", fontSize: "0.85rem", padding: "0.15rem 0" }}>
      <span style={{ color: "#94a3b8", minWidth: 110 }}>{k}</span>
      <span style={{ color: "#334155" }}>{v}</span>
    </div>
  );
}

function Figure({ label, src }: { label: string; src: string }) {
  return (
    <div style={{ textAlign: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={label} style={{ width: 150, height: 110, objectFit: "cover", borderRadius: 8, border: "1px solid #e2e8f0" }} />
      <div style={{ fontSize: "0.72rem", color: "#64748b", marginTop: "0.2rem" }}>{label}</div>
    </div>
  );
}
