"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  getCarrierRunState,
  requestCarrierOtp,
  verifyCarrierOtp,
  respondToAgreement,
  submitCarrierIdentity,
  collectCarrierPickup,
  confirmCarrierDelivery,
  type CarrierRunState,
} from "../../actions/carrier-link";
import styles from "./CarrierLink.module.css";

type Geo = { lat?: number; lng?: number; locationDenied?: boolean };
async function captureGeo(): Promise<Geo> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return { locationDenied: true };
  }
  return new Promise<Geo>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve({ locationDenied: true }),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 10000 },
    );
  });
}

// Any thrown error from a server action here is a transport/connection failure
// (app-level problems come back as { ok:false }). Show one friendly, reassuring
// message and let the driver retry — nothing is lost; progress is stored
// server-side and this device stays signed in until the run expires.
const OFFLINE_MSG =
  "Connection lost. Check your signal and try again — your progress is saved.";

const BRAND = "#2e63af";
const primaryBtn = (disabled: boolean): React.CSSProperties => ({
  width: "100%",
  padding: "0.8rem",
  borderRadius: 9,
  border: "none",
  background: disabled ? "#93c5fd" : BRAND,
  color: "white",
  fontWeight: 700,
  fontSize: "1rem",
  cursor: disabled ? "not-allowed" : "pointer",
});

