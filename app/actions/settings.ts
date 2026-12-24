"use server";

import { z } from "zod";
import crypto from "node:crypto";
import { db } from "../lib/db";
import { getSession } from "../lib/session";
import {
  getCarrierConfig,
  CARRIER_KEYS,
  getDropoffFacilities,
  type DropoffFacility,
} from "../lib/carrier";

// Global company settings stored as key/value rows in `app_settings`, shared
// with the PHP pickup endpoints (same DB). First use: the pickup hub origin
// that the distance surcharge measures from. Kept in the DB (not just .env) so
// it can be changed from the admin UI when the company relocates.

export interface CompanyHub {
  address: string;
  lat: string;
  lng: string;
}

type MutationResult = { success: boolean; error?: string };

const HUB_KEYS = {
  address: "hub_address",
  lat: "hub_lat",
  lng: "hub_lng",
} as const;

// AuthN + AuthZ in the action itself — company settings are super-admin only,
// never relying on middleware or the nav hiding the page.
async function requireSuperAdmin(): Promise<
  { ok: true; userId: string } | { ok: false; error: string }
> {
  const session = await getSession();
  if (!session?.userId) return { ok: false, error: "Not authenticated." };
  if (session.role !== "super_admin") {
    return { ok: false, error: "Only a super admin can change company settings." };
  }
  return { ok: true, userId: session.userId };
}

// A coordinate: blank (unset), or a decimal within range. Kept as strings so an
// empty field round-trips cleanly and the PHP side reads the same text.
const latField = z
  .string()
  .trim()
  .max(32)
  .refine((v) => v === "" || (v !== "" && !Number.isNaN(Number(v)) && Math.abs(Number(v)) <= 90), {
    message: "Latitude must be a number between -90 and 90.",
  });
const lngField = z
  .string()
  .trim()
  .max(32)
  .refine((v) => v === "" || (v !== "" && !Number.isNaN(Number(v)) && Math.abs(Number(v)) <= 180), {
    message: "Longitude must be a number between -180 and 180.",
  });

const HubSchema = z
  .object({
    address: z.string().trim().max(200),
    lat: latField,
    lng: lngField,
  })
  // Need something usable as a Distance Matrix origin: an address, or a full
  // coordinate pair. Lat/lng only count when both are present.
  .refine((v) => v.address !== "" || (v.lat !== "" && v.lng !== ""), {
    message: "Enter a hub address, or both latitude and longitude.",
  })
  .refine((v) => (v.lat === "") === (v.lng === ""), {
    message: "Latitude and longitude must be provided together.",
  });

export async function getCompanyHub(): Promise<CompanyHub> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { address: "", lat: "", lng: "" };

  const rows = await db.app_settings.findMany({
    where: { key: { in: [HUB_KEYS.address, HUB_KEYS.lat, HUB_KEYS.lng] } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    address: map.get(HUB_KEYS.address) ?? "",
    lat: map.get(HUB_KEYS.lat) ?? "",
    lng: map.get(HUB_KEYS.lng) ?? "",
  };
}

export async function saveCompanyHub(input: {
  address: string;
  lat: string;
  lng: string;
}): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };

  const parsed = HubSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid hub location." };
  }

  const entries: Array<[string, string]> = [
    [HUB_KEYS.address, parsed.data.address],
    [HUB_KEYS.lat, parsed.data.lat],
    [HUB_KEYS.lng, parsed.data.lng],
  ];

  try {
    await db.$transaction(
      entries.map(([key, value]) =>
        db.app_settings.upsert({
          where: { key },
          update: { value },
          create: { key, value },
        }),
      ),
    );
    return { success: true };
  } catch (error) {
    console.error("saveCompanyHub failed:", error); // detail server-side only
    return { success: false, error: "Could not save the hub location." };
  }
}

// ── Sales tax ────────────────────────────────────────────────────────────────
// Applied to pickups at checkout (items + distance surcharge). Rate is a
// percentage string so an empty field round-trips cleanly and the PHP pickup
// endpoints read the same text from `app_settings`.

export interface TaxSettings {
  enabled: boolean;
  rate: string; // percent, e.g. "6"
  label: string;
}

const TAX_KEYS = {
  enabled: "tax_enabled",
  rate: "tax_rate",
  label: "tax_label",
} as const;

const TRUTHY = ["1", "true", "on", "yes"];

