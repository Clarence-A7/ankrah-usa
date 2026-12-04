"use server";

import { z } from "zod";
import { db } from "../lib/db";
import { getSession } from "../lib/session";

// Super-admin discount codes customers enter at pickup checkout. A valid code
// replaces the automatic discount rule for that order. Stored in `discount_codes`;
// redemptions (for one-per-customer) in `discount_code_redemptions`. The PHP
// checkout validates + applies them; this module is the admin CRUD.

export interface DiscountCodeView {
  id: string;
  code: string;
  type: "percent" | "flat";
  value: string;
  label: string;
  active: boolean;
  minSubtotal: string; // "" = no minimum
  startDate: string; // 'YYYY-MM-DD' or ''
  endDate: string; // 'YYYY-MM-DD' or ''
  onePerCustomer: boolean;
  redeemedCount: number;
  createdAt: string;
}

type MutationResult = { success: boolean; error?: string };

async function requireSuperAdmin(): Promise<
  { ok: true; userId: string } | { ok: false; error: string }
> {
  const session = await getSession();
  if (!session?.userId) return { ok: false, error: "Not authenticated." };
  if (session.role !== "super_admin") {
    return { ok: false, error: "Only a super admin can manage discount codes." };
  }
  return { ok: true, userId: session.userId };
}

function toDateStr(d: Date | null): string {
  return d ? d.toISOString().slice(0, 10) : "";
}
function toDateOrNull(s: string): Date | null {
  return s ? new Date(s + "T00:00:00.000Z") : null;
}

export async function listDiscountCodes(): Promise<DiscountCodeView[]> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return [];

  // Forgiving deploy order: if the DB migration hasn't run yet (table missing)
  // or the DB is briefly unavailable, degrade to an empty list so the whole
  // Settings page still renders instead of 500-ing. Mutations still surface errors.
  try {
    const rows = await db.discountCode.findMany({
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { redemptions: true } } },
      take: 500,
    });

    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      type: r.type === "flat" ? "flat" : "percent",
      value: r.value.toString(),
      label: r.label,
      active: r.active,
      minSubtotal: r.minSubtotal != null ? r.minSubtotal.toString() : "",
      startDate: toDateStr(r.startDate),
      endDate: toDateStr(r.endDate),
      onePerCustomer: r.onePerCustomer,
      redeemedCount: r._count.redemptions,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error("listDiscountCodes failed (returning empty list):", error);
    return [];
  }
}

const CodeInput = z
  .object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[A-Za-z0-9_-]+$/, "Code can use letters, numbers, - and _ only."),
    type: z.enum(["percent", "flat"]),
    value: z
      .string()
      .trim()
      .max(10)
      .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, "Value must be greater than 0."),
    label: z.string().trim().max(60),
    active: z.boolean(),
    minSubtotal: z
      .string()
      .trim()
      .max(12)
      .refine((v) => v === "" || (!Number.isNaN(Number(v)) && Number(v) >= 0), {
        message: "Minimum must be a positive number.",
      }),
    startDate: z.string().trim().refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), { message: "Dates must be YYYY-MM-DD." }),
    endDate: z.string().trim().refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), { message: "Dates must be YYYY-MM-DD." }),
    onePerCustomer: z.boolean(),
  })
  .refine((v) => v.type !== "percent" || Number(v.value) <= 100, { message: "A percentage code can't exceed 100%." })
  .refine((v) => v.startDate === "" || v.endDate === "" || v.startDate <= v.endDate, {
    message: "Start date must be on or before the end date.",
  });

export type DiscountCodeInput = z.infer<typeof CodeInput>;

function dataFrom(d: DiscountCodeInput) {
  return {
    code: d.code.toUpperCase(),
    type: d.type,
    value: d.value,
    label: d.label || "Discount",
    active: d.active,
    minSubtotal: d.minSubtotal === "" ? null : d.minSubtotal,
    startDate: toDateOrNull(d.startDate),
    endDate: toDateOrNull(d.endDate),
    onePerCustomer: d.onePerCustomer,
  };
}

export async function createDiscountCode(input: DiscountCodeInput): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  const parsed = CodeInput.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid code." };

  try {
    await db.discountCode.create({
      data: { ...dataFrom(parsed.data), createdById: auth.userId },
    });
    return { success: true };
  } catch (error: unknown) {
    if (error && typeof error === "object" && (error as { code?: string }).code === "P2002") {
      return { success: false, error: "A code with that name already exists." };
    }
    console.error("createDiscountCode failed:", error);
    return { success: false, error: "Could not create the code." };
  }
}

export async function updateDiscountCode(id: string, input: DiscountCodeInput): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing code id." };
  const parsed = CodeInput.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid code." };

  try {
    await db.discountCode.update({ where: { id }, data: dataFrom(parsed.data) });
    return { success: true };
  } catch (error: unknown) {
    if (error && typeof error === "object" && (error as { code?: string }).code === "P2002") {
      return { success: false, error: "A code with that name already exists." };
    }
    console.error("updateDiscountCode failed:", error);
    return { success: false, error: "Could not update the code." };
  }
}

export async function toggleDiscountCode(id: string, active: boolean): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing code id." };
  try {
    await db.discountCode.update({ where: { id }, data: { active } });
    return { success: true };
  } catch (error) {
    console.error("toggleDiscountCode failed:", error);
    return { success: false, error: "Could not update the code." };
  }
}

export async function deleteDiscountCode(id: string): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing code id." };
  try {
    await db.discountCode.delete({ where: { id } });
    return { success: true };
  } catch (error) {
    console.error("deleteDiscountCode failed:", error);
    return { success: false, error: "Could not delete the code." };
  }
}