export function CarrierLinkClient({ token, declineHint }: { token: string; declineHint: boolean }) {
  const [state, setState] = useState<CarrierRunState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);

  // otp (the code arrives in the assignment email; "Resend code" refreshes it)
  const [code, setCode] = useState("");
  // identity (enrolment)
  const [selfie, setSelfie] = useState<string | null>(null);
  const [license, setLicense] = useState<string | null>(null);
  // collect flow — confirm items, then a fresh arrival selfie that's face-matched
  const [confirmPickup, setConfirmPickup] = useState<
    NonNullable<CarrierRunState["pickups"]>[number] | null
  >(null);
  const [collectPhase, setCollectPhase] = useState<"items" | "selfie">("items");
  const [arrivalSelfie, setArrivalSelfie] = useState<string | null>(null);
  const [faceError, setFaceError] = useState<string | null>(null);
  // dropoff — a required POD photo at the facility, then confirm delivery
  const [dropoffPod, setDropoffPod] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const s = await getCarrierRunState(token);
    setState(s);
    return s;
  }, [token]);

  // Initial load / retry. A thrown error here means we couldn't reach the server
  // (offline / dead zone): show a Retry instead of a stuck "Loading…" forever.
  const loadState = useCallback(async () => {
    setLoadError(false);
    try {
      await refresh();
    } catch {
      setLoadError(true);
    }
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await refresh();
      } catch {
        if (!cancelled) setLoadError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  // Auto-recover the initial load the moment the device is back online.
  useEffect(() => {
    function onOnline() {
      if (!state || loadError) loadState();
    }
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [state, loadError, loadState]);

  // The code ships inside the assignment email (one email), so there's no
  // auto-send on landing. This only fires if the driver taps "Resend code".
  async function sendOtp() {
    setBusy(true);
    setError(null);
    try {
      const r = await requestCarrierOtp(token);
      if (!r.ok) {
        setError(r.error || "Couldn't send the code.");
        return;
      }
      setNotice(`We sent a fresh 6-digit code to ${r.emailMasked ?? "your email"}.`);
    } catch {
      setError(OFFLINE_MSG);
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp() {
    setBusy(true);
    setError(null);
    try {
      const r = await verifyCarrierOtp(token, code);
      if (!r.ok) {
        setError(r.error || "Invalid code.");
        return;
      }
      setNotice(null);
      setCode("");
      await refresh();
    } catch {
      setError(OFFLINE_MSG);
    } finally {
      setBusy(false);
    }
  }

  async function respond(decision: "accept" | "decline") {
    setBusy(true);
    setError(null);
    try {
      const r = await respondToAgreement(token, decision);
      if (!r.ok) {
        setError(r.error || "Couldn't record your response.");
        return;
      }
      await refresh();
    } catch {
      setError(OFFLINE_MSG);
    } finally {
      setBusy(false);
    }
  }

  async function submitIdentity() {
    if (!selfie || !license) {
      setError("Add both a selfie and a photo of your driver's license.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const geo = await captureGeo();
      const r = await submitCarrierIdentity(token, { selfie, license, ...geo });
      if (!r.ok) {
        setError(r.error || "Couldn't save your verification.");
        return;
      }
      setSelfie(null);
      setLicense(null);
      await refresh();
    } catch {
      setError(OFFLINE_MSG);
    } finally {
      setBusy(false);
    }
  }

  function openCollect(p: NonNullable<CarrierRunState["pickups"]>[number]) {
    setConfirmPickup(p);
    setCollectPhase("items");
    setArrivalSelfie(null);
    setFaceError(null);
    setError(null);
  }

  function closeCollect() {
    setConfirmPickup(null);
    setCollectPhase("items");
    setArrivalSelfie(null);
    setFaceError(null);
  }

  // Driver confirmed the items and took the arrival selfie — run the collect.
  // The server face-matches the selfie to the enrolment photo before collecting.
  async function doCollect() {
    if (!confirmPickup || !arrivalSelfie) return;
    const id = confirmPickup.id;
    setBusy(true);
    setError(null);
    setFaceError(null);
    try {
      const geo = await captureGeo();
      const r = await collectCarrierPickup(token, id, { selfie: arrivalSelfie, ...geo });
      if (r.ok) {
        closeCollect();
        await refresh();
        return;
      }
      if (r.held) {
        closeCollect();
        setNotice(
          "We couldn't confirm it's you, so your dispatcher has been asked to approve this pickup. You'll be able to collect once they do.",
        );
        await refresh();
        return;
      }
      if (r.retry) {
        setArrivalSelfie(null);
        const left = r.attemptsLeft ?? 0;
        setFaceError(
          `We couldn't confirm it's you. Face the camera in good light, remove any hat or sunglasses, and try again.${
            left ? ` ${left} ${left === 1 ? "try" : "tries"} left.` : ""
          }`,
        );
        return;
      }
      setError(r.error || "Couldn't record the collection.");
    } catch {
      setError(OFFLINE_MSG);
    } finally {
      setBusy(false);
    }
  }

  // "Check again" on a held pickup — reloads to see if an admin has approved it.
  async function checkAgain() {
    setBusy(true);
    setError(null);
    try {
      await refresh();
    } catch {
      setError(OFFLINE_MSG);
    } finally {
      setBusy(false);
    }
  }

  // Deliver the collected run to the facility: capture a required POD photo and
  // confirm. This is a claim — the run completes when an admin confirms receipt.
  async function deliverRun() {
    if (!dropoffPod) {
      setError("Take a photo of the delivered packages at the facility.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const geo = await captureGeo();
      const r = await confirmCarrierDelivery(token, { pod: dropoffPod, ...geo });
      if (!r.ok) {
        setError(r.error || "Couldn't record the delivery.");
        return;
      }
      setDropoffPod(null);
      await refresh();
    } catch {
      setError(OFFLINE_MSG);
    } finally {
      setBusy(false);
    }
  }

  // ── render ──────────────────────────────────────────────────────────────
  if (!state) {
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          <div style={{ color: BRAND, fontWeight: 800, fontSize: "1.1rem" }}>Ankrah F&amp;L</div>
          <div style={{ color: "#64748b", fontSize: "0.85rem", marginBottom: "1rem" }}>Secure pickup run</div>
          {loadError ? (
            <>
              <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 8, padding: "0.6rem 0.8rem", fontSize: "0.9rem", marginBottom: "0.8rem" }}>
                {OFFLINE_MSG}
              </div>
              <button style={primaryBtn(false)} onClick={loadState}>
                Retry
              </button>
            </>
          ) : (
            <p style={{ color: "#64748b" }}>Loading…</p>
          )}
        </div>
      </div>
    );
  }

  const banner = (
    <>
      {error && (
        <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 8, padding: "0.6rem 0.8rem", fontSize: "0.9rem", margin: "0 0 0.8rem" }}>
          {error}
        </div>
      )}
      {notice && !error && (
        <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", color: "#1d4ed8", borderRadius: 8, padding: "0.6rem 0.8rem", fontSize: "0.9rem", margin: "0 0 0.8rem" }}>
          {notice}
        </div>
      )}
    </>
  );

  const header = (
    <div style={{ marginBottom: "1rem" }}>
      <div style={{ color: BRAND, fontWeight: 800, fontSize: "1.1rem" }}>Ankrah F&amp;L</div>
      <div style={{ color: "#64748b", fontSize: "0.85rem" }}>Secure pickup run</div>
    </div>
  );

  if (state.step === "dead") {
    const msg: Record<string, string> = {
      invalid: "This link isn't valid.",
      expired: "This link has expired. Please contact Ankrah F&L.",
      revoked: "This assignment has been reassigned and is no longer active.",
      declined: "This assignment was declined.",
      completed: "This run is complete. Thank you!",
      delivered:
        "Delivered — thank you! The facility will confirm receipt of the items. Nothing more is needed from you.",
    };
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          {header}
          <p style={{ color: "#334155" }}>{msg[state.deadReason ?? "invalid"]}</p>
        </div>
      </div>
    );
  }

  if (state.step === "otp") {
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          {header}
          {banner}
          <h2 style={{ fontSize: "1.1rem", margin: "0 0 0.3rem" }}>Verify it&apos;s you</h2>
          <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1rem" }}>
            Enter the 6-digit code from your assignment email (sent to {state.emailMasked}).
          </p>
          <input
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            placeholder="000000"
            style={{ width: "100%", padding: "0.8rem", fontSize: "1.5rem", letterSpacing: "0.5rem", textAlign: "center", borderRadius: 9, border: "1px solid #cbd5e1", marginBottom: "0.8rem", boxSizing: "border-box" }}
          />
          <button style={primaryBtn(busy || code.length !== 6)} disabled={busy || code.length !== 6} onClick={verifyOtp}>
            {busy ? "Checking…" : "Verify"}
          </button>
          <button
            onClick={sendOtp}
            disabled={busy}
            style={{ width: "100%", marginTop: "0.6rem", background: "none", border: "none", color: BRAND, fontWeight: 600, cursor: "pointer", fontSize: "0.9rem" }}
          >
            {busy ? "Sending…" : "Resend code"}
          </button>
        </div>
      </div>
    );
  }

  if (state.step === "agreement") {
    const amt = state.agreement?.amount;
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          {header}
          {banner}
          <h2 style={{ fontSize: "1.1rem", margin: "0 0 0.3rem" }}>Hi {state.driverName}</h2>
          <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 0.8rem" }}>
            {state.summary?.count ?? 0} pickup{(state.summary?.count ?? 0) === 1 ? "" : "s"}
            {state.summary && state.summary.areas.length ? ` in ${state.summary.areas.join(", ")}` : ""}. Addresses appear after you accept and verify.
          </p>
          {declineHint && (
            <p style={{ color: "#9a3412", fontSize: "0.85rem", margin: "0 0 0.8rem" }}>
              You can decline below if you can&apos;t take this run.
            </p>
          )}
          <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: "0.9rem", marginBottom: "0.9rem" }}>
            <div style={{ fontWeight: 700, marginBottom: "0.3rem" }}>Agreed payment</div>
            <div style={{ fontSize: "1.4rem", fontWeight: 800, color: BRAND }}>
              {amt == null ? "As agreed" : `$${amt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </div>
          </div>
          <div style={{ maxHeight: 260, overflowY: "auto", whiteSpace: "pre-wrap", fontSize: "0.85rem", color: "#334155", background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, padding: "0.9rem", marginBottom: "1rem" }}>
            {state.agreement?.text}
          </div>
          <button style={primaryBtn(busy)} disabled={busy} onClick={() => respond("accept")}>
            {busy ? "Working…" : "Accept assignment"}
          </button>
          <button
            onClick={() => respond("decline")}
            disabled={busy}
            style={{ width: "100%", marginTop: "0.6rem", background: "white", border: "1px solid #fecaca", color: "#b91c1c", fontWeight: 700, cursor: "pointer", fontSize: "0.95rem", padding: "0.7rem", borderRadius: 9 }}
          >
            Decline
          </button>
        </div>
      </div>
    );
  }

  if (state.step === "identity") {
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          {header}
          {banner}
          <h2 style={{ fontSize: "1.1rem", margin: "0 0 0.3rem" }}>Verify your identity</h2>
          <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1rem" }}>
            Record a live selfie — you&apos;ll be guided to turn your head left and right — and
            photograph your driver&apos;s license. Both use your camera; done once for the run.
          </p>

          <LiveCapture mode="selfie" label="Live selfie" value={selfie} onCapture={setSelfie} onClear={() => setSelfie(null)} />
          <LiveCapture mode="document" label="Driver's license" value={license} onCapture={setLicense} onClear={() => setLicense(null)} />

          <button style={{ ...primaryBtn(busy || !selfie || !license), marginTop: "0.4rem" }} disabled={busy || !selfie || !license} onClick={submitIdentity}>
            {busy ? "Saving…" : "Continue"}
          </button>
          <p style={{ color: "#94a3b8", fontSize: "0.78rem", marginTop: "0.6rem" }}>
            We&apos;ll ask for your location when you continue, to confirm pickups.
          </p>
        </div>
      </div>
    );
  }

  if (state.step === "dropoff") {
    const facilityName = state.dropoff?.name ?? "the Ankrah F&L facility";
    const facilityAddress = state.dropoff?.address ?? "";
    const mapsUrl = facilityAddress
      ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(facilityAddress)}`
      : null;
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          {header}
          {banner}
          <h2 style={{ fontSize: "1.1rem", margin: "0 0 0.3rem" }}>Deliver the run</h2>
          <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1rem" }}>
            All pickups are collected. Deliver everything to the facility below, then take a
            photo of the packages at drop-off to confirm delivery.
          </p>

          <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: "0.9rem", marginBottom: "0.9rem" }}>
            <div style={{ fontWeight: 700, color: "#0f172a" }}>{facilityName}</div>
            <div style={{ color: "#64748b", fontSize: "0.9rem", marginTop: "0.2rem" }}>
              {facilityAddress || "Address provided by your dispatcher."}
            </div>
            {mapsUrl && (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noreferrer"
                style={{ display: "inline-flex", marginTop: "0.7rem", padding: "0.6rem 0.9rem", borderRadius: 8, background: "#f1f5f9", color: "#334155", fontWeight: 600, textDecoration: "none", fontSize: "0.9rem" }}
              >
                Navigate to facility
              </a>
            )}
          </div>

          <LiveCapture
            mode="document"
            label="Proof of delivery (packages at the facility)"
            value={dropoffPod}
            onCapture={setDropoffPod}
            onClear={() => setDropoffPod(null)}
          />

          <button
            style={{ ...primaryBtn(busy || !dropoffPod), marginTop: "0.4rem" }}
            disabled={busy || !dropoffPod}
            onClick={deliverRun}
          >
            {busy ? "Submitting…" : "Confirm delivery"}
          </button>
          <p style={{ color: "#94a3b8", fontSize: "0.78rem", marginTop: "0.6rem" }}>
            The facility will confirm the items received. Your payment is cleared after that check.
          </p>
        </div>
      </div>
    );
  }

  // step === "run"
  const pickups = state.pickups ?? [];
  const pending = pickups.filter((p) => p.status === "Pending Pickup");
  const done = pickups.filter((p) => p.status !== "Pending Pickup");

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        {header}
        {banner}
        <h2 style={{ fontSize: "1.1rem", margin: "0 0 0.3rem" }}>Your pickups</h2>
        <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1rem" }}>
          {pending.length} to collect{done.length ? ` · ${done.length} done` : ""}.
        </p>

        {pending.map((p) => (
          <PickupCard key={p.id} p={p} busy={busy} onCollect={() => openCollect(p)} onCheckAgain={checkAgain} />
        ))}

        {done.map((p) => (
          <PickupCard key={p.id} p={p} busy={busy} done />
        ))}

        {pickups.length === 0 && <p style={{ color: "#64748b" }}>No pickups on this run.</p>}
      </div>

      {confirmPickup && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => !busy && closeCollect()}
          style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem", zIndex: 50 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: "#fff", borderRadius: 14, padding: "1.1rem", width: "100%", maxWidth: 440, boxShadow: "0 12px 40px rgba(0,0,0,0.25)", maxHeight: "85vh", overflowY: "auto" }}
          >
            {collectPhase === "items" ? (
              <>
                <h3 style={{ margin: "0 0 0.25rem", fontSize: "1.05rem" }}>
                  Confirm pickup · {confirmPickup.invoiceNumber}
                </h3>
                <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 0.8rem" }}>
                  Confirm you have received <strong>every</strong> item below
                  {confirmPickup.consignerName ? ` from ${confirmPickup.consignerName}` : ""}. Only
                  collect once you physically have them all.
                </p>
                <ul style={{ margin: "0 0 1rem", paddingLeft: "1.2rem", color: "#334155", fontSize: "0.92rem" }}>
                  {confirmPickup.items.length === 0 ? (
                    <li>No items listed for this pickup.</li>
                  ) : (
                    confirmPickup.items.map((it, i) => (
                      <li key={i} style={{ marginBottom: "0.3rem" }}>
                        {it.itemType} · qty {it.quantity}
                      </li>
                    ))
                  )}
                </ul>
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <button
                    onClick={closeCollect}
                    disabled={busy}
                    style={{ flex: 1, padding: "0.8rem", minHeight: 44, borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontWeight: 600, fontSize: "0.9rem", cursor: busy ? "not-allowed" : "pointer" }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      setFaceError(null);
                      setArrivalSelfie(null);
                      setCollectPhase("selfie");
                    }}
                    disabled={busy}
                    style={{ flex: 2, padding: "0.8rem", minHeight: 44, borderRadius: 8, border: "none", background: busy ? "#93c5fd" : BRAND, color: "#fff", fontWeight: 700, fontSize: "0.9rem", cursor: busy ? "not-allowed" : "pointer" }}
                  >
                    I have all items — Continue
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 style={{ margin: "0 0 0.25rem", fontSize: "1.05rem" }}>Confirm it&apos;s you</h3>
                <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 0.8rem" }}>
                  Take a quick selfie at this address. We match it to your first selfie before
                  collecting pickup {confirmPickup.invoiceNumber}.
                </p>
                {faceError && (
                  <div style={{ background: "#fffbeb", border: "1px solid #fde68a", color: "#b45309", borderRadius: 8, padding: "0.6rem 0.8rem", fontSize: "0.86rem", margin: "0 0 0.8rem" }}>
                    {faceError}
                  </div>
                )}
                <LiveCapture mode="selfie" label="Live selfie" value={arrivalSelfie} onCapture={setArrivalSelfie} onClear={() => setArrivalSelfie(null)} />
                <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.4rem" }}>
                  <button
                    onClick={() => {
                      setCollectPhase("items");
                      setArrivalSelfie(null);
                      setFaceError(null);
                    }}
                    disabled={busy}
                    style={{ flex: 1, padding: "0.8rem", minHeight: 44, borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontWeight: 600, fontSize: "0.9rem", cursor: busy ? "not-allowed" : "pointer" }}
                  >
                    Back
                  </button>
                  <button
                    onClick={doCollect}
                    disabled={busy || !arrivalSelfie}
                    style={{ flex: 2, padding: "0.8rem", minHeight: 44, borderRadius: 8, border: "none", background: busy || !arrivalSelfie ? "#93c5fd" : BRAND, color: "#fff", fontWeight: 700, fontSize: "0.9rem", cursor: busy || !arrivalSelfie ? "not-allowed" : "pointer" }}
                  >
                    {busy ? "Verifying…" : "Verify & Collect"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Live camera capture (no file upload) ─────────────────────────────────────
// Camera-only (getUserMedia) for BOTH the selfie and the licence — there is
// deliberately no file input, so a saved image can't be substituted. The selfie
// guides the driver through three angles (centre, left, right) composed into one
// image, which also acts as a simple liveness check; the licence is a single
// rear-camera frame (not mirrored, so the text stays readable). Visual match
// only, no biometric API. Requires a secure context — fine on https / localhost.
type CaptureMode = "selfie" | "document";

const SELFIE_STEPS = [
  { prompt: "Look straight at the camera", hint: "Face forward in good light." },
  { prompt: "Turn your head to your LEFT", hint: "Keep your face visible, then capture." },
  { prompt: "Turn your head to your RIGHT", hint: "Hold steady, then capture." },
];
const DOC_STEPS = [
  { prompt: "Photograph your driver's license", hint: "Fill the frame; keep it sharp and readable." },
];

function LiveCapture({
  label,
  value,
  onCapture,
  onClear,
  mode,
}: {
  label: string;
  value: string | null;
  onCapture: (dataUrl: string) => void;
  onClear: () => void;
  mode: CaptureMode;
}) {
  const steps = mode === "selfie" ? SELFIE_STEPS : DOC_STEPS;
  const frameWidth = mode === "selfie" ? 320 : 1024;
  const mirror = mode === "selfie";
  const boxAspect = mode === "selfie" ? "1 / 1" : "4 / 3";
  const startLabel = mode === "selfie" ? "📷 Start live selfie" : "📷 Photograph license";
  const retakeLabel = mode === "selfie" ? "Retake live selfie" : "Retake photo";

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [active, setActive] = useState(false);
  const [ready, setReady] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [shots, setShots] = useState<string[]>([]);
  const [camErr, setCamErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [composing, setComposing] = useState(false);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setActive(false);
    setReady(false);
  }, []);

  // Always release the camera when the component goes away.
  useEffect(() => () => stop(), [stop]);

  // Attach the stream once the <video> is in the DOM.
  useEffect(() => {
    if (active && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [active]);

  async function start() {
    setCamErr(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCamErr("This device/browser can't open the camera. Use a phone or a browser that allows camera access.");
      return;
    }
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video:
          mode === "selfie"
            ? { facingMode: "user", width: { ideal: 640 }, height: { ideal: 640 } }
            : { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      setShots([]);
      setStepIdx(0);
      setActive(true);
    } catch {
      setCamErr("Camera access is required for the live selfie. Please allow camera access and try again.");
    } finally {
      setStarting(false);
    }
  }

  async function compose(frames: string[]) {
    setComposing(true);
    try {
      const imgs = await Promise.all(
        frames.map(
          (src) =>
            new Promise<HTMLImageElement>((res, rej) => {
              const i = new Image();
              i.onload = () => res(i);
              i.onerror = () => rej(new Error("decode"));
              i.src = src;
            }),
        ),
      );
      const h = Math.max(...imgs.map((i) => i.height));
      const w = imgs.reduce((a, i) => a + i.width, 0);
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(0, 0, w, h);
        let x = 0;
        for (const i of imgs) {
          ctx.drawImage(i, x, 0);
          x += i.width;
        }
      }
      stop();
      onCapture(c.toDataURL("image/jpeg", mode === "selfie" ? 0.75 : 0.85));
    } catch {
      setCamErr("Couldn't save the selfie. Please retake.");
    } finally {
      setComposing(false);
    }
  }

  function capture() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const w = frameWidth;
    const hh = Math.round((v.videoHeight / v.videoWidth) * w) || w;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = hh;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, w, hh);
    const next = [...shots, c.toDataURL("image/jpeg", mode === "selfie" ? 0.82 : 0.85)];
    setShots(next);
    if (next.length >= steps.length) compose(next);
    else setStepIdx(next.length);
  }

  // Already captured → show the montage with a retake.
  if (value) {
    return (
      <div style={{ marginBottom: "0.9rem" }}>
        <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "#475569", marginBottom: "0.35rem" }}>{label}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt={label} style={{ width: "100%", maxHeight: 180, objectFit: "contain", borderRadius: 10, border: "1px solid #e2e8f0", background: "#0f172a" }} />
          <button
            type="button"
            onClick={() => {
              onClear();
              start();
            }}
            style={{ alignSelf: "flex-start", background: "none", border: "none", color: "#2563eb", fontSize: "0.82rem", fontWeight: 600, cursor: "pointer", padding: 0 }}
          >
            {retakeLabel}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ marginBottom: "0.9rem" }}>
      <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "#475569", marginBottom: "0.35rem" }}>{label}</div>

      {camErr && (
        <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 8, padding: "0.5rem 0.7rem", fontSize: "0.82rem", marginBottom: "0.5rem" }}>
          {camErr}
        </div>
      )}

      {!active ? (
        <button
          type="button"
          onClick={start}
          disabled={starting}
          style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem", width: "100%", padding: "1.2rem", border: "1.5px dashed #cbd5e1", borderRadius: 10, background: "#f8fafc", color: "#475569", fontWeight: 600, cursor: starting ? "wait" : "pointer" }}
        >
          {starting ? "Opening camera…" : startLabel}
        </button>
      ) : (
        <div>
          <div style={{ position: "relative", borderRadius: 10, overflow: "hidden", background: "#0f172a", aspectRatio: boxAspect }}>
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              onPlaying={() => setReady(true)}
              style={{ width: "100%", height: "100%", objectFit: "cover", transform: mirror ? "scaleX(-1)" : "none" }}
            />
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, background: "linear-gradient(transparent, rgba(0,0,0,0.65))", color: "white", padding: "0.8rem 0.7rem 0.6rem" }}>
              <div style={{ fontWeight: 800, fontSize: "0.98rem" }}>
                {steps[stepIdx].prompt}
              </div>
              <div style={{ fontSize: "0.78rem", opacity: 0.9 }}>
                {steps[stepIdx].hint}
                {steps.length > 1 ? ` · Step ${stepIdx + 1} of ${steps.length}` : ""}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
            <button
              type="button"
              onClick={capture}
              disabled={!ready || composing}
              style={{ flex: 1, padding: "0.7rem", borderRadius: 9, border: "none", background: !ready || composing ? "#93c5fd" : BRAND, color: "white", fontWeight: 700, cursor: !ready || composing ? "not-allowed" : "pointer" }}
            >
              {composing ? "Saving…" : !ready ? "Starting…" : steps.length > 1 ? `Capture ${stepIdx + 1}/${steps.length}` : "Capture photo"}
            </button>
            <button
              type="button"
              onClick={stop}
              style={{ padding: "0.7rem 0.9rem", borderRadius: 9, border: "1px solid #cbd5e1", background: "white", color: "#475569", fontWeight: 600, cursor: "pointer" }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function PickupCard({
  p,
  busy,
  onCollect,
  onCheckAgain,
  done,
}: {
  p: NonNullable<CarrierRunState["pickups"]>[number];
  busy: boolean;
  onCollect?: () => void;
  onCheckAgain?: () => void;
  done?: boolean;
}) {
  const address = [p.street, p.city, p.state, p.zip].filter(Boolean).join(", ");
  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
  return (
    <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: "0.9rem", marginBottom: "0.8rem", opacity: done ? 0.7 : 1 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontWeight: 700 }}>{p.invoiceNumber}</span>
        {done && <span style={{ color: "#15803d", fontSize: "0.8rem", fontWeight: 700 }}>✓ {p.status}</span>}
      </div>
      <div style={{ color: "#334155", fontSize: "0.9rem", margin: "0.25rem 0" }}>{p.consignerName}</div>
      <div style={{ color: "#64748b", fontSize: "0.88rem" }}>{address || "Address unavailable"}</div>
      {p.items.length > 0 && (
        <ul style={{ margin: "0.5rem 0 0", paddingLeft: "1.1rem", color: "#475569", fontSize: "0.85rem" }}>
          {p.items.map((it, i) => (
            <li key={i}>
              {it.itemType} · qty {it.quantity}
            </li>
          ))}
        </ul>
      )}
      {!done && p.held && (
        <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 8, padding: "0.6rem 0.8rem", margin: "0.8rem 0 0", fontSize: "0.85rem", color: "#1d4ed8" }}>
          <strong>Sent to your dispatcher for approval.</strong> We couldn&apos;t confirm it&apos;s
          you from your selfie. You&apos;ll be able to collect once they approve — no action needed
          right now.
        </div>
      )}
      {!done && p.overrideReady && (
        <div style={{ background: "#ecfdf5", border: "1px solid #bbf7d0", borderRadius: 8, padding: "0.6rem 0.8rem", margin: "0.8rem 0 0", fontSize: "0.85rem", color: "#15803d" }}>
          <strong>Approved by your dispatcher.</strong> Take a selfie and collect.
        </div>
      )}
      {!done && (
        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.8rem", flexWrap: "wrap" }}>
          <a href={mapsUrl} target="_blank" rel="noreferrer" style={{ flex: 1, textAlign: "center", padding: "0.75rem", minHeight: 44, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 8, background: "#f1f5f9", color: "#334155", fontWeight: 600, textDecoration: "none", fontSize: "0.9rem" }}>
            Navigate
          </a>
          {p.consignerPhone && (
            <a href={`tel:${p.consignerPhone}`} style={{ flex: 1, textAlign: "center", padding: "0.75rem", minHeight: 44, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 8, background: "#f1f5f9", color: "#334155", fontWeight: 600, textDecoration: "none", fontSize: "0.9rem" }}>
              Call
            </a>
          )}
          {p.held && !p.overrideReady ? (
            <button onClick={onCheckAgain} disabled={busy} style={{ flex: 1, padding: "0.75rem", minHeight: 44, borderRadius: 8, border: "1px solid #2e63af", background: "#fff", color: BRAND, fontWeight: 700, cursor: busy ? "not-allowed" : "pointer", fontSize: "0.9rem" }}>
              {busy ? "Checking…" : "Check again"}
            </button>
          ) : (
            <button onClick={onCollect} disabled={busy} style={{ flex: 1, padding: "0.75rem", minHeight: 44, borderRadius: 8, border: "none", background: busy ? "#93c5fd" : BRAND, color: "white", fontWeight: 700, cursor: busy ? "not-allowed" : "pointer", fontSize: "0.9rem" }}>
              Collect
            </button>
          )}
        </div>
      )}
    </div>
  );
}