const TaxSchema = z.object({
  enabled: z.boolean(),
  rate: z
    .string()
    .trim()
    .max(8)
    .refine(
      (v) => v === "" || (!Number.isNaN(Number(v)) && Number(v) >= 0 && Number(v) <= 100),
      { message: "Tax rate must be a number between 0 and 100." },
    ),
  label: z.string().trim().max(60),
});

export async function getTaxSettings(): Promise<TaxSettings> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { enabled: false, rate: "", label: "Sales Tax" };

  const rows = await db.app_settings.findMany({
    where: { key: { in: [TAX_KEYS.enabled, TAX_KEYS.rate, TAX_KEYS.label] } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    enabled: TRUTHY.includes((map.get(TAX_KEYS.enabled) ?? "").toLowerCase()),
    rate: map.get(TAX_KEYS.rate) ?? "",
    label: map.get(TAX_KEYS.label) ?? "Sales Tax",
  };
}

export async function saveTaxSettings(input: {
  enabled: boolean;
  rate: string;
  label: string;
}): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };

  const parsed = TaxSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid tax settings." };
  }
  // Enabling tax with no positive rate makes no sense — guard it.
  if (parsed.data.enabled && (parsed.data.rate === "" || Number(parsed.data.rate) <= 0)) {
    return { success: false, error: "Enter a tax rate above 0 to enable tax." };
  }

  const entries: Array<[string, string]> = [
    [TAX_KEYS.enabled, parsed.data.enabled ? "1" : "0"],
    [TAX_KEYS.rate, parsed.data.rate],
    [TAX_KEYS.label, parsed.data.label || "Sales Tax"],
  ];

  try {
    await db.$transaction(
      entries.map(([key, value]) =>
        db.app_settings.upsert({
          where: { key },
          update: { value },
          create: { key, value },
        }),
      ),
    );
    return { success: true };
  } catch (error) {
    console.error("saveTaxSettings failed:", error); // detail server-side only
    return { success: false, error: "Could not save the tax settings." };
  }
}

// ── Automatic discount rule ──────────────────────────────────────────────────
// A single rule applied at pickup checkout: a percent or flat amount off the
// items + surcharge subtotal, optionally limited to certain states, a minimum
// order, and/or a date window. Shared with the PHP pickup endpoints.

export interface DiscountSettings {
  enabled: boolean;
  type: "percent" | "flat";
  value: string; // percent or dollars
  label: string;
  minSubtotal: string; // dollars; "" or "0" = no minimum
  states: string[]; // [] = all states
  start: string; // 'YYYY-MM-DD' or ''
  end: string; // 'YYYY-MM-DD' or ''
}

const DISCOUNT_KEYS = {
  enabled: "discount_enabled",
  type: "discount_type",
  value: "discount_value",
  label: "discount_label",
  minSubtotal: "discount_min_subtotal",
  states: "discount_states",
  start: "discount_start",
  end: "discount_end",
} as const;

const dateField = z
  .string()
  .trim()
  .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), { message: "Dates must be YYYY-MM-DD." });

const DiscountSchema = z
  .object({
    enabled: z.boolean(),
    type: z.enum(["percent", "flat"]),
    value: z
      .string()
      .trim()
      .max(10)
      .refine((v) => v === "" || (!Number.isNaN(Number(v)) && Number(v) >= 0), {
        message: "Discount value must be a positive number.",
      }),
    label: z.string().trim().max(60),
    minSubtotal: z
      .string()
      .trim()
      .max(12)
      .refine((v) => v === "" || (!Number.isNaN(Number(v)) && Number(v) >= 0), {
        message: "Minimum order must be a positive number.",
      }),
    states: z.array(z.string().trim().length(2)).max(60),
    start: dateField,
    end: dateField,
  })
  .refine((v) => v.type !== "percent" || v.value === "" || Number(v.value) <= 100, {
    message: "A percentage discount can't exceed 100%.",
  })
  .refine((v) => v.start === "" || v.end === "" || v.start <= v.end, {
    message: "The start date must be on or before the end date.",
  });

