"use client";

import React, { useEffect, useState } from "react";
import {
  dispatchContractedCarrier,
  reassignCarrierDispatch,
  listActiveDropoffFacilities,
  type CarrierDetailsInput,
} from "../actions/carrier-dispatch";
import { getAvailableDrivers, type DriverOption } from "../actions/pickup";

interface Props {
  isOpen: boolean;
  invoiceIds: string[];
  mode: "dispatch" | "reassign";
  onClose: () => void;
  onDone: () => void;
}

// Browser-side resize + re-encode so base64 photos stay small. Driver headshot
// is small; the COI is a document that must stay legible.
async function compressImage(file: File, maxDim: number, quality = 0.72): Promise<string> {
  const dataUrl: string = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(new Error("read failed"));
    r.readAsDataURL(file);
  });
  const img: HTMLImageElement = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("decode failed"));
    i.src = dataUrl;
  });
  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    const scale = maxDim / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", quality);
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "0.5rem",
  borderRadius: "6px",
  border: "1px solid #d1d5db",
  fontSize: "0.9rem",
  boxSizing: "border-box",
};
const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: "0.78rem",
  fontWeight: 600,
  color: "#475569",
  margin: "0 0 0.25rem",
};

const emptyForm = {
  carrierCompany: "",
  driverName: "",
  driverPhone: "",
  driverEmail: "",
  truckMake: "",
  truckModel: "",
  truckColor: "",
  plate: "",
  vin: "",
  mcDotNumber: "",
  coiInsurer: "",
  coiPolicyNumber: "",
  coiExpiry: "",
  agreedAmount: "",
  facilityId: "",
};

