"use client";

import React, { useEffect, useMemo, useState } from "react";

// Direct sub-path imports — the pricing route avoids lucide's barrel to dodge a
// Turbopack tree-shaking panic; stay consistent on this page.
import Calculator from "lucide-react/dist/esm/icons/calculator";
import Loader2 from "lucide-react/dist/esm/icons/loader-2";
import Info from "lucide-react/dist/esm/icons/info";

import {
  getOtherItemRates,
  saveOtherItemRates,
  getServiceSplit,
  type OtherItemRates,
  type ServiceSplit,
} from "@/app/actions/settings";

type Category = "box" | "bag" | "furniture";
type Banner = { kind: "ok" | "err"; text: string };

const CATEGORY_LABELS: Record<Category, string> = {
  box: "Boxes & totes",
  bag: "Bags & soft items",
  furniture: "Furniture",
};

const fmtUSD = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);

const round2 = (n: number) => Math.round(n * 100) / 100;

// MUST mirror the PHP engine (api/pickup_pricing.php other_item_charge):
//   cuft = L*W*H/1728;  raw = cuft * rate;
//   rounded = step>0 ? round(raw/step)*step : round to cent;  price = max(min, rounded)
function computePrice(rates: OtherItemRates, cat: Category, l: number, w: number, h: number) {
  const rate = Number(rates[cat]) || 0;
  const step = Number(rates.step) || 0;
  const min = Number(rates.min) || 0;
  const cuft = (l * w * h) / 1728;
  const raw = cuft * rate;
  const rounded = step > 0 ? Math.round(raw / step) * step : round2(raw);
  const price = Math.max(min, rounded);
  return { rate, cuft, raw, price };
}

function splitOf(price: number, split: ServiceSplit) {
  const pickup = round2((price * Number(split.pickup)) / 100);
  const lastmile = round2((price * Number(split.lastmile)) / 100);
  const ocean = round2(price - pickup - lastmile); // remainder — columns sum exactly
  return { pickup, ocean, lastmile };
}

const box: React.CSSProperties = {
  width: "100%",
  padding: "0.5rem 0.65rem",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  fontSize: "0.9rem",
  boxSizing: "border-box",
};
const lbl: React.CSSProperties = { fontSize: "0.78rem", fontWeight: 600, color: "#475569" };
const field: React.CSSProperties = { display: "flex", flexDirection: "column", gap: "0.3rem" };