export async function getDiscountSettings(): Promise<DiscountSettings> {
  const blank: DiscountSettings = {
    enabled: false,
    type: "percent",
    value: "",
    label: "Discount",
    minSubtotal: "",
    states: [],
    start: "",
    end: "",
  };
  const auth = await requireSuperAdmin();
  if (!auth.ok) return blank;

  const rows = await db.app_settings.findMany({
    where: { key: { in: Object.values(DISCOUNT_KEYS) } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));

  let states: string[] = [];
  try {
    const parsed = JSON.parse(map.get(DISCOUNT_KEYS.states) ?? "[]");
    if (Array.isArray(parsed)) states = parsed.map((s) => String(s).toUpperCase());
  } catch {
    states = [];
  }

  return {
    enabled: TRUTHY.includes((map.get(DISCOUNT_KEYS.enabled) ?? "").toLowerCase()),
    type: map.get(DISCOUNT_KEYS.type) === "flat" ? "flat" : "percent",
    value: map.get(DISCOUNT_KEYS.value) ?? "",
    label: map.get(DISCOUNT_KEYS.label) ?? "Discount",
    minSubtotal: map.get(DISCOUNT_KEYS.minSubtotal) ?? "",
    states,
    start: map.get(DISCOUNT_KEYS.start) ?? "",
    end: map.get(DISCOUNT_KEYS.end) ?? "",
  };
}

export async function saveDiscountSettings(input: DiscountSettings): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };

  const normalized: DiscountSettings = {
    ...input,
    states: (input.states ?? []).map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z]{2}$/.test(s)),
  };

  const parsed = DiscountSchema.safeParse(normalized);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid discount settings." };
  }
  if (parsed.data.enabled && (parsed.data.value === "" || Number(parsed.data.value) <= 0)) {
    return { success: false, error: "Enter a discount value above 0 to enable the discount." };
  }

  const entries: Array<[string, string]> = [
    [DISCOUNT_KEYS.enabled, parsed.data.enabled ? "1" : "0"],
    [DISCOUNT_KEYS.type, parsed.data.type],
    [DISCOUNT_KEYS.value, parsed.data.value],
    [DISCOUNT_KEYS.label, parsed.data.label || "Discount"],
    [DISCOUNT_KEYS.minSubtotal, parsed.data.minSubtotal],
    [DISCOUNT_KEYS.states, JSON.stringify(parsed.data.states)],
    [DISCOUNT_KEYS.start, parsed.data.start],
    [DISCOUNT_KEYS.end, parsed.data.end],
  ];

  try {
    await db.$transaction(
      entries.map(([key, value]) =>
        db.app_settings.upsert({ where: { key }, update: { value }, create: { key, value } }),
      ),
    );
    return { success: true };
  } catch (error) {
    console.error("saveDiscountSettings failed:", error); // detail server-side only
    return { success: false, error: "Could not save the discount settings." };
  }
}

// ── Commercial handling & insurance (ad-valorem) ─────────────────────────────
// Customers declare whether a shipment is personal effects or commercial goods.
// Commercial goods carry an extra charge computed as a percentage of the
// customer-declared value (floored at an optional minimum), on top of the
// normal item-list freight. Shared with the PHP pickup endpoints via
// `app_settings` (keys commercial_rate / commercial_min / commercial_label).

export interface CommercialSettings {
  rate: string; // percent of declared value, e.g. "3"
  min: string; // minimum charge in USD; "" or "0" = no minimum
  label: string;
}

const COMMERCIAL_KEYS = {
  rate: "commercial_rate",
  min: "commercial_min",
  label: "commercial_label",
} as const;

const COMMERCIAL_DEFAULTS: CommercialSettings = {
  rate: "3",
  min: "",
  label: "Commercial duties & handling",
};

const CommercialSchema = z.object({
  rate: z
    .string()
    .trim()
    .max(8)
    .refine((v) => v !== "" && !Number.isNaN(Number(v)) && Number(v) >= 0 && Number(v) <= 100, {
      message: "Commercial rate must be a number between 0 and 100.",
    }),
  min: z
    .string()
    .trim()
    .max(12)
    .refine((v) => v === "" || (!Number.isNaN(Number(v)) && Number(v) >= 0), {
      message: "Minimum charge must be a positive number.",
    }),
  label: z.string().trim().max(60),
});