export function ContractedCarrierModal({ isOpen, invoiceIds, mode, onClose, onDone }: Props) {
  const [form, setForm] = useState({ ...emptyForm });
  const [driverPhoto, setDriverPhoto] = useState<string | null>(null);
  const [licensePhoto, setLicensePhoto] = useState<string | null>(null);
  const [licenseBackPhoto, setLicenseBackPhoto] = useState<string | null>(null);
  const [coiPhoto, setCoiPhoto] = useState<string | null>(null);
  const [preparing, setPreparing] = useState<
    "driver" | "license" | "licenseBack" | "coi" | null
  >(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultLink, setResultLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Reassign can also hand the pickups back to an employed driver.
  const [target, setTarget] = useState<"carrier" | "employee">("carrier");
  const [drivers, setDrivers] = useState<DriverOption[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState("");
  // Saved drop-off facilities the run can be assigned to (required for a carrier).
  const [facilities, setFacilities] = useState<
    Array<{ id: string; name: string; address: string }>
  >([]);

  useEffect(() => {
    if (!isOpen) return;
    setForm({ ...emptyForm });
    setDriverPhoto(null);
    setLicensePhoto(null);
    setLicenseBackPhoto(null);
    setCoiPhoto(null);
    setError(null);
    setResultLink(null);
    setCopied(false);
    setTarget("carrier");
    setSelectedStaffId("");
    listActiveDropoffFacilities()
      .then(setFacilities)
      .catch(() => setFacilities([]));
    if (mode === "reassign") {
      getAvailableDrivers()
        .then(setDrivers)
        .catch(() => setDrivers([]));
    }
  }, [isOpen, mode]);

  if (!isOpen) return null;

  const set = (k: keyof typeof emptyForm, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const pickPhoto =
    (which: "driver" | "license" | "licenseBack" | "coi", maxDim: number) =>
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      setError(null);
      setPreparing(which);
      try {
        const data = await compressImage(file, maxDim);
        if (which === "driver") setDriverPhoto(data);
        else if (which === "license") setLicensePhoto(data);
        else if (which === "licenseBack") setLicenseBackPhoto(data);
        else setCoiPhoto(data);
      } catch {
        setError("Couldn't process that image. Please try another.");
      } finally {
        setPreparing(null);
      }
    };

  const handleSubmit = async () => {
    setError(null);

    // Employed-driver reassignment: just a driver pick.
    if (mode === "reassign" && target === "employee") {
      if (!selectedStaffId) {
        setError("Select a driver.");
        return;
      }
      setSubmitting(true);
      const res = await reassignCarrierDispatch(invoiceIds, {
        kind: "employee",
        staffId: selectedStaffId,
      });
      setSubmitting(false);
      if (!res.success) {
        setError(res.error || "Failed to reassign.");
        return;
      }
      onDone();
      onClose();
      return;
    }

    // Contracted-carrier dispatch / reassignment.
    if (!form.driverName.trim() || !form.driverPhone.trim() || !form.driverEmail.trim()) {
      setError("Driver name, phone, and email are required.");
      return;
    }
    if (!form.plate.trim()) {
      setError("Truck plate is required.");
      return;
    }
    if (!driverPhoto) {
      setError("A driver photo is required — the customer uses it to confirm the right person.");
      return;
    }
    if (!form.facilityId) {
      setError(
        facilities.length === 0
          ? "Add a drop-off facility in Settings → Contracted Carriers before dispatching."
          : "Select a drop-off facility for this run.",
      );
      return;
    }

    const details: CarrierDetailsInput = {
      carrierCompany: form.carrierCompany.trim(),
      driverName: form.driverName.trim(),
      driverPhone: form.driverPhone.trim(),
      driverEmail: form.driverEmail.trim(),
      truckMake: form.truckMake.trim(),
      truckModel: form.truckModel.trim(),
      truckColor: form.truckColor.trim(),
      plate: form.plate.trim(),
      vin: form.vin.trim(),
      mcDotNumber: form.mcDotNumber.trim(),
      driverPhoto,
      driverLicense: licensePhoto ?? "",
      driverLicenseBack: licenseBackPhoto ?? "",
      coiPhoto: coiPhoto ?? "",
      coiInsurer: form.coiInsurer.trim(),
      coiPolicyNumber: form.coiPolicyNumber.trim(),
      coiExpiry: form.coiExpiry.trim(),
      agreedAmount: form.agreedAmount.trim() === "" ? null : Number(form.agreedAmount),
      facilityId: form.facilityId,
    };

    setSubmitting(true);
    const res =
      mode === "dispatch"
        ? await dispatchContractedCarrier(invoiceIds, details)
        : await reassignCarrierDispatch(invoiceIds, { kind: "carrier", details });
    setSubmitting(false);

    if (!res.success) {
      setError(res.error || "Failed to dispatch.");
      return;
    }
    onDone();
    if (res.link) {
      setResultLink(res.link); // keep open so the admin can copy / share the link
    } else {
      onClose();
    }
  };

  const copyLink = async () => {
    if (!resultLink) return;
    try {
      await navigator.clipboard.writeText(resultLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked — the link is visible to select manually */
    }
  };

  const title =
    mode === "dispatch" ? "Dispatch to contracted carrier" : "Change carrier / driver";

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
      onClick={submitting ? undefined : onClose}
    >
      <div
        style={{
          backgroundColor: "white",
          borderRadius: "10px",
          padding: "1.5rem",
          width: "560px",
          maxWidth: "95vw",
          maxHeight: "90vh",
          overflowY: "auto",
          boxShadow: "0 10px 25px rgba(0,0,0,0.15)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ fontSize: "1.15rem", fontWeight: 600, margin: "0 0 0.25rem" }}>{title}</h2>
        <p style={{ fontSize: "0.85rem", color: "#6b7280", margin: "0 0 1rem" }}>
          {invoiceIds.length === 1
            ? "1 pickup in this run."
            : `${invoiceIds.length} pickups in this run.`}
        </p>

        {resultLink ? (
          <div>
            <div
              style={{
                background: "#f0fdf4",
                border: "1px solid #bbf7d0",
                borderRadius: 8,
                padding: "0.75rem 1rem",
                color: "#15803d",
                fontSize: "0.9rem",
                marginBottom: "0.75rem",
              }}
            >
              Dispatched. The driver was emailed an Accept/Decline link and a one-time code. The
              customer was notified. You can also share the link directly:
            </div>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <input readOnly value={resultLink} style={inputStyle} onFocus={(e) => e.target.select()} />
              <button
                onClick={copyLink}
                style={{
                  padding: "0.5rem 0.9rem",
                  borderRadius: 6,
                  border: "none",
                  background: "#2563eb",
                  color: "white",
                  fontWeight: 600,
                  fontSize: "0.85rem",
                  whiteSpace: "nowrap",
                  cursor: "pointer",
                }}
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "1rem" }}>
              <button
                onClick={onClose}
                style={{
                  padding: "0.5rem 1.1rem",
                  borderRadius: 6,
                  border: "none",
                  background: "#2563eb",
                  color: "white",
                  fontWeight: 600,
                  fontSize: "0.875rem",
                  cursor: "pointer",
                }}
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            {mode === "reassign" && (
              <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
                {(["carrier", "employee"] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      setTarget(t);
                      setError(null);
                    }}
                    style={{
                      flex: 1,
                      padding: "0.5rem",
                      borderRadius: 6,
                      border: target === t ? "2px solid #2563eb" : "1px solid #d1d5db",
                      background: target === t ? "#eff6ff" : "white",
                      color: target === t ? "#2563eb" : "#374151",
                      fontWeight: 600,
                      fontSize: "0.85rem",
                      cursor: "pointer",
                    }}
                  >
                    {t === "carrier" ? "New contracted carrier" : "Employed driver"}
                  </button>
                ))}
              </div>
            )}

            {mode === "reassign" && target === "employee" ? (
              <div style={{ marginBottom: "0.75rem" }}>
                <label style={labelStyle}>Pickup driver</label>
                <select
                  value={selectedStaffId}
                  onChange={(e) => setSelectedStaffId(e.target.value)}
                  style={inputStyle}
                >
                  <option value="" disabled>
                    Select a driver
                  </option>
                  {drivers.map((d) => (
                    <option key={d.staffId} value={d.staffId}>
                      {d.name} ({d.staffId}){d.phone ? ` — ${d.phone}` : ""}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <>
                <div style={{ marginBottom: "0.75rem" }}>
                  <label style={labelStyle}>Drop-off facility *</label>
                  {facilities.length === 0 ? (
                    <div style={{ fontSize: "0.82rem", color: "#b45309", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 6, padding: "0.5rem 0.7rem" }}>
                      No drop-off facilities configured yet. Add one in Settings → Contracted
                      Carriers before dispatching a run.
                    </div>
                  ) : (
                    <select
                      style={inputStyle}
                      value={form.facilityId}
                      onChange={(e) => set("facilityId", e.target.value)}
                    >
                      <option value="" disabled>
                        Select a facility
                      </option>
                      {facilities.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                          {f.address ? ` — ${f.address}` : ""}
                        </option>
                      ))}
                    </select>
                  )}
                  <p style={{ fontSize: "0.75rem", color: "#94a3b8", margin: "0.25rem 0 0" }}>
                    Where the carrier must deliver the collected run.
                  </p>
                </div>

                <div style={{ display: "flex", gap: "0.75rem", marginBottom: "0.75rem" }}>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>Carrier company (optional)</label>
                    <input
                      style={inputStyle}
                      value={form.carrierCompany}
                      onChange={(e) => set("carrierCompany", e.target.value)}
                      placeholder="e.g. Accra Freight Movers"
                    />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>MC/DOT number (optional)</label>
                    <input
                      style={inputStyle}
                      value={form.mcDotNumber}
                      onChange={(e) => set("mcDotNumber", e.target.value)}
                      placeholder="e.g. MC-123456 / DOT-7654321"
                    />
                  </div>
                </div>

                <div style={{ display: "flex", gap: "0.75rem", marginBottom: "0.75rem" }}>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>Driver name *</label>
                    <input
                      style={inputStyle}
                      name="carrierDriverName"
                      autoComplete="off"
                      value={form.driverName}
                      onChange={(e) => set("driverName", e.target.value)}
                    />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>Driver phone *</label>
                    <input
                      style={inputStyle}
                      name="carrierDriverPhone"
                      autoComplete="off"
                      inputMode="tel"
                      value={form.driverPhone}
                      onChange={(e) => set("driverPhone", e.target.value)}
                    />
                  </div>
                </div>

                <div style={{ marginBottom: "0.75rem" }}>
                  <label style={labelStyle}>Driver email * (the secure link + code go here)</label>
                  <input
                    style={inputStyle}
                    type="email"
                    name="carrierDriverEmail"
                    autoComplete="off"
                    value={form.driverEmail}
                    onChange={(e) => set("driverEmail", e.target.value)}
                  />
                </div>

                <div style={{ display: "flex", gap: "0.75rem", marginBottom: "0.75rem" }}>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>Truck make</label>
                    <input style={inputStyle} value={form.truckMake} onChange={(e) => set("truckMake", e.target.value)} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>Model</label>
                    <input style={inputStyle} value={form.truckModel} onChange={(e) => set("truckModel", e.target.value)} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>Color</label>
                    <input style={inputStyle} value={form.truckColor} onChange={(e) => set("truckColor", e.target.value)} />
                  </div>
                </div>

                <div style={{ display: "flex", gap: "0.75rem", marginBottom: "0.75rem" }}>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>Plate *</label>
                    <input style={inputStyle} value={form.plate} onChange={(e) => set("plate", e.target.value)} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>VIN (optional)</label>
                    <input style={inputStyle} value={form.vin} onChange={(e) => set("vin", e.target.value)} />
                  </div>
                </div>

                {/* Driver photo (required) + COI (optional) */}
                <div style={{ display: "flex", gap: "0.75rem", marginBottom: "0.75rem" }}>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>Driver photo *</label>
                    {driverPhoto ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={driverPhoto}
                        alt="Driver"
                        style={{ width: "100%", height: 120, objectFit: "cover", borderRadius: 8, border: "1px solid #e2e8f0" }}
                      />
                    ) : (
                      <label style={{ ...inputStyle, display: "block", textAlign: "center", color: "#64748b", cursor: "pointer", padding: "1.5rem 0.5rem" }}>
                        {preparing === "driver" ? "Preparing…" : "Add driver photo"}
                        <input type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={pickPhoto("driver", 512)} />
                      </label>
                    )}
                    {driverPhoto && (
                      <label style={{ display: "inline-block", marginTop: 4, fontSize: "0.78rem", color: "#2563eb", cursor: "pointer" }}>
                        Replace
                        <input type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={pickPhoto("driver", 512)} />
                      </label>
                    )}
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>Certificate of insurance (COI)</label>
                    {coiPhoto ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={coiPhoto}
                        alt="COI"
                        style={{ width: "100%", height: 120, objectFit: "cover", borderRadius: 8, border: "1px solid #e2e8f0" }}
                      />
                    ) : (
                      <label style={{ ...inputStyle, display: "block", textAlign: "center", color: "#64748b", cursor: "pointer", padding: "1.5rem 0.5rem" }}>
                        {preparing === "coi" ? "Preparing…" : "Upload COI"}
                        <input type="file" accept="image/*" style={{ display: "none" }} onChange={pickPhoto("coi", 1600)} />
                      </label>
                    )}
                    {coiPhoto && (
                      <label style={{ display: "inline-block", marginTop: 4, fontSize: "0.78rem", color: "#2563eb", cursor: "pointer" }}>
                        Replace
                        <input type="file" accept="image/*" style={{ display: "none" }} onChange={pickPhoto("coi", 1600)} />
                      </label>
                    )}
                  </div>
                </div>

                {/* Driver's licence photos on file — front + back (both optional) */}
                <label style={labelStyle}>Driver&apos;s license photos</label>
                <div style={{ display: "flex", gap: "0.75rem", marginBottom: "0.35rem" }}>
                  <div style={{ flex: 1 }}>
                    {licensePhoto ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={licensePhoto}
                        alt="Driver's license front"
                        style={{ width: "100%", height: 120, objectFit: "cover", borderRadius: 8, border: "1px solid #e2e8f0" }}
                      />
                    ) : (
                      <label style={{ ...inputStyle, display: "block", textAlign: "center", color: "#64748b", cursor: "pointer", padding: "1.5rem 0.5rem" }}>
                        {preparing === "license" ? "Preparing…" : "Upload front"}
                        <input type="file" accept="image/*" style={{ display: "none" }} onChange={pickPhoto("license", 1600)} />
                      </label>
                    )}
                    {licensePhoto && (
                      <label style={{ display: "inline-block", marginTop: 4, fontSize: "0.78rem", color: "#2563eb", cursor: "pointer" }}>
                        Replace front
                        <input type="file" accept="image/*" style={{ display: "none" }} onChange={pickPhoto("license", 1600)} />
                      </label>
                    )}
                  </div>
                  <div style={{ flex: 1 }}>
                    {licenseBackPhoto ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={licenseBackPhoto}
                        alt="Driver's license back"
                        style={{ width: "100%", height: 120, objectFit: "cover", borderRadius: 8, border: "1px solid #e2e8f0" }}
                      />
                    ) : (
                      <label style={{ ...inputStyle, display: "block", textAlign: "center", color: "#64748b", cursor: "pointer", padding: "1.5rem 0.5rem" }}>
                        {preparing === "licenseBack" ? "Preparing…" : "Upload back"}
                        <input type="file" accept="image/*" style={{ display: "none" }} onChange={pickPhoto("licenseBack", 1600)} />
                      </label>
                    )}
                    {licenseBackPhoto && (
                      <label style={{ display: "inline-block", marginTop: 4, fontSize: "0.78rem", color: "#2563eb", cursor: "pointer" }}>
                        Replace back
                        <input type="file" accept="image/*" style={{ display: "none" }} onChange={pickPhoto("licenseBack", 1600)} />
                      </label>
                    )}
                  </div>
                </div>
                <p style={{ fontSize: "0.75rem", color: "#94a3b8", margin: "0 0 0.75rem" }}>
                  Front and back of the driver&apos;s licence (optional). The driver also takes a live
                  selfie and licence photo on the pickup link; these are the reference to match against.
                </p>

                <div style={{ display: "flex", gap: "0.75rem", marginBottom: "0.75rem" }}>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>COI insurer</label>
                    <input style={inputStyle} value={form.coiInsurer} onChange={(e) => set("coiInsurer", e.target.value)} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>Policy #</label>
                    <input style={inputStyle} value={form.coiPolicyNumber} onChange={(e) => set("coiPolicyNumber", e.target.value)} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={labelStyle}>COI expiry</label>
                    <input style={inputStyle} type="date" value={form.coiExpiry} onChange={(e) => set("coiExpiry", e.target.value)} />
                  </div>
                </div>

                <div style={{ marginBottom: "0.75rem" }}>
                  <label style={labelStyle}>Agreed payout (USD)</label>
                  <input
                    style={inputStyle}
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.agreedAmount}
                    onChange={(e) => set("agreedAmount", e.target.value)}
                    placeholder="e.g. 120.00"
                  />
                  <p style={{ fontSize: "0.75rem", color: "#94a3b8", margin: "0.25rem 0 0" }}>
                    Shown to the driver on the agreement they accept.
                  </p>
                </div>
              </>
            )}

            {error && (
              <div style={{ fontSize: "0.85rem", color: "#b91c1c", marginBottom: "0.75rem" }}>{error}</div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "0.5rem" }}>
              <button
                onClick={onClose}
                disabled={submitting}
                style={{
                  padding: "0.5rem 1rem",
                  borderRadius: 6,
                  border: "1px solid #d1d5db",
                  background: "white",
                  fontSize: "0.875rem",
                  fontWeight: 500,
                  cursor: submitting ? "not-allowed" : "pointer",
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleSubmit}
                disabled={submitting || preparing !== null}
                style={{
                  padding: "0.5rem 1.1rem",
                  borderRadius: 6,
                  border: "none",
                  background: submitting ? "#93c5fd" : "#2563eb",
                  color: "white",
                  fontSize: "0.875rem",
                  fontWeight: 600,
                  cursor: submitting ? "not-allowed" : "pointer",
                }}
              >
                {submitting
                  ? "Working…"
                  : mode === "dispatch"
                    ? "Dispatch carrier"
                    : "Save change"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
