"use client";

import { useState, useTransition } from "react";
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

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    review: "bg-red-100 text-red-800",
    pending: "bg-amber-100 text-amber-800",
    cleared: "bg-green-100 text-green-800",
    clear: "bg-green-100 text-green-800",
    blocked: "bg-gray-800 text-white",
  };
  const label: Record<string, string> = {
    review: "Potential match",
    pending: "Unscreened",
    cleared: "Cleared",
    clear: "Clear",
    blocked: "Blocked",
  };
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${map[status] ?? "bg-gray-100 text-gray-700"}`}
    >
      {label[status] ?? status}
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

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-900">Compliance</h1>
        <p className="mt-1 text-sm text-slate-500">
          Sanctions screening review, high-value ID checks, and business (KYB) verification.
        </p>
      </header>

      {message && (
        <div
          className={`mb-4 rounded-md px-4 py-2 text-sm ${
            message.kind === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
          }`}
        >
          {message.text}
        </div>
      )}

      {/* ── Sanctions screening review ─────────────────────────────────── */}
      <section className="mb-10 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-medium text-slate-900">Sanctions screening review</h2>
        <p className="mt-1 mb-4 text-sm text-slate-500">
          Shipments held by OFAC/CSL screening. A shipment cannot be dispatched until it is cleared.
        </p>

        {flagged.length === 0 ? (
          <p className="rounded-md bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            Nothing awaiting review. All screened shipments are clear.
          </p>
        ) : (
          <div className="space-y-4">
            {flagged.map((s) => (
              <div key={s.invoiceNumber} className="rounded-lg border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-900">
                        {s.invoiceNumber}
                      </span>
                      <StatusBadge status={s.screeningStatus} />
                    </div>
                    <div className="mt-1 text-sm text-slate-600">
                      Shipper: <span className="font-medium">{s.consignerName}</span>
                      {s.consigneeName ? (
                        <>
                          {" "}
                          &middot; Consignee: <span className="font-medium">{s.consigneeName}</span>
                        </>
                      ) : null}
                      {" "}
                      &middot; {s.destinationCity} &middot; ${s.amountDue.toFixed(2)}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => onReview(s.invoiceNumber, "clear")}
                      className="rounded-md bg-green-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
                    >
                      {busyKey === `clear:${s.invoiceNumber}` ? "Clearing…" : "Clear"}
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => onReview(s.invoiceNumber, "block")}
                      className="rounded-md bg-slate-800 px-3 py-1.5 text-sm font-medium text-white hover:bg-black disabled:opacity-50"
                    >
                      {busyKey === `block:${s.invoiceNumber}` ? "Blocking…" : "Block"}
                    </button>
                  </div>
                </div>

                {s.results.filter((r) => r.matchStatus !== "clear").length > 0 && (
                  <div className="mt-3 space-y-2">
                    {s.results
                      .filter((r) => r.matchStatus !== "clear")
                      .map((r, i) => (
                        <div
                          key={i}
                          className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700"
                        >
                          <span className="font-medium capitalize">{r.subjectType}</span> “
                          {r.nameScreened}”:{" "}
                          {r.matchStatus === "error" ? (
                            <span className="text-amber-700">
                              screening error — screen manually
                            </span>
                          ) : (
                            <>
                              possible match{" "}
                              {r.matchName ? (
                                <span className="font-medium">“{r.matchName}”</span>
                              ) : null}{" "}
                              on <span className="font-medium">{r.matchList ?? "a watchlist"}</span>
                              {r.topScore != null ? (
                                <> (score {(r.topScore * 100).toFixed(0)}%)</>
                              ) : null}
                            </>
                          )}
                          {r.payload ? (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-slate-500">
                                Raw hit detail
                              </summary>
                              <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words text-[11px] text-slate-600">
                                {r.payload}
                              </pre>
                            </details>
                          ) : null}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── High-value ID checks ───────────────────────────────────────── */}
      <section className="mb-10 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-medium text-slate-900">Photo-ID checks (≥ $5,000)</h2>
        <p className="mt-1 mb-4 text-sm text-slate-500">
          High-value shipments requiring an in-person government photo-ID check at pickup/intake.
        </p>

        {idChecks.length === 0 ? (
          <p className="rounded-md bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            No shipments awaiting an ID check.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-4">Invoice</th>
                  <th className="py-2 pr-4">Shipper</th>
                  <th className="py-2 pr-4">Value</th>
                  <th className="py-2 pr-4">Pickup</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {idChecks.map((c) => (
                  <tr key={c.invoiceNumber} className="border-b border-slate-100">
                    <td className="py-2 pr-4 font-mono font-semibold text-slate-900">
                      {c.invoiceNumber}
                    </td>
                    <td className="py-2 pr-4 text-slate-700">{c.consignerName}</td>
                    <td className="py-2 pr-4 text-slate-700">${c.amountDue.toFixed(2)}</td>
                    <td className="py-2 pr-4 text-slate-600">
                      {[c.pickupCity, c.pickupState].filter(Boolean).join(", ") || "—"}
                    </td>
                    <td className="py-2 pr-4 text-slate-600">{c.status}</td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => onVerifyId(c.invoiceNumber)}
                        className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                      >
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

      {/* ── KYB ────────────────────────────────────────────────────────── */}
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

  const input =
    "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none";
  const label = "block text-xs font-medium text-slate-600";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="text-lg font-medium text-slate-900">Business (KYB) verification</h2>
      <p className="mt-1 mb-4 text-sm text-slate-500">
        Record EIN / state-registry verification for a commercial shipper, keyed by customer code.
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1">
          <label className={label}>Customer code</label>
          <input
            className={input}
            value={form.customerCode}
            onChange={(e) => set("customerCode", e.target.value)}
            placeholder="e.g. PA12345 or a business account code"
          />
        </div>
        <button
          type="button"
          disabled={isPending || !form.customerCode.trim()}
          onClick={onLookup}
          className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {isPending ? "Looking up…" : "Look up"}
        </button>
      </div>

      {loaded && (
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={label}>Business name</label>
            <input className={input} value={form.businessName} onChange={(e) => set("businessName", e.target.value)} />
          </div>
          <div>
            <label className={label}>EIN</label>
            <input className={input} value={form.ein ?? ""} onChange={(e) => set("ein", e.target.value)} placeholder="XX-XXXXXXX" />
          </div>
          <div>
            <label className={label}>State of registration</label>
            <input className={input} value={form.stateOfRegistration ?? ""} onChange={(e) => set("stateOfRegistration", e.target.value)} />
          </div>
          <div>
            <label className={label}>Authorized representative</label>
            <input className={input} value={form.representativeName ?? ""} onChange={(e) => set("representativeName", e.target.value)} />
          </div>
          <div>
            <label className={label}>Status</label>
            <select className={input} value={form.status} onChange={(e) => set("status", e.target.value)}>
              <option value="unverified">Unverified</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className={label}>Notes</label>
            <textarea className={input} rows={2} value={form.notes ?? ""} onChange={(e) => set("notes", e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <button
              type="button"
              disabled={isPending || !form.businessName.trim()}
              onClick={onSave}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {isPending ? "Saving…" : "Save KYB record"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