export async function getCommercialSettings(): Promise<CommercialSettings> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return COMMERCIAL_DEFAULTS;

  const rows = await db.app_settings.findMany({
    where: { key: { in: Object.values(COMMERCIAL_KEYS) } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    rate: map.get(COMMERCIAL_KEYS.rate) ?? COMMERCIAL_DEFAULTS.rate,
    min: map.get(COMMERCIAL_KEYS.min) ?? COMMERCIAL_DEFAULTS.min,
    label: map.get(COMMERCIAL_KEYS.label) ?? COMMERCIAL_DEFAULTS.label,
  };
}

export async function saveCommercialSettings(input: CommercialSettings): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };

  const parsed = CommercialSchema.safeParse({
    rate: (input.rate ?? "").trim(),
    min: (input.min ?? "").trim(),
    label: (input.label ?? "").trim(),
  });
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid commercial settings." };
  }
  // A 0% rate with no minimum means commercial goods carry no extra charge at
  // all — almost certainly a mistake, so guard it.
  if (Number(parsed.data.rate) <= 0 && (parsed.data.min === "" || Number(parsed.data.min) <= 0)) {
    return {
      success: false,
      error: "Set a rate above 0, or a minimum charge, so commercial goods are charged for their value.",
    };
  }

  const entries: Array<[string, string]> = [
    [COMMERCIAL_KEYS.rate, parsed.data.rate],
    [COMMERCIAL_KEYS.min, parsed.data.min],
    [COMMERCIAL_KEYS.label, parsed.data.label || COMMERCIAL_DEFAULTS.label],
  ];

  try {
    await db.$transaction(
      entries.map(([key, value]) =>
        db.app_settings.upsert({ where: { key }, update: { value }, create: { key, value } }),
      ),
    );
    return { success: true };
  } catch (error) {
    console.error("saveCommercialSettings failed:", error); // detail server-side only
    return { success: false, error: "Could not save the commercial settings." };
  }
}

// ── Service-line split (compliance receipt/quote) ────────────────────────────
// The receipt and checkout present the blended price as three service
// categories. These percentages split the SERVICE BASE (total minus tax and
// discount) and must add up to 100. Shared with the PHP invoice + checkout via
// the same `app_settings` rows (keys svc_split_*_pct).

export interface ServiceSplit {
  pickup: string; // percent, e.g. "15"  — USA Local Pickup / Consolidation / Coordination
  ocean: string; // percent, e.g. "70"  — Ocean Shipment / Destination Port Charges
  lastmile: string; // percent, e.g. "15" — Last Mile Delivery
}

const SPLIT_KEYS = {
  pickup: "svc_split_pickup_pct",
  ocean: "svc_split_ocean_pct",
  lastmile: "svc_split_lastmile_pct",
} as const;

const SPLIT_DEFAULTS: ServiceSplit = { pickup: "15", ocean: "70", lastmile: "15" };

const shareField = z
  .string()
  .trim()
  .max(8)
  .refine((v) => v !== "" && !Number.isNaN(Number(v)) && Number(v) >= 0 && Number(v) <= 100, {
    message: "Each share must be a number between 0 and 100.",
  });

const SplitSchema = z
  .object({ pickup: shareField, ocean: shareField, lastmile: shareField })
  .refine(
    (v) => Math.abs(Number(v.pickup) + Number(v.ocean) + Number(v.lastmile) - 100) < 0.01,
    { message: "The three shares must add up to exactly 100%." },
  );

export async function getServiceSplit(): Promise<ServiceSplit> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return SPLIT_DEFAULTS;

  const rows = await db.app_settings.findMany({
    where: { key: { in: Object.values(SPLIT_KEYS) } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    pickup: map.get(SPLIT_KEYS.pickup) ?? SPLIT_DEFAULTS.pickup,
    ocean: map.get(SPLIT_KEYS.ocean) ?? SPLIT_DEFAULTS.ocean,
    lastmile: map.get(SPLIT_KEYS.lastmile) ?? SPLIT_DEFAULTS.lastmile,
  };
}

export async function saveServiceSplit(input: ServiceSplit): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };

  const parsed = SplitSchema.safeParse({
    pickup: (input.pickup ?? "").trim(),
    ocean: (input.ocean ?? "").trim(),
    lastmile: (input.lastmile ?? "").trim(),
  });
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid service split." };
  }

  const entries: Array<[string, string]> = [
    [SPLIT_KEYS.pickup, parsed.data.pickup],
    [SPLIT_KEYS.ocean, parsed.data.ocean],
    [SPLIT_KEYS.lastmile, parsed.data.lastmile],
  ];

  try {
    await db.$transaction(
      entries.map(([key, value]) =>
        db.app_settings.upsert({ where: { key }, update: { value }, create: { key, value } }),
      ),
    );
    return { success: true };
  } catch (error) {
    console.error("saveServiceSplit failed:", error); // detail server-side only
    return { success: false, error: "Could not save the service split." };
  }
}