export default function PriceCalculator() {
  const [rates, setRates] = useState<OtherItemRates | null>(null);
  const [split, setSplit] = useState<ServiceSplit | null>(null);
  const [loading, setLoading] = useState(true);

  // Editable copy of the rates (super-admin only; save is enforced server-side).
  const [draft, setDraft] = useState<OtherItemRates | null>(null);
  const [savingRates, setSavingRates] = useState(false);
  const [rateBanner, setRateBanner] = useState<Banner | null>(null);

  // Calculator inputs.
  const [cat, setCat] = useState<Category>("box");
  const [l, setL] = useState("");
  const [w, setW] = useState("");
  const [h, setH] = useState("");
  const [qty, setQty] = useState("1");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [r, s] = await Promise.all([getOtherItemRates(), getServiceSplit()]);
        if (!alive) return;
        setRates(r);
        setDraft(r);
        setSplit(s);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const ratesDirty = useMemo(() => {
    if (!rates || !draft) return false;
    return (["box", "bag", "furniture", "min", "step", "maxDim"] as const).some(
      (k) => rates[k] !== draft[k],
    );
  }, [rates, draft]);

  const saveRates = async () => {
    if (!draft) return;
    setSavingRates(true);
    setRateBanner(null);
    try {
      const res = await saveOtherItemRates(draft);
      if (res.success) {
        setRates(draft);
        setRateBanner({ kind: "ok", text: "Rates saved. The calculator and off-list pricing now use these." });
      } else {
        setRateBanner({ kind: "err", text: res.error ?? "Could not save the rates." });
      }
    } catch {
      setRateBanner({ kind: "err", text: "Could not save the rates." });
    } finally {
      setSavingRates(false);
    }
  };

  // Live result — uses the SAVED rates (what the engine would charge), not the
  // unsaved draft, so the calculator never lies about the live price.
  const result = useMemo(() => {
    if (!rates || !split) return null;
    const L = Number(l);
    const W = Number(w);
    const H = Number(h);
    const Q = Math.max(1, Math.floor(Number(qty) || 1));
    if (![L, W, H].every((n) => Number.isFinite(n) && n > 0)) return null;
    const maxDim = Number(rates.maxDim) || 96;
    const over = [L, W, H].some((n) => n > maxDim);
    const { rate, cuft, price } = computePrice(rates, cat, L, W, H);
    const s = splitOf(price, split);
    return { L, W, H, Q, rate, cuft, price, over, maxDim, lineTotal: round2(price * Q), split: s };
  }, [rates, split, cat, l, w, h, qty]);

  if (loading || !draft) {
    return (
      <div style={{ padding: "1.5rem", color: "#64748b", display: "flex", gap: "0.5rem", alignItems: "center" }}>
        <Loader2 size={16} className="spin" /> Loading the pricing calculator…
      </div>
    );
  }

  return (
    <div
      style={{
        border: "1px solid #e2e8f0",
        borderRadius: 12,
        padding: "1.25rem 1.5rem",
        marginBottom: "1.75rem",
        background: "#f8fafc",
      }}
    >
      <h2
        style={{
          fontSize: "1.1rem",
          color: "#2e63af",
          margin: "0 0 0.25rem",
          display: "flex",
          alignItems: "center",
          gap: "0.5rem",
        }}
      >
        <Calculator size={18} /> Price Calculator — internal aid
      </h2>
      <p style={{ color: "#64748b", fontSize: "0.85rem", margin: "0 0 1rem", maxWidth: 680, lineHeight: 1.5 }}>
        A staff tool to size up a fair price for a barrel, U-Haul box, or any item by its dimensions.
        Enter a category and measurements to see the suggested price and how it splits across the receipt.
        Use it to decide the fixed <strong>Base Cost</strong> you set in the list below.{" "}
        <em>Customers never see this.</em>
      </p>

      {/* ── Rate knobs (super admin) ─────────────────────────────────────────── */}
      <div
        style={{
          background: "#fff",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: "1rem",
          marginBottom: "1rem",
        }}
      >
        <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "#334155", marginBottom: "0.75rem" }}>
          Formula rates (super admin)
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: "0.75rem" }}>
          <label style={field}>
            <span style={lbl}>Boxes & totes ($/cu ft)</span>
            <input style={box} inputMode="decimal" value={draft.box} onChange={(e) => setDraft({ ...draft, box: e.target.value })} />
          </label>
          <label style={field}>
            <span style={lbl}>Bags ($/cu ft)</span>
            <input style={box} inputMode="decimal" value={draft.bag} onChange={(e) => setDraft({ ...draft, bag: e.target.value })} />
          </label>
          <label style={field}>
            <span style={lbl}>Furniture ($/cu ft)</span>
            <input style={box} inputMode="decimal" value={draft.furniture} onChange={(e) => setDraft({ ...draft, furniture: e.target.value })} />
          </label>
          <label style={field}>
            <span style={lbl}>Minimum ($/piece)</span>
            <input style={box} inputMode="decimal" value={draft.min} onChange={(e) => setDraft({ ...draft, min: e.target.value })} />
          </label>
          <label style={field}>
            <span style={lbl}>Round to ($)</span>
            <input style={box} inputMode="decimal" value={draft.step} onChange={(e) => setDraft({ ...draft, step: e.target.value })} />
          </label>
          <label style={field}>
            <span style={lbl}>Max side (in)</span>
            <input style={box} inputMode="decimal" value={draft.maxDim} onChange={(e) => setDraft({ ...draft, maxDim: e.target.value })} />
          </label>
        </div>

        {rateBanner && (
          <div
            role="status"
            style={{
              marginTop: "0.75rem",
              padding: "8px 12px",
              borderRadius: 8,
              fontSize: "0.85rem",
              background: rateBanner.kind === "ok" ? "#f0fdf4" : "#fef2f2",
              color: rateBanner.kind === "ok" ? "#15803d" : "#b91c1c",
              border: `1px solid ${rateBanner.kind === "ok" ? "#bbf7d0" : "#fecaca"}`,
            }}
          >
            {rateBanner.text}
          </div>
        )}

        <div style={{ marginTop: "0.75rem" }}>
          <button
            type="button"
            onClick={saveRates}
            disabled={savingRates || !ratesDirty}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.5rem",
              padding: "0.5rem 1rem",
              borderRadius: 8,
              border: "none",
              fontSize: "0.88rem",
              fontWeight: 600,
              color: "#fff",
              background: savingRates || !ratesDirty ? "#94a3b8" : "#2e63af",
              cursor: savingRates || !ratesDirty ? "not-allowed" : "pointer",
            }}
          >
            {savingRates && <Loader2 size={15} className="spin" />}
            {savingRates ? "Saving…" : "Save rates"}
          </button>
        </div>
      </div>

      {/* ── Calculator ───────────────────────────────────────────────────────── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(96px, 1fr))", gap: "0.75rem", alignItems: "end" }}>
        <label style={field}>
          <span style={lbl}>Category</span>
          <select style={box} value={cat} onChange={(e) => setCat(e.target.value as Category)}>
            {(Object.keys(CATEGORY_LABELS) as Category[]).map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
        <label style={field}>
          <span style={lbl}>Length (in)</span>
          <input style={box} inputMode="decimal" value={l} onChange={(e) => setL(e.target.value)} placeholder="18" />
        </label>
        <label style={field}>
          <span style={lbl}>Width (in)</span>
          <input style={box} inputMode="decimal" value={w} onChange={(e) => setW(e.target.value)} placeholder="18" />
        </label>
        <label style={field}>
          <span style={lbl}>Height (in)</span>
          <input style={box} inputMode="decimal" value={h} onChange={(e) => setH(e.target.value)} placeholder="18" />
        </label>
        <label style={field}>
          <span style={lbl}>Qty</span>
          <input style={box} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="1" />
        </label>
      </div>

      {/* ── Result ───────────────────────────────────────────────────────────── */}
      <div style={{ marginTop: "1rem" }}>
        {!result ? (
          <div
            style={{
              fontSize: "0.85rem",
              color: "#64748b",
              display: "flex",
              alignItems: "center",
              gap: "0.4rem",
            }}
          >
            <Info size={15} /> Enter positive length, width, and height to see the price.
          </div>
        ) : result.over ? (
          <div
            style={{
              padding: "0.9rem 1rem",
              borderRadius: 10,
              background: "#fffbeb",
              border: "1px solid #fde68a",
              color: "#92400e",
              fontSize: "0.88rem",
              lineHeight: 1.5,
            }}
          >
            One side exceeds the {result.maxDim}&quot; limit. Oversized cargo should be handled as a{" "}
            <strong>custom quote</strong> rather than instant pricing.
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: "0.75rem",
            }}
          >
            <Stat label="Cubic feet" value={`${result.cuft.toFixed(2)} ft³`} sub={`at ${fmtUSD(result.rate)}/ft³`} />
            <Stat label="Suggested price / piece" value={fmtUSD(result.price)} strong sub={result.Q > 1 ? `${result.Q} × = ${fmtUSD(result.lineTotal)}` : undefined} />
            <Stat label="USA Pickup" value={fmtUSD(result.split.pickup)} />
            <Stat label="Ocean / Port" value={fmtUSD(result.split.ocean)} />
            <Stat label="Last Mile" value={fmtUSD(result.split.lastmile)} />
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, sub, strong }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, padding: "0.7rem 0.85rem" }}>
      <div style={{ fontSize: "0.72rem", color: "#64748b", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.03em" }}>
        {label}
      </div>
      <div style={{ fontSize: strong ? "1.35rem" : "1.1rem", fontWeight: 700, color: strong ? "#15803d" : "#0f172a", marginTop: "0.15rem" }}>
        {value}
      </div>
      {sub && <div style={{ fontSize: "0.72rem", color: "#94a3b8", marginTop: "0.1rem" }}>{sub}</div>}
    </div>
  );
}