// ── Dimensional ("off-list") item pricing ────────────────────────────────────
// Rate per cubic foot by category, a per-piece minimum, and a rounding step.
// These drive two things: (a) the internal admin price calculator that helps
// staff decide fair FIXED prices for listed items, and (b) the customer
// "my item isn't listed" calculator. Shared with the PHP pickup engine via the
// same `app_settings` rows (keys other_rate_* / other_min_charge /
// other_round_step / other_max_dim) so the preview and the charge agree.

export interface OtherItemRates {
  box: string; // $/cu ft — boxes & totes
  bag: string; // $/cu ft — bags & soft items
  furniture: string; // $/cu ft — furniture
  min: string; // minimum charge per piece, USD
  step: string; // rounding step, USD ("0" = round to the cent)
  maxDim: string; // max inches on any one side before "request a quote"
}

const OTHER_RATE_KEYS = {
  box: "other_rate_box",
  bag: "other_rate_bag",
  furniture: "other_rate_furniture",
  min: "other_min_charge",
  step: "other_round_step",
  maxDim: "other_max_dim",
} as const;

// Defaults from the pricing brief; baked in so the calculator works before the
// super admin ever opens the editor (mirrors the commercial-fee defaults).
const OTHER_RATE_DEFAULTS: OtherItemRates = {
  box: "18.75",
  bag: "10",
  furniture: "9",
  min: "20",
  step: "5",
  maxDim: "96",
};

const perCuftRate = z
  .string()
  .trim()
  .max(10)
  .refine((v) => v !== "" && !Number.isNaN(Number(v)) && Number(v) > 0, {
    message: "Each per-cubic-foot rate must be a number greater than 0.",
  });
const nonNegMoney = z
  .string()
  .trim()
  .max(12)
  .refine((v) => v !== "" && !Number.isNaN(Number(v)) && Number(v) >= 0, {
    message: "Must be 0 or a positive number.",
  });
const maxDimField = z
  .string()
  .trim()
  .max(6)
  .refine((v) => v !== "" && !Number.isNaN(Number(v)) && Number(v) >= 12 && Number(v) <= 240, {
    message: "Max size must be between 12 and 240 inches.",
  });

const OtherItemRatesSchema = z.object({
  box: perCuftRate,
  bag: perCuftRate,
  furniture: perCuftRate,
  min: nonNegMoney,
  step: nonNegMoney,
  maxDim: maxDimField,
});

export async function getOtherItemRates(): Promise<OtherItemRates> {
  const auth = await requireSuperAdmin();
  // Non-super callers still get the defaults so the read-only calculator works;
  // only saving is gated below.
  if (!auth.ok) return OTHER_RATE_DEFAULTS;

  const rows = await db.app_settings.findMany({
    where: { key: { in: Object.values(OTHER_RATE_KEYS) } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    box: map.get(OTHER_RATE_KEYS.box) ?? OTHER_RATE_DEFAULTS.box,
    bag: map.get(OTHER_RATE_KEYS.bag) ?? OTHER_RATE_DEFAULTS.bag,
    furniture: map.get(OTHER_RATE_KEYS.furniture) ?? OTHER_RATE_DEFAULTS.furniture,
    min: map.get(OTHER_RATE_KEYS.min) ?? OTHER_RATE_DEFAULTS.min,
    step: map.get(OTHER_RATE_KEYS.step) ?? OTHER_RATE_DEFAULTS.step,
    maxDim: map.get(OTHER_RATE_KEYS.maxDim) ?? OTHER_RATE_DEFAULTS.maxDim,
  };
}

export async function saveOtherItemRates(input: OtherItemRates): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };

  const parsed = OtherItemRatesSchema.safeParse({
    box: (input.box ?? "").trim(),
    bag: (input.bag ?? "").trim(),
    furniture: (input.furniture ?? "").trim(),
    min: (input.min ?? "").trim(),
    step: (input.step ?? "").trim(),
    maxDim: (input.maxDim ?? "").trim(),
  });
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid item-pricing rates." };
  }

  const entries: Array<[string, string]> = [
    [OTHER_RATE_KEYS.box, parsed.data.box],
    [OTHER_RATE_KEYS.bag, parsed.data.bag],
    [OTHER_RATE_KEYS.furniture, parsed.data.furniture],
    [OTHER_RATE_KEYS.min, parsed.data.min],
    [OTHER_RATE_KEYS.step, parsed.data.step],
    [OTHER_RATE_KEYS.maxDim, parsed.data.maxDim],
  ];

  try {
    await db.$transaction(
      entries.map(([key, value]) =>
        db.app_settings.upsert({ where: { key }, update: { value }, create: { key, value } }),
      ),
    );
    return { success: true };
  } catch (error) {
    console.error("saveOtherItemRates failed:", error); // detail server-side only
    return { success: false, error: "Could not save the item-pricing rates." };
  }
}

// ── Contracted-carrier pickup settings ───────────────────────────────────────
// The carrier agreement text + version shown to ad-hoc drivers on the one-time
// link. Read without the super-admin gate by the dispatch + driver flows via
// lib/carrier (getCarrierConfig); saving here is super-admin only.
// (Identity is now re-verified by a face match at every collect, so there is no
// re-verify interval to configure.)

export interface CarrierSettings {
  agreementText: string;
  agreementVersion: string;
}

const CarrierSettingsSchema = z.object({
  agreementText: z
    .string()
    .trim()
    .min(10, { message: "The agreement text is too short." })
    .max(8000, { message: "The agreement text is too long." }),
  agreementVersion: z.string().trim().min(1).max(20),
});

export async function getCarrierSettings(): Promise<CarrierSettings> {
  // Readable by any admin viewing the page; getCarrierConfig falls back to the
  // baked-in defaults when nothing is stored yet.
  const cfg = await getCarrierConfig();
  return {
    agreementText: cfg.agreementText,
    agreementVersion: cfg.agreementVersion,
  };
}

export async function saveCarrierSettings(input: CarrierSettings): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };

  const parsed = CarrierSettingsSchema.safeParse({
    agreementText: (input.agreementText ?? "").trim(),
    agreementVersion: (input.agreementVersion ?? "").trim(),
  });
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid carrier settings." };
  }

  const entries: Array<[string, string]> = [
    [CARRIER_KEYS.agreementText, parsed.data.agreementText],
    [CARRIER_KEYS.agreementVersion, parsed.data.agreementVersion],
  ];

  try {
    await db.$transaction(
      entries.map(([key, value]) =>
        db.app_settings.upsert({ where: { key }, update: { value }, create: { key, value } }),
      ),
    );
    return { success: true };
  } catch (error) {
    console.error("saveCarrierSettings failed:", error); // detail server-side only
    return { success: false, error: "Could not save the carrier settings." };
  }
}

// ── Drop-off facilities (contracted-carrier runs) ─────────────────────────────
// The saved list of Ankrah F&L facilities a dispatcher can require a carrier run
// to be delivered to. Stored as a JSON array in app_settings; the dispatch
// snapshots the chosen one onto the run. Super-admin only to edit.

export type DropoffFacilityInput = {
  id?: string;
  name: string;
  address: string;
  active: boolean;
};

const FacilitySchema = z.object({
  id: z.string().trim().max(64).optional().or(z.literal("")),
  name: z.string().trim().min(1, { message: "Each facility needs a name." }).max(120),
  address: z.string().trim().min(1, { message: "Each facility needs an address." }).max(400),
  active: z.boolean(),
});
const FacilitiesSchema = z.array(FacilitySchema).max(50);

export async function getDropoffFacilitiesForAdmin(): Promise<DropoffFacility[]> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return [];
  return getDropoffFacilities();
}

export async function saveDropoffFacilities(
  input: DropoffFacilityInput[],
): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };

  const parsed = FacilitiesSchema.safeParse(input ?? []);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid drop-off facilities." };
  }

  const list: DropoffFacility[] = parsed.data.map((f) => ({
    id: f.id && f.id.trim() ? f.id.trim() : crypto.randomUUID(),
    name: f.name,
    address: f.address,
    active: f.active,
  }));

  try {
    await db.app_settings.upsert({
      where: { key: CARRIER_KEYS.dropoffFacilities },
      update: { value: JSON.stringify(list) },
      create: { key: CARRIER_KEYS.dropoffFacilities, value: JSON.stringify(list) },
    });
    return { success: true };
  } catch (error) {
    console.error("saveDropoffFacilities failed:", error); // detail server-side only
    return { success: false, error: "Could not save the drop-off facilities." };
  }
}
